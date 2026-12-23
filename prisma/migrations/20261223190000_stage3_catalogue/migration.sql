-- Stage 3 catalogue depth: categories, variant CRUD support, retail/wholesale
-- pricing, search indexes, product image metadata, inventory movements.
-- DDL mirrors prisma/schema.prisma; RLS + checks + trigram indexes by hand.

CREATE TYPE "CategoryStatus" AS ENUM ('DRAFT', 'PUBLISHED');
CREATE TYPE "PurchaseType" AS ENUM ('RETAIL', 'WHOLESALE', 'BOTH', 'ENQUIRY_ONLY');
CREATE TYPE "InventoryMovementReason" AS ENUM ('INITIAL', 'ADJUSTMENT', 'RESTOCK', 'CORRECTION');

-- Categories (tenant-owned; slug unique per tenant; optional parent).
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "parent_id" UUID,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "status" "CategoryStatus" NOT NULL DEFAULT 'PUBLISHED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "categories_tenant_id_slug_key" ON "categories"("tenant_id", "slug");
CREATE UNIQUE INDEX "categories_tenant_id_id_key" ON "categories"("tenant_id", "id");
CREATE INDEX "categories_tenant_id_parent_id_idx" ON "categories"("tenant_id", "parent_id");
ALTER TABLE "categories" ADD CONSTRAINT "categories_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Composite self-FK: parent must belong to the same tenant. SET NULL with a
-- column list (PG15+) so deleting a parent only nulls parent_id, never
-- tenant_id. App additionally rejects cycles / depth > 5.
ALTER TABLE "categories" ADD CONSTRAINT "categories_tenant_id_parent_id_fkey"
  FOREIGN KEY ("tenant_id", "parent_id") REFERENCES "categories"("tenant_id", "id")
  ON DELETE SET NULL ("parent_id") ON UPDATE CASCADE;

-- Product additions: category assignment + retail/wholesale pricing.
ALTER TABLE "products"
  ADD COLUMN "category_id" UUID,
  ADD COLUMN "purchase_type" "PurchaseType" NOT NULL DEFAULT 'BOTH',
  ADD COLUMN "wholesale_price_paise" BIGINT,
  ADD COLUMN "min_order_qty" INTEGER NOT NULL DEFAULT 1;
CREATE INDEX "products_tenant_id_category_id_idx" ON "products"("tenant_id", "category_id");
ALTER TABLE "products" ADD CONSTRAINT "products_tenant_id_category_id_fkey"
  FOREIGN KEY ("tenant_id", "category_id") REFERENCES "categories"("tenant_id", "id")
  ON DELETE SET NULL ("category_id") ON UPDATE CASCADE;
ALTER TABLE "products" ADD CONSTRAINT "products_wholesale_lte_retail"
  CHECK ("wholesale_price_paise" IS NULL OR "wholesale_price_paise" <= "price_paise");
ALTER TABLE "products" ADD CONSTRAINT "products_wholesale_non_negative"
  CHECK ("wholesale_price_paise" IS NULL OR "wholesale_price_paise" >= 0);
ALTER TABLE "products" ADD CONSTRAINT "products_min_order_qty_positive"
  CHECK ("min_order_qty" >= 1);

-- Variant wholesale override + composite-unique target for movement FKs.
ALTER TABLE "product_variants" ADD COLUMN "wholesale_price_paise" BIGINT;
CREATE UNIQUE INDEX "product_variants_tenant_id_id_key" ON "product_variants"("tenant_id", "id");
ALTER TABLE "product_variants" ADD CONSTRAINT "variants_wholesale_lte_retail"
  CHECK ("wholesale_price_paise" IS NULL OR "wholesale_price_paise" <= "price_paise");
ALTER TABLE "product_variants" ADD CONSTRAINT "variants_wholesale_non_negative"
  CHECK ("wholesale_price_paise" IS NULL OR "wholesale_price_paise" >= 0);
-- Stock can never go negative (app validates too; DB is the second layer).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'variants_stock_non_negative') THEN
    ALTER TABLE "product_variants" ADD CONSTRAINT "variants_stock_non_negative" CHECK ("stock" >= 0);
  END IF;
END $$;

-- Product image metadata only (https URL supplied by merchant; no uploads).
CREATE TABLE "product_images" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "alt_text" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "product_images_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "product_images_tenant_id_product_id_sort_order_idx"
  ON "product_images"("tenant_id", "product_id", "sort_order");
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_tenant_id_product_id_fkey"
  FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Append-only inventory movement ledger.
CREATE TABLE "inventory_movements" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" "InventoryMovementReason" NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "inventory_movements_tenant_id_variant_id_created_at_idx"
  ON "inventory_movements"("tenant_id", "variant_id", "created_at");
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_tenant_id_variant_id_fkey"
  FOREIGN KEY ("tenant_id", "variant_id") REFERENCES "product_variants"("tenant_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Search: substring ILIKE on name/SKU accelerated by pg_trgm GIN indexes.
-- Extension verified available in the test database (pg_trgm 1.6). If a
-- managed provider forbids CREATE EXTENSION, search still works via seq
-- scan ILIKE; only the indexes are lost.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "products_name_trgm_idx" ON "products" USING GIN ("name" gin_trgm_ops);
CREATE INDEX "products_sku_trgm_idx" ON "products" USING GIN ("sku" gin_trgm_ops);

-- ── Row-Level Security (fail-closed, same pattern as Stages 1-2) ───────────
ALTER TABLE "categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY "categories_select" ON "categories" FOR SELECT
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR ("status" = 'PUBLISHED' AND EXISTS (
      SELECT 1 FROM "stores" s WHERE s."tenant_id" = "categories"."tenant_id" AND s."status" = 'PUBLISHED'
    ))
  );
CREATE POLICY "categories_insert" ON "categories" FOR INSERT
  WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY "categories_update" ON "categories" FOR UPDATE
  USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY "categories_delete" ON "categories" FOR DELETE
  USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE "product_images" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_images" FORCE ROW LEVEL SECURITY;
CREATE POLICY "images_select" ON "product_images" FOR SELECT
  USING (
    "tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM "products" p JOIN "stores" s ON s."id" = p."store_id"
      WHERE p."id" = "product_images"."product_id"
        AND p."status" = 'PUBLISHED' AND s."status" = 'PUBLISHED'
    )
  );
CREATE POLICY "images_insert" ON "product_images" FOR INSERT
  WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY "images_update" ON "product_images" FOR UPDATE
  USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY "images_delete" ON "product_images" FOR DELETE
  USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- Movements are merchant-internal: tenant context only, no public policy.
ALTER TABLE "inventory_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_movements" FORCE ROW LEVEL SECURITY;
CREATE POLICY "movements_select" ON "inventory_movements" FOR SELECT
  USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY "movements_insert" ON "inventory_movements" FOR INSERT
  WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY "movements_update" ON "inventory_movements" FOR UPDATE
  USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY "movements_delete" ON "inventory_movements" FOR DELETE
  USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'saas_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "categories", "product_images", "inventory_movements" TO saas_app';
  END IF;
END
$$;
