import { createHash, randomBytes } from 'node:crypto';
import type { Tx } from '../../lib/db.js';

/**
 * Single-use identity tokens (email verification 24h, password reset 1h).
 * 32 random bytes, base64url; only the SHA-256 hash is stored (auth_tokens).
 * Issuing a new token supersedes (marks used) all live tokens of the same
 * purpose for the user, so only the newest link works.
 */
export type AuthTokenPurpose = 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';

export const TOKEN_TTL_MS: Record<AuthTokenPurpose, number> = {
  EMAIL_VERIFICATION: 24 * 60 * 60 * 1000,
  PASSWORD_RESET: 60 * 60 * 1000,
};

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

export function generateToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

/** Creates a token inside `tx`, superseding live tokens of the same purpose. */
export async function issueAuthToken(
  tx: Tx,
  userId: string,
  purpose: AuthTokenPurpose,
): Promise<string> {
  const { token, tokenHash } = generateToken();
  await tx.authToken.updateMany({
    where: { userId, purpose, usedAt: null },
    data: { usedAt: new Date() },
  });
  await tx.authToken.create({
    data: {
      userId,
      purpose,
      tokenHash,
      expiresAt: new Date(Date.now() + TOKEN_TTL_MS[purpose]),
    },
  });
  return token;
}

/**
 * Consumes a token inside `tx`: returns the userId if the token exists, is
 * for `purpose`, unused and unexpired; otherwise null. Marks it used either
 * way it succeeds — a token can never be replayed.
 */
export async function consumeAuthToken(
  tx: Tx,
  token: string,
  purpose: AuthTokenPurpose,
): Promise<string | null> {
  const row = await tx.authToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!row || row.purpose !== purpose || row.usedAt || row.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  await tx.authToken.update({ where: { id: row.id }, data: { usedAt: new Date() } });
  return row.userId;
}
