import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx, type Tx } from '../../lib/db.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { asyncHandler, pageMeta, paginationSchema, paise, parse, slugSchema } from '../../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/rbac.js';

const paiseSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const skuSchema = z.string().trim().min(1).max(64);
const stockSchema = z.number().int().min(0).max(1_000_000_000);
const purchaseTypeSchema = z.enum(['RETAIL', 'WHOLESALE', 'BOTH', 'ENQUIRY_ONLY']);
const movementReasonSchema = z.enum(['INITIAL', 'ADJUSTMENT', 'RESTOCK', 'CORRECTION']); // RESERVATION/SALE are system-written (Stage 4)

const variantSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  sku: skuSchema,
  pricePaise: paiseSchema,
  wholesalePricePaise: paiseSchema.nullable().optional(),
  stock: stockSchema.optional(),
});

const createProductSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  sku: skuSchema,
  pricePaise: paiseSchema,
  compareAtPricePaise: paiseSchema.optional(),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  categoryId: z.uuid().nullable().optional(),
  purchaseType: purchaseTypeSchema.optional(),
  wholesalePricePaise: paiseSchema.nullable().optional(),
  minOrderQty: z.number().int().min(1).max(1_000_000).optional(),
  taxRateBps: z.number().int().min(0).max(10_000).optional(),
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
    categoryId: z.uuid().nullable().optional(),
    purchaseType: purchaseTypeSchema.optional(),
    wholesalePricePaise: paiseSchema.nullable().optional(),
    minOrderQty: z.number().int().min(1).max(1_000_000).optional(),
    taxRateBps: z.number().int().min(0).max(10_000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required.' });

const updateVariantSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    sku: skuSchema.optional(),
    pricePaise: paiseSchema.optional(),
    wholesalePricePaise: paiseSchema.nullable().optional(),
    stock: stockSchema.optional(),
    stockReason: movementReasonSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required.' });

const imageSchema = z.strictObject({
  url: z
    .url()
    .max(2048)
    .refine((u) => u.startsWith('https://'), { message: 'Image URL must use https.' }),
  altText: z.string().trim().max(300).nullable().optional(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
});

const updateImageSchema = imageSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required.' });

const searchSchema = z.string().trim().min(1).max(200).optional();

const listQuerySchema = paginationSchema.extend({
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  search: searchSchema,
  categoryId: z.uuid().optional(),
  category: slugSchema.optional(),
});

const idParamSchema = z.strictObject({ id: z.uuid() });
const variantParamsSchema = z.strictObject({ id: z.uuid(), variantId: z.uuid() });
const imageParamsSchema = z.strictObject({ id: z.uuid(), imageId: z.uuid() });

/** Escapes LIKE wildcards so user search text matches literally. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Substring search over name + SKU (ILIKE, pg_trgm-indexed). */
export const searchWhere = (search: string) => ({
  OR: [
    { name: { contains: escapeLike(search), mode: 'insensitive' as const } },
    { sku: { contains: escapeLike(search), mode: 'insensitive' as const } },
  ],
});

/** Pricing rule (Stage 3): wholesale never exceeds retail when both are set. */
function assertWholesaleLteRetail(retail: number, wholesale: number | null | undefined): void {
  if (wholesale !== null && wholesale !== undefined && wholesale > retail) {
    throw badRequest('wholesalePricePaise must not exceed pricePaise.');
  }
}

export const productInclude = {
  variants: { orderBy: { createdAt: 'asc' as const } },
  images: { orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }] },
  category: { select: { id: true, name: true, slug: true, status: true } },
};

type VariantRow = {
  id: string; name: string; sku: string; pricePaise: bigint;
  wholesalePricePaise: bigint | null; stock: number;
};
type ImageRow = { id: string; url: string; altText: string | null; sortOrder: number };
type ProductRow = {
  id: string; tenantId: string; storeId: string; name: string; description: string | null;
  sku: string; pricePaise: bigint; compareAtPricePaise: bigint | null; status: string;
  categoryId: string | null; purchaseType: string; wholesalePricePaise: bigint | null;
  minOrderQty: number; taxRateBps: number; createdAt: Date; updatedAt: Date;
  variants?: VariantRow[]; images?: ImageRow[];
  category?: { id: string; name: string; slug: string; status: string } | null;
};

export const serializeVariant = (v: VariantRow) => ({
  id: v.id,
  name: v.name,
  sku: v.sku,
  pricePaise: paise(v.pricePaise),
  wholesalePricePaise: v.wholesalePricePaise === null ? null : paise(v.wholesalePricePaise),
  stock: v.stock,
});

