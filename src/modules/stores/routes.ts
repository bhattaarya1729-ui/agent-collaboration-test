import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../lib/db.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { asyncHandler, parse, slugSchema, slugify } from '../../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/rbac.js';
import { prisma } from '../../lib/db.js';
import { isReservedSlug } from './reserved-slugs.js';
import { GSTIN_REGEX, normalizeGstin } from '../commerce/pricing.js';

const gstinSchema = z
  .string()
  .trim()
  .transform(normalizeGstin)
  .refine((v) => GSTIN_REGEX.test(v), { message: 'Invalid GSTIN format.' });

const createStoreSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  slug: slugSchema.optional(),
  description: z.string().trim().max(2000).optional(),
  gstin: gstinSchema.nullable().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
});

const updateStoreSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    gstin: gstinSchema.nullable().optional(),
    status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required.' });

type StoreRow = {
  id: string; tenantId: string; name: string; slug: string;
  description: string | null; gstin: string | null; status: string; createdAt: Date; updatedAt: Date;
};

export const serializeStore = (s: StoreRow) => ({
  id: s.id,
  tenantId: s.tenantId,
  name: s.name,
  slug: s.slug,
  description: s.description,
  gstin: s.gstin,
  status: s.status,
  createdAt: s.createdAt.toISOString(),
  updatedAt: s.updatedAt.toISOString(),
});

export const storesRouter = Router();
storesRouter.use(requireAuth);

const slugAvailabilityQuerySchema = z.strictObject({
  slug: z.string().min(1).max(63),
});

/**
 * GET /stores/slug-availability?slug= (Agent 1 proposal, Stage 2).
 * Always 200 for a present slug: { slug, available, reason? } with reason
 * 'invalid' | 'reserved' | 'taken'. The caller's own current slug counts as
 * available (no-op rename). Taken-check uses the SECURITY DEFINER
 * store_slug_taken() so other tenants' DRAFT stores are counted too —
 * slugs are public identifiers, existence is not sensitive.
 */
storesRouter.get(
  '/slug-availability',
  asyncHandler(async (req, res) => {
    const { slug } = parse(slugAvailabilityQuerySchema, req.query);
    const { tenantId } = req.auth!;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length < 3) {
      res.json({ slug, available: false, reason: 'invalid' });
      return;
    }
    if (isReservedSlug(slug)) {
      res.json({ slug, available: false, reason: 'reserved' });
      return;
    }
    const own = await withTenantTx(tenantId, (tx) => tx.store.findUnique({ where: { tenantId } }));
    if (own?.slug === slug) {
      res.json({ slug, available: true });
      return;
    }
    const rows = await prisma.$queryRaw<Array<{ taken: boolean }>>`
      SELECT public.store_slug_taken(${slug}) AS taken`;
    const taken = rows[0]?.taken ?? false;
    res.json(taken ? { slug, available: false, reason: 'taken' } : { slug, available: true });
  }),
);

// Stage 1: one store per tenant (unique tenant_id). Multi-store is a later stage.
storesRouter.post(
  '/',
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const input = parse(createStoreSchema, req.body);
    const { tenantId } = req.auth!;
    if (input.slug && isReservedSlug(input.slug)) {
      throw badRequest('That store slug is reserved.');
    }
    let slug = input.slug ?? slugify(input.name);
    if (!input.slug && isReservedSlug(slug)) slug = `${slug}-store`.slice(0, 63);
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
            gstin: input.gstin ?? null,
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
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const input = parse(updateStoreSchema, req.body);
    if (input.slug && isReservedSlug(input.slug)) {
      throw badRequest('That store slug is reserved.');
    }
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
            ...(input.gstin !== undefined ? { gstin: input.gstin } : {}),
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
