import { config } from '../lib/config.js';
import { prisma } from '../lib/db.js';
import { releaseExpiredReservations } from '../modules/commerce/routes.js';
import { InProcessScheduler, type JobQueue } from './queue.js';

/**
 * Scheduled jobs (Stage 5). Every job function is idempotent and safe to
 * run concurrently/repeatedly — the scheduler never overlaps a job with
 * itself, and a future BullMQ driver must preserve at-least-once safety.
 */

/** Expires PENDING_PAYMENT orders past their reservation window. */
export async function reservationExpiryJob(): Promise<{ expired: number }> {
  return { expired: await releaseExpiredReservations() };
}

/**
 * Deletes dead identity artifacts: expired/used auth tokens and expired
 * or revoked sessions (identity-realm tables, no RLS). Tenant-owned
 * expired rows (invitations, carts) are NOT bulk-deleted here — see note
 * in the body.
 */
export async function tokenCleanupJob(): Promise<{
  authTokens: number;
  sessions: number;
  invitations: number;
}> {
  const now = new Date();
  const authTokens = await prisma.authToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }] },
  });
  const sessions = await prisma.session.deleteMany({
    where: { OR: [{ expiresAt: { lt: now } }, { revokedAt: { not: null } }] },
  });
  // Invitations are tenant-owned (RLS): the runtime role cannot bulk-delete
  // across tenants, and must not. Expired invitations are rejected at
  // accept time and auto-revoked on re-invite (Stage 2); a cross-tenant
  // purge needs a SECURITY DEFINER function like expired_reservation_orders
  // — deferred, counted as 0 here rather than faked.
  return { authTokens: authTokens.count, sessions: sessions.count, invitations: 0 };
}

export function createJobQueue(): JobQueue {
  const queue = new InProcessScheduler();
  queue.schedule('reservation-expiry', config.JOB_INTERVAL_MS, reservationExpiryJob);
  queue.schedule('token-cleanup', Math.max(config.JOB_INTERVAL_MS, 60 * 60 * 1000), tokenCleanupJob);
  return queue;
}

let active: JobQueue | null = null;

export function startJobs(): JobQueue | null {
  if (!config.JOBS_ENABLED) {
    console.log('[jobs] disabled (JOBS_ENABLED=false)');
    return null;
  }
  active = createJobQueue();
  active.start();
  console.log(
    `[jobs] in-process scheduler started (interval ${config.JOB_INTERVAL_MS}ms; single-instance only)`,
  );
  return active;
}

export function stopJobs(): void {
  active?.stop();
  active = null;
}
