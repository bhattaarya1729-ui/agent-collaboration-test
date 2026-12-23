import { Router } from 'express';
import { z } from 'zod';
import { withTenantTx } from '../../lib/db.js';
import { conflict, notFound } from '../../lib/errors.js';
import { asyncHandler, pageMeta, paginationSchema, parse } from '../../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/rbac.js';
import { GSTIN_REGEX, normalizeGstin } from '../commerce/pricing.js';
import { escapeLike } from '../products/routes.js';

/**
 * Merchant-side customer records (Stage 4). No customer auth/passwords this
 * stage — guest checkout supplies details and upserts a record by email.
 * RBAC: STAFF read/create/update; OWNER/ADMIN delete.
 */
const gstinSchema = z
  .string()
  .trim()
  .transform(normalizeGstin)
  .refine((v) => GSTIN_REGEX.test(v), { message: 'Invalid GSTIN format.' });

const customerFields = {
  name: z.string().trim().min(1).max(200),
  email: z.email().max(254).transform((v) => v.toLowerCase()),
  phone: z.string().trim().min(5).max(20),
  gstin: gstinSchema,
  customerType: z.enum(['RETAIL', 'WHOLESALE']),
  status: z.enum(['ACTIVE', 'BLOCKED']),
};

const createCustomerSchema = z.strictObject({
  name: customerFields.name,
  email: customerFields.email.nullable().optional(),
  phone: customerFields.phone.nullable().optional(),
  gstin: customerFields.gstin.nullable().optional(),
  customerType: customerFields.customerType.optional(),
  status: customerFields.status.optional(),
});

const updateCustomerSchema = z
  .strictObject({
    name: customerFields.name.optional(),
    email: customerFields.email.nullable().optional(),
    phone: customerFields.phone.nullable().optional(),
    gstin: customerFields.gstin.nullable().optional(),
    customerType: customerFields.customerType.optional(),
    status: customerFields.status.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'At least one field is required.' });

const listQuerySchema = paginationSchema.extend({
  status: z.enum(['ACTIVE', 'BLOCKED']).optional(),
  customerType: z.enum(['RETAIL', 'WHOLESALE']).optional(),
  search: z.string().trim().min(1).max(200).optional(),
});

const idParamSchema = z.strictObject({ id: z.uuid() });

type CustomerRow = {
  id: string; tenantId: string; name: string; email: string | null;
  phone: string | null; gstin: string | null; customerType: string;
  status: string; createdAt: Date; updatedAt: Date;
};

export const serializeCustomer = (c: CustomerRow) => ({
  id: c.id,
  tenantId: c.tenantId,
  name: c.name,
  email: c.email,
  phone: c.phone,
  gstin: c.gstin,
  customerType: c.customerType,
  status: c.status,
  createdAt: c.createdAt.toISOString(),
  updatedAt: c.updatedAt.toISOString(),
});

const emailConflict = (err: unknown): never => {
  if ((err as { code?: string }).code === 'P2002') {
    throw conflict('A customer with that email already exists.');
  }
  throw err;
};

export const customersRouter = Router();
customersRouter.use(requireAuth);

customersRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parse(createCustomerSchema, req.body);
    const { tenantId } = req.auth!;
    try {
      const customer = await withTenantTx(tenantId, (tx) =>
        tx.customer.create({
          data: {
            tenantId,
            name: input.name,
            email: input.email ?? null,
            phone: input.phone ?? null,
            gstin: input.gstin ?? null,
            customerType: input.customerType ?? 'RETAIL',
            status: input.status ?? 'ACTIVE',
          },
        }),
      );
      res.status(201).json({ customer: serializeCustomer(customer) });
    } catch (err) {
      emailConflict(err);
    }
  }),
);

customersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parse(listQuerySchema, req.query);
    const { tenantId } = req.auth!;
    const where = {
      tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.customerType ? { customerType: query.customerType } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: escapeLike(query.search), mode: 'insensitive' as const } },
              { email: { contains: escapeLike(query.search), mode: 'insensitive' as const } },
              { phone: { contains: escapeLike(query.search), mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const { items, total } = await withTenantTx(tenantId, async (tx) => {
      const [items, total] = await Promise.all([
        tx.customer.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.customer.count({ where }),
      ]);
      return { items, total };
    });
    res.json({
      customers: items.map(serializeCustomer),
      pagination: pageMeta(query.page, query.pageSize, total),
    });
  }),
);

customersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const { tenantId } = req.auth!;
    const customer = await withTenantTx(tenantId, (tx) =>
      tx.customer.findFirst({ where: { id, tenantId } }),
    );
    if (!customer) throw notFound('Customer not found.');
    res.json({ customer: serializeCustomer(customer) });
  }),
);

customersRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const input = parse(updateCustomerSchema, req.body);
    const { tenantId } = req.auth!;
    try {
      const customer = await withTenantTx(tenantId, async (tx) => {
        const existing = await tx.customer.findFirst({ where: { id, tenantId }, select: { id: true } });
        if (!existing) throw notFound('Customer not found.');
        return tx.customer.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.email !== undefined ? { email: input.email } : {}),
            ...(input.phone !== undefined ? { phone: input.phone } : {}),
            ...(input.gstin !== undefined ? { gstin: input.gstin } : {}),
            ...(input.customerType !== undefined ? { customerType: input.customerType } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
          },
        });
      });
      res.json({ customer: serializeCustomer(customer) });
    } catch (err) {
      emailConflict(err);
    }
  }),
);

customersRouter.delete(
  '/:id',
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const { id } = parse(idParamSchema, req.params);
    const { tenantId } = req.auth!;
    await withTenantTx(tenantId, async (tx) => {
      const existing = await tx.customer.findFirst({ where: { id, tenantId }, select: { id: true } });
      if (!existing) throw notFound('Customer not found.');
      // Orders/carts keep snapshots; customer link SET NULLs.
      await tx.customer.delete({ where: { id } });
    });
    res.json({ ok: true });
  }),
);
