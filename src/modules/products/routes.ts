import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../lib/db.js';
import { conflict, notFound } from '../../lib/errors.js';
import { asyncHandler, pageMeta, paginationSchema, paise, parse } from '../../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/rbac.js';

const paiseSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const skuSchema = z.string().trim().min(1).max(64);

const variantSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  sku: skuSchema,
  pricePaise: paiseSchema,
  stock: z.number().int().min(0).max(1_000_000_000).optional(),
});

const createProductSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  sku: skuSchema,
  pricePaise: paiseSchema,
  compareAtPricePaise: paiseSchema.optional(),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  variants: z.array(variantSchema).max(100).optional(),
});

const updateProductSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    sku: skuSchema.optional(),
    pricePaise: paiseSchema.optional(),
    compareAtPricePaise: paiseSchema.nullable().optional(),
    status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required.' });

const listQuerySchema = paginationSchema.extend({
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
});

const idParamSchema = z.strictObject({ id: z.uuid() });

type ProductRow = {
  id: string; tenantId: string; storeId: string; name: string; description: string | null;
  sku: string; pricePaise: bigint; compareAtPricePaise: bigint | null; status: string;
  createdAt: Date; updatedAt: Date;
  variants?: Array<{ id: string; name: string; sku: string; pricePaise: bigint; stock: number }>;
};

export const serializeProduct = (p: ProductRow) => ({
  id: p.id,
  tenantId: p.tenantId,
  storeId: p.storeId,
  name: p.name,
  description: p.description,
  sku: p.sku,
  pricePaise: paise(p.pricePaise),
  compareAtPricePaise: p.compareAtPricePaise === null ? null : paise(p.compareAtPricePaise),
  status: p.status,
  variants: (p.variants ?? []).map((v) => ({
    id: v.id, name: v.name, sku: v.sku, pricePaise: paise(v.pricePaise), stock: v.stock,
  })),
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
});

export const productsRouter = Router();
productsRouter.use(requireAuth);

productsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parse(createProductSchema, req.body);
    const { tenantId } = req.auth!;
    try {
      const product = await withTenantTx(tenantId, async (tx) => {
        const store = await tx.store.findUnique({ where: { tenantId } });
        if (!store) throw notFound('Store not found. Create a store first.');
        return tx.product.create({
          data: {
            tenantId,
            storeId: store.id,
            name: input.name,
            description: input.description ?? null,
            sku: input.sku,
            pricePaise: BigInt(input.pricePaise),
            compareAtPricePaise:
              input.compareAtPricePaise === undefined ? null : BigInt(input.compareAtPricePaise),
            status: input.status ?? 'DRAFT',
            ...(input.variants
              ? {
                  variants: {
                    // tenantId/productId filled by Prisma from the composite
                    // (tenant_id, id) relation — cannot be set explicitly here.
                    create: input.variants.map((v) => ({
                      name: v.name,
                      sku: v.sku,
                      pricePaise: BigInt(v.pricePaise),
                      stock: v.stock ?? 0,
                    })),
                  },
                }
              : {}),
          },
          include: { variants: true },
        });
      });
      res.status(201).json({ product: serializeProduct(product) });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        throw conflict('A product or variant with that SKU already exists.');
      }
      throw err;
    }
  }),
);

productsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parse(listQuerySchema, req.query);
    const { tenantId } = req.auth!;
    const where = { tenantId, ...(query.status ? { status: query.status } : {}) };
    const { items, total } = await withTenantTx(tenantId, async (tx) => {
      const [items, total] = await Promise.all([
        tx.product.findMany({
          where,
          include: { variants: true },
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.product.count({ where }),
      ]);
      return { items, total };
    });
    res.json({ products: items.map(serializeProduct), pagination: pageMeta(query.page, query.pageSize, total) });
  }),
);

productsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const { tenantId } = req.auth!;
    // Tenant-scoped lookup: another tenant's product is indistinguishable
    // from a missing one (404, never 403 — no existence leak).
    const product = await withTenantTx(tenantId, (tx) =>
      tx.product.findFirst({ where: { id, tenantId }, include: { variants: true } }),
    );
    if (!product) throw notFound('Product not found.');
    res.json({ product: serializeProduct(product) });
  }),
);

productsRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const input = parse(updateProductSchema, req.body);
    const { tenantId } = req.auth!;
    try {
      const product = await withTenantTx(tenantId, async (tx) => {
        const existing = await tx.product.findFirst({ where: { id, tenantId } });
        if (!existing) throw notFound('Product not found.');
        return tx.product.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.sku !== undefined ? { sku: input.sku } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.pricePaise !== undefined ? { pricePaise: BigInt(input.pricePaise) } : {}),
            ...(input.compareAtPricePaise !== undefined
              ? {
                  compareAtPricePaise:
                    input.compareAtPricePaise === null ? null : BigInt(input.compareAtPricePaise),
                }
              : {}),
          },
          include: { variants: true },
        });
      });
      res.json({ product: serializeProduct(product) });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        throw conflict('A product or variant with that SKU already exists.');
      }
      throw err;
    }
  }),
);

productsRouter.delete(
  '/:id',
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const { tenantId } = req.auth!;
    await withTenantTx(tenantId, async (tx) => {
      const existing = await tx.product.findFirst({ where: { id, tenantId } });
      if (!existing) throw notFound('Product not found.');
      await tx.product.delete({ where: { id } });
    });
    res.json({ ok: true });
  }),
);
