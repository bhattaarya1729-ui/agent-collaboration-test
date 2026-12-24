import { createHash, randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { prisma } from '../../lib/db.js';
import { config } from '../../lib/config.js';

export const SESSION_COOKIE = 'session';

/** Opaque token: 32 random bytes, base64url. Only its SHA-256 hash is stored. */
export function generateSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashSessionToken(token) };
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionExpiry(): Date {
  return new Date(Date.now() + config.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Cookie attributes shared by set/clear so they always match (a mismatch
 * would leave the old cookie in place on logout). SameSite comes from
 * SESSION_COOKIE_SAMESITE: 'lax' by default; 'none' only for split-domain
 * staging, where config guarantees production + Secure.
 */
export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: config.SESSION_COOKIE_SAMESITE,
    secure: config.isProduction || config.SESSION_COOKIE_SAMESITE === 'none',
    path: '/',
  } as const;
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    ...sessionCookieOptions(),
    maxAge: config.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
}

/** Returns the live session row for a raw token, or null if invalid/expired/revoked. */
export async function findLiveSession(token: string | undefined) {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
  });
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) return null;
  return session;
}
