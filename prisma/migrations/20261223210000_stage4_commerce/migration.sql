-- Stage 4 commerce: customers, guest carts, checkout/orders with snapshots,
-- inventory reservations, per-tenant order numbers, GST fields.
-- DDL mirrors prisma/schema.prisma; RLS + checks by hand (same pattern as
-- Stages 1-3: fail-closed, transaction-local app.tenant_id).

ALTER TYPE "InventoryMovementReason" ADD VALUE 'RESERVATION';
ALTER TYPE "InventoryMovementReason" ADD VALUE 'RESERVATION_RELEASE';
ALTER TYPE "InventoryMovementReason" ADD VALUE 'SALE';

CREATE TYPE "CustomerType" AS ENUM ('RETAIL', 'WHOLESALE');
CREATE TYPE "CustomerStatus" AS ENUM ('ACTIVE', 'BLOCKED');
CREATE TYPE "CartStatus" AS ENUM ('ACTIVE', 'CONVERTED', 'EXPIRED');
CREATE TYPE "OrderStatus" AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED');
CREATE TYPE "PaymentMethod" AS ENUM ('COD', 'MANUAL');
CREATE TYPE "AppliedPurchaseType" AS ENUM ('RETAIL', 'WHOLESALE');
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'CONSUMED', 'RELEASED', 'EXPIRED');

-- GST configuration (merchant-set, flexible; no hardcoded legal rates).
ALTER TABLE "stores" ADD COLUMN "gstin" TEXT;
ALTER TABLE "products" ADD COLUMN "tax_rate_bps" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "products" ADD CONSTRAINT "products_tax_rate_bps_range"
  CHECK ("tax_rate_bps" >= 0 AND "tax_rate_bps" <= 10000);

CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "gstin" TEXT,
    "customer_type" "CustomerType" NOT NULL DEFAULT 'RETAIL',
    "status" "CustomerStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);
-- Unique per tenant when present (multiple NULL emails allowed by Postgres).
CREATE UNIQUE INDEX "customers_tenant_id_email_key" ON "customers"("tenant_id", "email");
CREATE UNIQUE INDEX "customers_tenant_id_id_key" ON "customers"("tenant_id", "id");
CREATE INDEX "customers_tenant_id_status_idx" ON "customers"("tenant_id", "status");
ALTER TABLE "customers" ADD CONSTRAINT "customers_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "carts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "customer_id" UUID,
    "customer_type" "CustomerType" NOT NULL DEFAULT 'RETAIL',
    "token_hash" TEXT NOT NULL,
    "status" "CartStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "carts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "carts_token_hash_key" ON "carts"("token_hash");