export const serializeImage = (i: ImageRow) => ({
  id: i.id, url: i.url, altText: i.altText, sortOrder: i.sortOrder,
});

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
  categoryId: p.categoryId,
  category: p.category
    ? { id: p.category.id, name: p.category.name, slug: p.category.slug }
    : null,
  purchaseType: p.purchaseType,
  wholesalePricePaise: p.wholesalePricePaise === null ? null : paise(p.wholesalePricePaise),
  minOrderQty: p.minOrderQty,
  taxRateBps: p.taxRateBps,
  variants: (p.variants ?? []).map(serializeVariant),
  images: (p.images ?? []).map(serializeImage),
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
});

async function assertCategoryInTenant(tx: Tx, tenantId: string, categoryId: string): Promise<void> {
  const category = await tx.category.findFirst({ where: { id: categoryId, tenantId }, select: { id: true } });
  if (!category) throw notFound('Category not found.');
}

async function recordMovement(
  tx: Tx,
  tenantId: string,
  variantId: string,
  delta: number,
  reason: z.infer<typeof movementReasonSchema>,
  createdById: string,
): Promise<void> {
  await tx.inventoryMovement.create({
    data: { tenantId, variantId, delta, reason, createdById },
  });
}

/**
 * SKU uniqueness is per tenant ACROSS products and variants (contract).
 * Per-table unique indexes cannot express that, so check both tables inside
 * the transaction, serialized by a transaction-scoped advisory lock on
 * (tenant, sku) to close the concurrent-insert race.
 */
