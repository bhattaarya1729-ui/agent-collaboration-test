import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/db.js';
import { notFound } from '../../lib/errors.js';
import { asyncHandler, pageMeta, paginationSchema, parse, slugSchema } from '../../lib/http.js';
import { productInclude, searchWhere, serializeProduct } from '../products/routes.js';
import { serializeStore } from '../stores/routes.js';

/**
 * Public storefront realm: no authentication, PUBLISHED data only.
 * App filters enforce this; RLS SELECT policies enforce it again at the
 * database layer (draft rows are invisible without tenant context).
 * Public product payloads include purchaseType + retail/wholesale pricing
 * fields (Stage 3): for ENQUIRY_ONLY the frontend must not present prices
 * as purchasable — the flag, not field removal, is the contract.
 */
export const publicRouter = Router();

const slugParam = z.strictObject({ slug: slugSchema });
const slugProductParams = z.strictObject({ slug: slugSchema, productId: z.uuid() });
const publicListQuery = paginationSchema.extend({
  search: z.string().trim().min(1).max(200).optional(),
  category: slugSchema.optional(),
});

async function publishedStore(slug: string) {
  const store = await prisma.store.findFirst({ where: { slug, status: 'PUBLISHED' } });
  if (!store) throw notFound('Store not found.');
  return store;
}

const toPublicProduct = (p: Parameters<typeof serializeProduct>[0]) => {
  const { tenantId: _t, storeId: _s, categoryId: _c, ...rest } = serializeProduct(p);
  return rest;
};

publicRouter.get(
  '/stores/:slug',
  asyncHandler(async (req, res) => {
    const { slug } = parse(slugParam, req.params);
    const store = await publishedStore(slug);
    const { tenantId: _tenantId, ...publicStore } = serializeStore(store);
    res.json({ store: publicStore });
  }),
);

publicRouter.get(
  '/stores/:slug/categories',
  asyncHandler(async (req, res) => {
    const { slug } = parse(slugParam, req.params);
    const store = await publishedStore(slug);
    const categories = await prisma.category.findMany({
      where: { tenantId: store.tenantId, status: 'PUBLISHED' },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    res.json({
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        parentId: c.parentId,
        sortOrder: c.sortOrder,
      })),
    });
  }),
);

publicRouter.get(
  '/stores/:slug/products',
  asyncHandler(async (req, res) => {
    const { slug } = parse(slugParam, req.params);
    const query = parse(publicListQuery, req.query);
    const store = await publishedStore(slug);
    let categoryId: string | undefined;
    if (query.category) {
      // Unknown or DRAFT category slug -> empty list (no existence leak).
      const category = await prisma.category.findFirst({
        where: { tenantId: store.tenantId, slug: query.category, status: 'PUBLISHED' },
        select: { id: true },
      });
      categoryId = category?.id ?? '00000000-0000-0000-0000-000000000000';
    }
    const where = {
      storeId: store.id,
      status: 'PUBLISHED' as const,
      ...(categoryId ? { categoryId } : {}),
      ...(query.search ? searchWhere(query.search) : {}),
    };
    const [items, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: productInclude,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.product.count({ where }),
    ]);
    res.json({
      products: items.map(toPublicProduct),
      pagination: pageMeta(query.page, query.pageSize, total),
    });
  }),
);

publicRouter.get(
  '/stores/:slug/products/:productId',
  asyncHandler(async (req, res) => {
    const { slug, productId } = parse(slugProductParams, req.params);
    const store = await publishedStore(slug);
    const product = await prisma.product.findFirst({
      where: { id: productId, storeId: store.id, status: 'PUBLISHED' },
      include: productInclude,
    });
    if (!product) throw notFound('Product not found.');
    res.json({ product: toPublicProduct(product) });
  }),
);
