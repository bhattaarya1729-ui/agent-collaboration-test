import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx, type Tx } from '../../lib/db.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { asyncHandler, parse, slugSchema, slugify } from '../../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/rbac.js';

/** Max category nesting depth (root = depth 1). Cycles rejected explicitly. */
export const MAX_CATEGORY_DEPTH = 5;

const createCategorySchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  slug: slugSchema.optional(),
  parentId: z.uuid().nullable().optional(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
});

const updateCategorySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    slug: slugSchema.optional(),
    parentId: z.uuid().nullable().optional(),
    sortOrder: z.number().int().min(0).max(100_000).optional(),
    status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required.' });

const idParamSchema = z.strictObject({ id: z.uuid() });

type CategoryRow = {
  id: string; tenantId: string; name: string; slug: string; parentId: string | null;
  sortOrder: number; status: string; createdAt: Date; updatedAt: Date;
};

export const serializeCategory = (c: CategoryRow) => ({
  id: c.id,
  tenantId: c.tenantId,
  name: c.name,
  slug: c.slug,
  parentId: c.parentId,
  sortOrder: c.sortOrder,
  status: c.status,
  createdAt: c.createdAt.toISOString(),
  updatedAt: c.updatedAt.toISOString(),
});

/**
 * Validates a proposed parent: must exist in this tenant (else 404 — a
 * cross-tenant parent id is indistinguishable from missing), must not create
 * a cycle, and total depth must stay within MAX_CATEGORY_DEPTH.
 * `selfId` is the category being moved (null on create).
 */
async function assertValidParent(
  tx: Tx,
  tenantId: string,
  parentId: string,
  selfId: string | null,
): Promise<void> {
  let depth = 1; // the category itself
  let cursor: string | null = parentId;
  const seen = new Set<string>();
  while (cursor) {
    if (selfId && cursor === selfId) {
      throw badRequest('Category cannot be its own ancestor (cycle).');
    }
    if (seen.has(cursor)) throw badRequest('Category parent cycle detected.');
    seen.add(cursor);
    const parent: { parentId: string | null } | null = await tx.category.findFirst({
      where: { id: cursor, tenantId },
      select: { parentId: true },
    });
    if (!parent) throw notFound('Parent category not found.');
    depth += 1;
    if (depth > MAX_CATEGORY_DEPTH) {
      throw badRequest(`Category nesting exceeds maximum depth of ${MAX_CATEGORY_DEPTH}.`);
    }
    cursor = parent.parentId;
  }
}

export const categoriesRouter = Router();
categoriesRouter.use(requireAuth);

categoriesRouter.post(
  '/',
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const input = parse(createCategorySchema, req.body);
    const { tenantId } = req.auth!;
    try {
      const category = await withTenantTx(tenantId, async (tx) => {
        if (input.parentId) await assertValidParent(tx, tenantId, input.parentId, null);
        return tx.category.create({
          data: {
            tenantId,
            name: input.name,
            slug: input.slug ?? slugify(input.name),
            parentId: input.parentId ?? null,
            sortOrder: input.sortOrder ?? 0,
            status: input.status ?? 'PUBLISHED',
          },
        });
      });
      res.status(201).json({ category: serializeCategory(category) });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        throw conflict('A category with that slug already exists.');
      }
      throw err;
    }
  }),
);

categoriesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { tenantId } = req.auth!;
    const categories = await withTenantTx(tenantId, (tx) =>
      tx.category.findMany({
        where: { tenantId },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
    );
    res.json({ categories: categories.map(serializeCategory) });
  }),
);

categoriesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const { tenantId } = req.auth!;
    const category = await withTenantTx(tenantId, (tx) =>
      tx.category.findFirst({ where: { id, tenantId } }),
    );
    if (!category) throw notFound('Category not found.');
    res.json({ category: serializeCategory(category) });
  }),
);

categoriesRouter.patch(
  '/:id',
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const input = parse(updateCategorySchema, req.body);
    const { tenantId } = req.auth!;
    try {
      const category = await withTenantTx(tenantId, async (tx) => {
        const existing = await tx.category.findFirst({ where: { id, tenantId } });
        if (!existing) throw notFound('Category not found.');
        if (input.parentId) await assertValidParent(tx, tenantId, input.parentId, id);
        return tx.category.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
            ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
            ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
          },
        });
      });
      res.json({ category: serializeCategory(category) });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        throw conflict('A category with that slug already exists.');
      }
      throw err;
    }
  }),
);

categoriesRouter.delete(
  '/:id',
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const { tenantId } = req.auth!;
    await withTenantTx(tenantId, async (tx) => {
      const existing = await tx.category.findFirst({ where: { id, tenantId } });
      if (!existing) throw notFound('Category not found.');
      // Products keep existing with categoryId null; children become roots
      // (composite FK ON DELETE SET NULL (column) in the migration).
      await tx.category.delete({ where: { id } });
    });
    res.json({ ok: true });
  }),
);
