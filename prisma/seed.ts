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
        gstin: '09ABCDE1234F1Z5', // demo GSTIN (format-valid only)
      },
    });
    const category = await tx.category.create({
      data: { tenantId, name: 'Pooja Essentials', slug: 'pooja-essentials', status: 'PUBLISHED' },
    });
    const diya = await tx.product.create({
      data: {
        tenantId, storeId: store.id, name: 'Demo Brass Diya', sku: 'DEMO-DIYA-001',
        description: 'Seeded demo product.', pricePaise: 49900n, compareAtPricePaise: 69900n,
        status: 'PUBLISHED', categoryId: category.id, purchaseType: 'BOTH',
        wholesalePricePaise: 39900n, minOrderQty: 10, taxRateBps: 1800,
        variants: { create: [{ name: 'Pack of 2', sku: 'DEMO-DIYA-002', pricePaise: 89900n, wholesalePricePaise: 74900n, stock: 50 }] },
        images: { create: [{ url: 'https://example.com/images/demo-diya.jpg', altText: 'Demo brass diya', sortOrder: 0 }] },
      },
      include: { variants: true },
    });
    for (const v of diya.variants) {
      await tx.inventoryMovement.create({
        data: { tenantId, variantId: v.id, delta: v.stock, reason: 'INITIAL', createdById: userId },
      });
    }
    await tx.customer.create({
      data: {
        tenantId, name: 'Demo Wholesale Customer', email: 'wholesale@example.com',
        customerType: 'WHOLESALE', gstin: '09ABCDE1234F1Z5',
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
