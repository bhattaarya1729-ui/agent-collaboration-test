import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/db.js';
import { notFound } from '../../lib/errors.js';
import { asyncHandler, pageMeta, paginationSchema, parse, slugSchema } from '../../lib/http.js';
import { serializeProduct } from '../products/routes.js';
import { serializeStore } from '../stores/routes.js';

/**
 * Public storefront realm: no authentication, PUBLISHED data only.
 * App filters enforce this; RLS SELECT policies enforce it again at the
 * database layer (draft rows are invisible without tenant context).
 */
export const publicRouter = Router();

const slugParam = z.strictObject({ slug: slugSchema });
const slugProductParams = z.strictObject({ slug: slugSchema, productId: z.uuid() });

async function publishedStore(slug: string) {
  const store = await prisma.store.findFirst({ where: { slug, status: 'PUBLISHED' } });
  if (!store) throw notFound('Store not found.');
  return store;
}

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
  '/stores/:slug/products',
  asyncHandler(async (req, res) => {
    const { slug } = parse(slugParam, req.params);
    const query = parse(paginationSchema, req.query);
    const store = await publishedStore(slug);
    const where = { storeId: store.id, status: 'PUBLISHED' as const };
    const [items, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: { variants: true },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.product.count({ where }),
    ]);
    res.json({
      products: items.map((p) => {
        const { tenantId: _t, storeId: _s, ...rest } = serializeProduct(p);
        return rest;
      }),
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
      include: { variants: true },
    });
    if (!product) throw notFound('Product not found.');
    const { tenantId: _t, storeId: _s, ...rest } = serializeProduct(product);
    res.json({ product: rest });
  }),
);
