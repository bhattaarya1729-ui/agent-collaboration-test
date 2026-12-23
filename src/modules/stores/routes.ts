import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../lib/db.js';
import { conflict, notFound } from '../../lib/errors.js';
import { asyncHandler, parse, slugSchema, slugify } from '../../lib/http.js';
import { requireAuth } from '../auth/middleware.js';

const createStoreSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  slug: slugSchema.optional(),
  description: z.string().trim().max(2000).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
});

const updateStoreSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required.' });

type StoreRow = {
  id: string; tenantId: string; name: string; slug: string;
  description: string | null; status: string; createdAt: Date; updatedAt: Date;
};

export const serializeStore = (s: StoreRow) => ({
  id: s.id,
  tenantId: s.tenantId,
  name: s.name,
  slug: s.slug,
  description: s.description,
  status: s.status,
  createdAt: s.createdAt.toISOString(),
  updatedAt: s.updatedAt.toISOString(),
});

export const storesRouter = Router();
storesRouter.use(requireAuth);

// Stage 1: one store per tenant (unique tenant_id). Multi-store is a later stage.
storesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parse(createStoreSchema, req.body);
    const { tenantId } = req.auth!;
    const slug = input.slug ?? slugify(input.name);
    try {
      const store = await withTenantTx(tenantId, async (tx) => {
        const existing = await tx.store.findUnique({ where: { tenantId } });
        if (existing) throw conflict('This tenant already has a store.');
        return tx.store.create({
          data: {
            tenantId,
            name: input.name,
            slug,
            description: input.description ?? null,
            status: input.status ?? 'DRAFT',
          },
        });
      });
      res.status(201).json({ store: serializeStore(store) });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw conflict('That store slug is taken.');
      throw err;
    }
  }),
);

storesRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    const { tenantId } = req.auth!;
    const store = await withTenantTx(tenantId, (tx) => tx.store.findUnique({ where: { tenantId } }));
    if (!store) throw notFound('Store not found.');
    res.json({ store: serializeStore(store) });
  }),
);

storesRouter.patch(
  '/me',
  asyncHandler(async (req, res) => {
    const input = parse(updateStoreSchema, req.body);
    const { tenantId } = req.auth!;
    try {
      const store = await withTenantTx(tenantId, async (tx) => {
        const existing = await tx.store.findUnique({ where: { tenantId } });
        if (!existing) throw notFound('Store not found.');
        return tx.store.update({
          where: { id: existing.id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
          },
        });
      });
      res.json({ store: serializeStore(store) });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw conflict('That store slug is taken.');
      throw err;
    }
  }),
);
