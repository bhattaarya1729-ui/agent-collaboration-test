import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../../lib/config.js';
import { withContextTx, withTenantTx } from '../../lib/db.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { asyncHandler, parse } from '../../lib/http.js';
import { invitationEmail, sendMail } from '../../lib/mailer.js';
import { requireAuth } from '../auth/middleware.js';
import { hashPassword } from '../auth/password.js';
import { requireRole } from '../auth/rbac.js';
import { generateToken, hashToken } from '../auth/tokens.js';
import { generateSessionToken, sessionExpiry, setSessionCookie } from '../auth/session.js';

/**
 * Staff invitations (Stage 2). Tenant-owned rows with RLS; the token is
 * "<tenantId>.<secret>" so accept can set RLS context from the server-issued
 * token itself (hash-verified) — tenant identity never comes from a
 * client-supplied field. Only the SHA-256 hash of the whole token is stored.
 * Invitations grant ADMIN or STAFF, never OWNER (DB check constraint too).
 *
 * Duplicate handling: one pending invitation per (tenant, email). Creating a
 * second while one is live → 409 (revoke first to re-issue). An expired
 * pending invitation is revoked automatically on re-invite. Inviting an
 * email that is already a member → 409.
 */
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const createInvitationSchema = z.strictObject({
  email: z.email().max(254),
  role: z.enum(['ADMIN', 'STAFF']),
});

const acceptInvitationSchema = z.strictObject({
  token: z.string().min(1).max(512),
  // Required only when the invited email has no account yet; ignored for
  // existing users (their name/password are never changed by an invitation).
  name: z.string().trim().min(1).max(120).optional(),
  password: z.string().min(10).max(128).optional(),
});

const idParamSchema = z.strictObject({ id: z.uuid() });
const normalizeEmail = (email: string) => email.trim().toLowerCase();

type InvitationRow = {
  id: string; email: string; role: string; expiresAt: Date;
  acceptedAt: Date | null; revokedAt: Date | null; createdAt: Date;
};

const serializeInvitation = (i: InvitationRow) => ({
  id: i.id,
  email: i.email,
  role: i.role,
  status: i.acceptedAt ? 'ACCEPTED' : i.revokedAt ? 'REVOKED'
    : i.expiresAt.getTime() <= Date.now() ? 'EXPIRED' : 'PENDING',
  expiresAt: i.expiresAt.toISOString(),
  createdAt: i.createdAt.toISOString(),
});

const acceptRateLimit = rateLimit({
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

export const invitationsRouter = Router();

invitationsRouter.post(
  '/',
  requireAuth,
  requireRole('OWNER'),
  asyncHandler(async (req, res) => {
    const input = parse(createInvitationSchema, req.body);
    const email = normalizeEmail(input.email);
    const { tenantId, userId } = req.auth!;
    const { token: secret } = generateToken();
    const token = `${tenantId}.${secret}`;

    let invitation: InvitationRow;
    let tenantName: string;
    try {
      ({ invitation, tenantName } = await withTenantTx(tenantId, async (tx) => {
        const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
        if (!tenant) throw notFound('Tenant not found.');
        const existingUser = await tx.user.findUnique({ where: { email } });
        if (existingUser) {
          const membership = await tx.tenantMembership.findUnique({
            where: { tenantId_userId: { tenantId, userId: existingUser.id } },
          });
          if (membership) throw conflict('That email is already a member of this tenant.');
        }
        const pending = await tx.invitation.findFirst({
          where: { tenantId, email, acceptedAt: null, revokedAt: null },
        });
        if (pending) {
          if (pending.expiresAt.getTime() > Date.now()) {
            throw conflict('A pending invitation already exists for that email. Revoke it to re-issue.');
          }
          // Expired pending row: revoke it so the partial unique index frees up.
          await tx.invitation.update({ where: { id: pending.id }, data: { revokedAt: new Date() } });
        }
        const created = await tx.invitation.create({
          data: {
            tenantId,
            email,
            role: input.role,
            tokenHash: hashToken(token),
            expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
            invitedByUserId: userId,
          },
        });
        return { invitation: created, tenantName: tenant.name };
      }));
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        throw conflict('A pending invitation already exists for that email. Revoke it to re-issue.');
      }
      throw err;
    }

    await sendMail(invitationEmail(email, tenantName, input.role, token));
    res.status(201).json({ invitation: serializeInvitation(invitation) });
  }),
);

invitationsRouter.get(
  '/',
  requireAuth,
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const { tenantId } = req.auth!;
    const invitations = await withTenantTx(tenantId, (tx) =>
      tx.invitation.findMany({
        where: { tenantId, acceptedAt: null, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      }),
    );
    res.json({ invitations: invitations.map(serializeInvitation) });
  }),
);

