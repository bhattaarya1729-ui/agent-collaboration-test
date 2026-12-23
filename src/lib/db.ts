import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import type { Prisma } from '../generated/prisma/client.js';
import { config } from './config.js';

const adapter = new PrismaPg({ connectionString: config.DATABASE_URL });
export const prisma = new PrismaClient({ adapter });

export type Tx = Prisma.TransactionClient;

interface RlsContext {
  tenantId?: string;
  userId?: string;
}

/**
 * Runs `fn` in a transaction with transaction-local RLS context.
 * set_config(..., true) scopes the setting to this transaction only, so
 * pooled connections can never leak tenant context between requests.
 * Every tenant-scoped query MUST go through withTenantTx (or withContextTx
 * with a tenantId). App-level tenant filtering is applied on top regardless;
 * RLS is defence-in-depth, not a substitute.
 */
export async function withContextTx<T>(ctx: RlsContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    if (ctx.tenantId) {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${ctx.tenantId}, true)`;
    }
    if (ctx.userId) {
      await tx.$executeRaw`SELECT set_config('app.user_id', ${ctx.userId}, true)`;
    }
    return fn(tx);
  });
}

export const withTenantTx = <T>(tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> =>
  withContextTx({ tenantId }, fn);

/** For resolving a user's memberships from their session (pre-tenant). */
export const withUserTx = <T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> =>
  withContextTx({ userId }, fn);