CREATE UNIQUE INDEX "carts_tenant_id_id_key" ON "carts"("tenant_id", "id");
CREATE INDEX "carts_tenant_id_expires_at_idx" ON "carts"("tenant_id", "expires_at");
ALTER TABLE "carts" ADD CONSTRAINT "carts_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "carts" ADD CONSTRAINT "carts_tenant_id_store_id_fkey"
  FOREIGN KEY ("tenant_id", "store_id") REFERENCES "stores"("tenant_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "carts" ADD CONSTRAINT "carts_tenant_id_customer_id_fkey"
  FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id")
  ON DELETE SET NULL ("customer_id") ON UPDATE CASCADE;

CREATE TABLE "cart_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "cart_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cart_items_quantity_positive" CHECK ("quantity" >= 1)
);
CREATE UNIQUE INDEX "cart_items_cart_id_variant_id_key" ON "cart_items"("cart_id", "variant_id");
CREATE INDEX "cart_items_tenant_id_cart_id_idx" ON "cart_items"("tenant_id", "cart_id");
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_tenant_id_cart_id_fkey"
  FOREIGN KEY ("tenant_id", "cart_id") REFERENCES "carts"("tenant_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_tenant_id_variant_id_fkey"
  FOREIGN KEY ("tenant_id", "variant_id") REFERENCES "product_variants"("tenant_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "order_counters" (
    "tenant_id" UUID NOT NULL,
    "next_value" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "order_counters_pkey" PRIMARY KEY ("tenant_id"),
    CONSTRAINT "order_counters_next_positive" CHECK ("next_value" >= 1)
);
ALTER TABLE "order_counters" ADD CONSTRAINT "order_counters_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "customer_id" UUID,
    "order_number" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "payment_method" "PaymentMethod" NOT NULL,
    "customer_name" TEXT NOT NULL,
    "customer_email" TEXT,
    "customer_phone" TEXT,
    "customer_gstin" TEXT,
    "shipping_address" JSONB NOT NULL,
    "subtotal_paise" BIGINT NOT NULL,
    "tax_paise" BIGINT NOT NULL,
    "total_paise" BIGINT NOT NULL,
    "tracking_token_hash" TEXT NOT NULL,
    "idempotency_key" TEXT,
    "reservation_expires_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "shipped_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "orders_amounts_non_negative"
      CHECK ("subtotal_paise" >= 0 AND "tax_paise" >= 0 AND "total_paise" >= 0),
    CONSTRAINT "orders_total_is_subtotal_plus_tax"
      CHECK ("total_paise" = "subtotal_paise" + "tax_paise")
);
CREATE UNIQUE INDEX "orders_tenant_id_order_number_key" ON "orders"("tenant_id", "order_number");
CREATE UNIQUE INDEX "orders_tenant_id_idempotency_key_key" ON "orders"("tenant_id", "idempotency_key");
CREATE UNIQUE INDEX "orders_tenant_id_id_key" ON "orders"("tenant_id", "id");
CREATE UNIQUE INDEX "orders_tracking_token_hash_key" ON "orders"("tracking_token_hash");
CREATE INDEX "orders_tenant_id_status_created_at_idx" ON "orders"("tenant_id", "status", "created_at");
ALTER TABLE "orders" ADD CONSTRAINT "orders_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_tenant_id_store_id_fkey"
  FOREIGN KEY ("tenant_id", "store_id") REFERENCES "stores"("tenant_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_tenant_id_customer_id_fkey"
  FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id")
  ON DELETE SET NULL ("customer_id") ON UPDATE CASCADE;

CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "product_id" UUID,
    "variant_id" UUID,
    "product_name" TEXT NOT NULL,
    "variant_name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "unit_price_paise" BIGINT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "purchase_type_applied" "AppliedPurchaseType" NOT NULL,
    "tax_rate_bps" INTEGER NOT NULL,
    "line_subtotal_paise" BIGINT NOT NULL,
    "tax_paise" BIGINT NOT NULL,
    "line_total_paise" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "order_items_quantity_positive" CHECK ("quantity" >= 1),
    CONSTRAINT "order_items_amounts_non_negative"
      CHECK ("unit_price_paise" >= 0 AND "line_subtotal_paise" >= 0
             AND "tax_paise" >= 0 AND "line_total_paise" >= 0),
    CONSTRAINT "order_items_line_total"
      CHECK ("line_total_paise" = "line_subtotal_paise" + "tax_paise")
);
CREATE INDEX "order_items_tenant_id_order_id_idx" ON "order_items"("tenant_id", "order_id");
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_tenant_id_order_id_fkey"
  FOREIGN KEY ("tenant_id", "order_id") REFERENCES "orders"("tenant_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_tenant_id_product_id_fkey"
  FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id")
  ON DELETE SET NULL ("product_id") ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_tenant_id_variant_id_fkey"
  FOREIGN KEY ("tenant_id", "variant_id") REFERENCES "product_variants"("tenant_id", "id")
  ON DELETE SET NULL ("variant_id") ON UPDATE CASCADE;

CREATE TABLE "inventory_reservations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "inventory_reservations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reservations_quantity_positive" CHECK ("quantity" >= 1)
);
CREATE INDEX "inventory_reservations_tenant_id_status_expires_at_idx"
  ON "inventory_reservations"("tenant_id", "status", "expires_at");
CREATE INDEX "inventory_reservations_tenant_id_order_id_idx"
  ON "inventory_reservations"("tenant_id", "order_id");
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_tenant_id_order_id_fkey"
  FOREIGN KEY ("tenant_id", "order_id") REFERENCES "orders"("tenant_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_tenant_id_variant_id_fkey"
  FOREIGN KEY ("tenant_id", "variant_id") REFERENCES "product_variants"("tenant_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Row-Level Security: commerce data is merchant/guest-token private.
-- No public SELECT policy on any Stage 4 table; guest cart/checkout/tracking
-- resolve the tenant server-side (slug / token prefix) and run inside
-- withTenantTx, exactly like merchant requests.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers','carts','cart_items','order_counters',
                           'orders','order_items','inventory_reservations']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT USING ("tenant_id" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t || '_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT WITH CHECK ("tenant_id" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t || '_insert', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR UPDATE USING ("tenant_id" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK ("tenant_id" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t || '_update', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR DELETE USING ("tenant_id" = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t || '_delete', t);
  END LOOP;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'saas_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "customers", "carts", "cart_items", "order_counters", "orders", "order_items", "inventory_reservations" TO saas_app';
  END IF;
END
$$;

-- Cross-tenant discovery for the reservation-expiry sweep: the runtime role
-- cannot scan other tenants' reservations under RLS, so this SECURITY
-- DEFINER function returns only (tenant_id, order_id) pairs with expired
-- ACTIVE reservations. The sweep then processes each order inside its own
-- tenant transaction. No order/customer data is exposed by the function.
CREATE OR REPLACE FUNCTION public.expired_reservation_orders()
RETURNS TABLE (tenant_id UUID, order_id UUID)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT r."tenant_id", r."order_id"
  FROM "inventory_reservations" r
  WHERE r."status" = 'ACTIVE' AND r."expires_at" <= now()
$$;
REVOKE ALL ON FUNCTION public.expired_reservation_orders() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'saas_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.expired_reservation_orders() TO saas_app';
  END IF;
END
$$;
