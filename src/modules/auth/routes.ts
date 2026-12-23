import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../../lib/config.js';
import { prisma, withContextTx } from '../../lib/db.js';
import { conflict, unauthorized } from '../../lib/errors.js';
import { asyncHandler, parse } from '../../lib/http.js';
import { resolveTenantForUser } from '../tenants/resolve.js';
import { DUMMY_HASH_PROMISE, hashPassword, verifyPassword } from './password.js';
import {
  SESSION_COOKIE,
  clearSessionCookie,
  findLiveSession,
  generateSessionToken,
  sessionExpiry,
  setSessionCookie,
} from './session.js';
import { requireAuth } from './middleware.js';

const registerSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(254),
  password: z.string().min(10).max(128),
  tenantName: z.string().trim().min(1).max(120),
});

const loginSchema = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});

const normalizeEmail = (email: string) => email.trim().toLowerCase();

function publicUser(user: { id: string; email: string; name: string; createdAt: Date }) {
  return { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt.toISOString() };
}

const authRateLimit = rateLimit({
  windowMs: config.AUTH_RATE_LIMIT_WINDOW_MS,
  max: config.AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.', details: null },
      requestId: req.requestId,
    });
  },
});

export const authRouter = Router();

authRouter.post(
  '/register',
  authRateLimit,
  asyncHandler(async (req, res) => {
    const input = parse(registerSchema, req.body);
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(input.password);
    const userId = randomUUID();
    const tenantId = randomUUID();
    const { token, tokenHash } = generateSessionToken();

    let user;
    try {
      // User + Tenant + OWNER membership + session, atomically.
      user = await withContextTx({ tenantId, userId }, async (tx) => {
        const created = await tx.user.create({
          data: { id: userId, email, name: input.name, passwordHash },
        });
        await tx.tenant.create({ data: { id: tenantId, name: input.tenantName } });
        await tx.tenantMembership.create({ data: { tenantId, userId, role: 'OWNER' } });
        await tx.session.create({ data: { userId, tokenHash, expiresAt: sessionExpiry() } });
        return created;
      });
    } catch (err) {
      // Generic conflict: does not confirm which field collided.
      if ((err as { code?: string }).code === 'P2002') {
        throw conflict('Unable to register with these details.');
      }
      throw err;
    }

    setSessionCookie(res, token);
    res.status(201).json({
      user: publicUser(user),
      tenant: { id: tenantId, name: input.tenantName },
      role: 'OWNER',
    });
  }),
);

authRouter.post(
  '/login',
  authRateLimit,
  asyncHandler(async (req, res) => {
    const input = parse(loginSchema, req.body);
    const email = normalizeEmail(input.email);
    const user = await prisma.user.findUnique({ where: { email } });
    // Always run a verify (dummy hash if no user) — no enumeration via timing
    // or message: unknown email and wrong password return the same 401.
    const hash = user?.passwordHash ?? (await DUMMY_HASH_PROMISE);
    const ok = await verifyPassword(hash, input.password);
    if (!user || !ok) throw unauthorized('Invalid email or password.');

    // Session rotation: revoke the presented session (if it is this user's)
    // and issue a fresh token linked to it.
    const previous = await findLiveSession(req.cookies?.[SESSION_COOKIE] as string | undefined);
    const { token, tokenHash } = generateSessionToken();
    await prisma.$transaction(async (tx) => {
      let rotatedFromId: string | null = null;
      if (previous && previous.userId === user.id) {
        await tx.session.update({ where: { id: previous.id }, data: { revokedAt: new Date() } });
        rotatedFromId = previous.id;
      }
      await tx.session.create({
        data: { userId: user.id, tokenHash, expiresAt: sessionExpiry(), rotatedFromId },
      });
    });

    const resolved = await resolveTenantForUser(user.id);
    setSessionCookie(res, token);
    res.json({
      user: publicUser(user),
      tenant: resolved ? { id: resolved.tenant.id, name: resolved.tenant.name } : null,
      role: resolved?.role ?? null,
    });
  }),
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const session = await findLiveSession(req.cookies?.[SESSION_COOKIE] as string | undefined);
    if (session) {
      await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = req.auth!;
    const user = await prisma.user.findUnique({ where: { id: auth.userId } });
    if (!user) throw unauthorized();
    const resolved = await resolveTenantForUser(auth.userId);
    res.json({
      user: publicUser(user),
      tenant: resolved ? { id: resolved.tenant.id, name: resolved.tenant.name } : null,
      role: resolved?.role ?? null,
    });
  }),
);