invitationsRouter.delete(
  '/:id',
  requireAuth,
  requireRole('OWNER'),
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const { tenantId } = req.auth!;
    await withTenantTx(tenantId, async (tx) => {
      // Tenant-scoped: another tenant's invitation is a 404, never 403.
      const existing = await tx.invitation.findFirst({ where: { id, tenantId } });
      if (!existing || existing.acceptedAt) throw notFound('Invitation not found.');
      if (!existing.revokedAt) {
        await tx.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
      }
    });
    res.json({ ok: true });
  }),
);

invitationsRouter.post(
  '/accept',
  acceptRateLimit,
  asyncHandler(async (req, res) => {
    const input = parse(acceptInvitationSchema, req.body);
    // Tenant context comes from the server-issued token prefix; the full
    // token is hash-verified against the stored hash inside that context.
    const tenantId = input.token.split('.')[0] ?? '';
    if (!z.uuid().safeParse(tenantId).success) {
      throw badRequest('Invalid or expired invitation token.');
    }

    const result = await withContextTx({ tenantId }, async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { tokenHash: hashToken(input.token) },
      });
      if (
        !invitation ||
        invitation.tenantId !== tenantId ||
        invitation.acceptedAt ||
        invitation.revokedAt ||
        invitation.expiresAt.getTime() <= Date.now()
      ) {
        return null;
      }
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
      if (!tenant) return null;

      let user = await tx.user.findUnique({ where: { email: invitation.email } });
      if (!user) {
        if (!input.name || !input.password) {
          throw badRequest('Name and password are required to create your account.');
        }
        user = await tx.user.create({
          data: {
            id: randomUUID(),
            email: invitation.email,
            name: input.name,
            passwordHash: await hashPassword(input.password),
            emailVerifiedAt: new Date(), // invitation link proves mailbox control
          },
        });
      } else if (!user.emailVerifiedAt) {
        user = await tx.user.update({
          where: { id: user.id },
          data: { emailVerifiedAt: new Date() },
        });
      }

      const membership = await tx.tenantMembership.findUnique({
        where: { tenantId_userId: { tenantId, userId: user.id } },
      });
      if (membership) throw conflict('You are already a member of this tenant.');

      await tx.tenantMembership.create({
        data: { tenantId, userId: user.id, role: invitation.role },
      });
      await tx.invitation.update({
        where: { id: invitation.id },
        data: { acceptedAt: new Date() },
      });
      const { token: sessionToken, tokenHash } = generateSessionToken();
      await tx.session.create({
        data: { userId: user.id, tokenHash, expiresAt: sessionExpiry() },
      });
      return { user, tenant, role: invitation.role, sessionToken };
    });

    if (!result) throw badRequest('Invalid or expired invitation token.');
    setSessionCookie(res, result.sessionToken);
    res.status(201).json({
      user: {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name,
        emailVerified: result.user.emailVerifiedAt !== null,
        createdAt: result.user.createdAt.toISOString(),
      },
      tenant: { id: result.tenant.id, name: result.tenant.name },
      role: result.role,
    });
  }),
);
