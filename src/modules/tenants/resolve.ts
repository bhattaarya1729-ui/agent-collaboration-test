import { withTenantTx, withUserTx } from '../../lib/db.js';

/**
 * Tenant resolution: the ONLY source of tenant identity is the authenticated
 * user's server-side membership. Client-supplied tenant ids are never read
 * (request schemas are strict and reject unknown fields).
 * Stage 1: a user has one tenant (created at registration); if several
 * memberships exist, the earliest is used. Tenant switching is a later stage.
 */
export async function resolveTenantForUser(userId: string) {
  const membership = await withUserTx(userId, (tx) =>
    tx.tenantMembership.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    }),
  );
  if (!membership) return null;
  const tenant = await withTenantTx(membership.tenantId, (tx) =>
    tx.tenant.findUnique({ where: { id: membership.tenantId } }),
  );
  if (!tenant) return null;
  return { tenant, role: membership.role };
}