async function assertSkuAvailable(
  tx: Tx,
  tenantId: string,
  sku: string,
  exclude: { productId?: string; variantId?: string } = {},
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId + ':' + sku}))`;
  const [product, variant] = await Promise.all([
    tx.product.findFirst({
      where: { tenantId, sku, ...(exclude.productId ? { id: { not: exclude.productId } } : {}) },
      select: { id: true },
    }),
    tx.productVariant.findFirst({
      where: { tenantId, sku, ...(exclude.variantId ? { id: { not: exclude.variantId } } : {}) },
      select: { id: true },
    }),
  ]);
  if (product || variant) {
    throw conflict('A product or variant with that SKU already exists.');
  }
}

const skuConflict = (err: unknown): never => {
  if ((err as { code?: string }).code === 'P2002') {
    throw conflict('A product or variant with that SKU already exists.');
  }
  throw err;
};

export const productsRouter = Router();
productsRouter.use(requireAuth);

productsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parse(createProductSchema, req.body);
    assertWholesaleLteRetail(input.pricePaise, input.wholesalePricePaise);
    for (const v of input.variants ?? []) assertWholesaleLteRetail(v.pricePaise, v.wholesalePricePaise);
    const { tenantId, userId } = req.auth!;
    try {
      const product = await withTenantTx(tenantId, async (tx) => {
        const store = await tx.store.findUnique({ where: { tenantId } });
        if (!store) throw notFound('Store not found. Create a store first.');
        if (input.categoryId) await assertCategoryInTenant(tx, tenantId, input.categoryId);
        const skus = [input.sku, ...(input.variants ?? []).map((v) => v.sku)];
        if (new Set(skus).size !== skus.length) {
          throw conflict('A product or variant with that SKU already exists.');
        }
        for (const sku of skus) await assertSkuAvailable(tx, tenantId, sku);
        const created = await tx.product.create({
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
            categoryId: input.categoryId ?? null,
            purchaseType: input.purchaseType ?? 'BOTH',
            wholesalePricePaise:
              input.wholesalePricePaise == null ? null : BigInt(input.wholesalePricePaise),
            minOrderQty: input.minOrderQty ?? 1,
            taxRateBps: input.taxRateBps ?? 0,
            ...(input.variants
              ? {
                  variants: {
                    create: input.variants.map((v) => ({
                      name: v.name,
                      sku: v.sku,
                      pricePaise: BigInt(v.pricePaise),
                      wholesalePricePaise:
                        v.wholesalePricePaise == null ? null : BigInt(v.wholesalePricePaise),
                      stock: v.stock ?? 0,
                    })),
                  },
                }
              : {}),
          },
          include: productInclude,
        });
        for (const v of created.variants) {
          await recordMovement(tx, tenantId, v.id, v.stock, 'INITIAL', userId);
        }
        return created;
      });
      res.status(201).json({ product: serializeProduct(product) });
    } catch (err) {
      skuConflict(err);
    }
  }),
);

productsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parse(listQuerySchema, req.query);
    const { tenantId } = req.auth!;
    const { items, total } = await withTenantTx(tenantId, async (tx) => {
      let categoryId = query.categoryId;
      if (query.category) {
        const category = await tx.category.findFirst({
          where: { tenantId, slug: query.category },
          select: { id: true },
        });
        categoryId = category?.id ?? '00000000-0000-0000-0000-000000000000';
      }
      const where = {
        tenantId,
        ...(query.status ? { status: query.status } : {}),
        ...(categoryId ? { categoryId } : {}),
        ...(query.search ? searchWhere(query.search) : {}),
      };
      const [items, total] = await Promise.all([
        tx.product.findMany({
          where,
          include: productInclude,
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
    const product = await withTenantTx(tenantId, (tx) =>
      tx.product.findFirst({ where: { id, tenantId }, include: productInclude }),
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
        // Validate pricing against the merged (post-update) state.
        const retail = input.pricePaise ?? Number(existing.pricePaise);
        const wholesale =
          input.wholesalePricePaise !== undefined
            ? input.wholesalePricePaise
            : existing.wholesalePricePaise === null
              ? null
              : Number(existing.wholesalePricePaise);
        assertWholesaleLteRetail(retail, wholesale);
        if (input.categoryId) await assertCategoryInTenant(tx, tenantId, input.categoryId);
        if (input.sku !== undefined && input.sku !== existing.sku) {
          await assertSkuAvailable(tx, tenantId, input.sku, { productId: id });
        }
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
            ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
            ...(input.purchaseType !== undefined ? { purchaseType: input.purchaseType } : {}),
            ...(input.wholesalePricePaise !== undefined
              ? {
                  wholesalePricePaise:
                    input.wholesalePricePaise === null ? null : BigInt(input.wholesalePricePaise),
                }
              : {}),
            ...(input.minOrderQty !== undefined ? { minOrderQty: input.minOrderQty } : {}),
            ...(input.taxRateBps !== undefined ? { taxRateBps: input.taxRateBps } : {}),
          },
          include: productInclude,
        });
      });
      res.json({ product: serializeProduct(product) });
    } catch (err) {
      skuConflict(err);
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

// ── Variants (full CRUD, Stage 3) ────────────────────────────────────────────

async function assertProductInTenant(tx: Tx, tenantId: string, productId: string): Promise<void> {
  const product = await tx.product.findFirst({ where: { id: productId, tenantId }, select: { id: true } });
  if (!product) throw notFound('Product not found.');
}

productsRouter.post(
  '/:id/variants',
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const input = parse(variantSchema, req.body);
    assertWholesaleLteRetail(input.pricePaise, input.wholesalePricePaise);
    const { tenantId, userId } = req.auth!;
    try {
      const variant = await withTenantTx(tenantId, async (tx) => {
        await assertProductInTenant(tx, tenantId, id);
        await assertSkuAvailable(tx, tenantId, input.sku);
        const created = await tx.productVariant.create({
          data: {
            tenantId,
            productId: id,
            name: input.name,
            sku: input.sku,
            pricePaise: BigInt(input.pricePaise),
            wholesalePricePaise:
              input.wholesalePricePaise == null ? null : BigInt(input.wholesalePricePaise),
            stock: input.stock ?? 0,
          },
        });
        await recordMovement(tx, tenantId, created.id, created.stock, 'INITIAL', userId);
        return created;
      });
      res.status(201).json({ variant: serializeVariant(variant) });
    } catch (err) {
      skuConflict(err);
    }
  }),
);

productsRouter.patch(
  '/:id/variants/:variantId',
  asyncHandler(async (req, res) => {
    const { id, variantId } = parse(variantParamsSchema, req.params);
    const input = parse(updateVariantSchema, req.body);
    const { tenantId, userId } = req.auth!;
    try {
      const variant = await withTenantTx(tenantId, async (tx) => {
        const existing = await tx.productVariant.findFirst({
          where: { id: variantId, productId: id, tenantId },
        });
        if (!existing) throw notFound('Variant not found.');
        const retail = input.pricePaise ?? Number(existing.pricePaise);
        const wholesale =
          input.wholesalePricePaise !== undefined
            ? input.wholesalePricePaise
            : existing.wholesalePricePaise === null
              ? null
              : Number(existing.wholesalePricePaise);
        assertWholesaleLteRetail(retail, wholesale);
        if (input.sku !== undefined && input.sku !== existing.sku) {
          await assertSkuAvailable(tx, tenantId, input.sku, { variantId });
        }
        const updated = await tx.productVariant.update({
          where: { id: variantId },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.sku !== undefined ? { sku: input.sku } : {}),
            ...(input.pricePaise !== undefined ? { pricePaise: BigInt(input.pricePaise) } : {}),
            ...(input.wholesalePricePaise !== undefined
              ? {
                  wholesalePricePaise:
                    input.wholesalePricePaise === null ? null : BigInt(input.wholesalePricePaise),
                }
              : {}),
            ...(input.stock !== undefined ? { stock: input.stock } : {}),
          },
        });
        if (input.stock !== undefined && input.stock !== existing.stock) {
          await recordMovement(
            tx, tenantId, variantId, input.stock - existing.stock,
            input.stockReason ?? 'ADJUSTMENT', userId,
          );
        }
        return updated;
      });
      res.json({ variant: serializeVariant(variant) });
    } catch (err) {
      skuConflict(err);
    }
  }),
);

productsRouter.delete(
  '/:id/variants/:variantId',
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const { id, variantId } = parse(variantParamsSchema, req.params);
    const { tenantId } = req.auth!;
    await withTenantTx(tenantId, async (tx) => {
      const existing = await tx.productVariant.findFirst({
        where: { id: variantId, productId: id, tenantId },
        select: { id: true },
      });
      if (!existing) throw notFound('Variant not found.');
      await tx.productVariant.delete({ where: { id: variantId } });
    });
    res.json({ ok: true });
  }),
);

productsRouter.get(
  '/:id/variants/:variantId/movements',
  asyncHandler(async (req, res) => {
    const { id, variantId } = parse(variantParamsSchema, req.params);
    const query = parse(paginationSchema, req.query);
    const { tenantId } = req.auth!;
    const { items, total } = await withTenantTx(tenantId, async (tx) => {
      const variant = await tx.productVariant.findFirst({
        where: { id: variantId, productId: id, tenantId },
        select: { id: true },
      });
      if (!variant) throw notFound('Variant not found.');
      const where = { tenantId, variantId };
      const [items, total] = await Promise.all([
        tx.inventoryMovement.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.inventoryMovement.count({ where }),
      ]);
      return { items, total };
    });
    res.json({
      movements: items.map((m) => ({
        id: m.id,
        variantId: m.variantId,
        delta: m.delta,
        reason: m.reason,
        createdById: m.createdById,
        createdAt: m.createdAt.toISOString(),
      })),
      pagination: pageMeta(query.page, query.pageSize, total),
    });
  }),
);

// ── Product image metadata (Stage 3; no binary upload yet) ──────────────────

productsRouter.post(
  '/:id/images',
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const input = parse(imageSchema, req.body);
    const { tenantId } = req.auth!;
    const image = await withTenantTx(tenantId, async (tx) => {
      await assertProductInTenant(tx, tenantId, id);
      return tx.productImage.create({
        data: {
          tenantId,
          productId: id,
          url: input.url,
          altText: input.altText ?? null,
          sortOrder: input.sortOrder ?? 0,
        },
      });
    });
    res.status(201).json({ image: serializeImage(image) });
  }),
);

productsRouter.patch(
  '/:id/images/:imageId',
  asyncHandler(async (req, res) => {
    const { id, imageId } = parse(imageParamsSchema, req.params);
    const input = parse(updateImageSchema, req.body);
    const { tenantId } = req.auth!;
    const image = await withTenantTx(tenantId, async (tx) => {
      const existing = await tx.productImage.findFirst({
        where: { id: imageId, productId: id, tenantId },
        select: { id: true },
      });
      if (!existing) throw notFound('Image not found.');
      return tx.productImage.update({
        where: { id: imageId },
        data: {
          ...(input.url !== undefined ? { url: input.url } : {}),
          ...(input.altText !== undefined ? { altText: input.altText } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        },
      });
    });
    res.json({ image: serializeImage(image) });
  }),
);

productsRouter.delete(
  '/:id/images/:imageId',
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const { id, imageId } = parse(imageParamsSchema, req.params);
    const { tenantId } = req.auth!;
    await withTenantTx(tenantId, async (tx) => {
      const existing = await tx.productImage.findFirst({
        where: { id: imageId, productId: id, tenantId },
        select: { id: true },
      });
      if (!existing) throw notFound('Image not found.');
      await tx.productImage.delete({ where: { id: imageId } });
    });
    res.json({ ok: true });
  }),
);
