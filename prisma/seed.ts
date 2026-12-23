/**
 * DEMO SEED DATA — local development only, never production.
 * Idempotent: re-running does not duplicate the demo tenant.
 * Demo login: demo@example.com / demo-password-123
 */
import { randomUUID } from 'node:crypto';
import { prisma, withContextTx } from '../src/lib/db.js';
import { hashPassword } from '../src/modules/auth/password.js';

async function main(): Promise<void> {
  const email = 'demo@example.com';
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log('Demo seed already present, skipping.');
    return;
  }
  const userId = randomUUID();
  const tenantId = randomUUID();
  const passwordHash = await hashPassword('demo-password-123');
  await withContextTx({ tenantId, userId }, async (tx) => {
    await tx.user.create({ data: { id: userId, email, name: 'Demo Merchant', passwordHash, emailVerifiedAt: new Date() } });
    await tx.tenant.create({ data: { id: tenantId, name: 'Demo Traders (seed)' } });
    await tx.tenantMembership.create({ data: { tenantId, userId, role: 'OWNER' } });
    const store = await tx.store.create({
      data: {
        tenantId,
        name: 'Demo Store',
        slug: 'demo-store',
        description: 'Seeded demo storefront.',
        status: 'PUBLISHED',
      },
    });
    await tx.product.create({
      data: {
        tenantId, storeId: store.id, name: 'Demo Brass Diya', sku: 'DEMO-DIYA-001',
        description: 'Seeded demo product.', pricePaise: 49900n, compareAtPricePaise: 69900n,
        status: 'PUBLISHED',
        variants: { create: [{ name: 'Pack of 2', sku: 'DEMO-DIYA-002', pricePaise: 89900n, stock: 50 }] },
      },
    });
    await tx.product.create({
      data: {
        tenantId, storeId: store.id, name: 'Demo Draft Product', sku: 'DEMO-DRAFT-001',
        pricePaise: 19900n, status: 'DRAFT',
      },
    });
  });
  console.log('Demo seed created: demo@example.com / demo-password-123, store slug demo-store');
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(() => prisma.$disconnect());
