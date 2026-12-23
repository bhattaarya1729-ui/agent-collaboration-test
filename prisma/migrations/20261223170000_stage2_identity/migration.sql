-- Stage 2 identity hardening: email verification, password reset, invitations.
-- DDL mirrors prisma/schema.prisma; RLS + partial index + slug function by hand.

-- Email verification state (null = unverified). Existing users stay unverified;
-- verification is not gating in Stage 2 (see docs/api-contract.md).
ALTER TABLE "users" ADD COLUMN "email_verified_at" TIMESTAMP(3);

-- CreateEnum
CREATE TYPE "AuthTokenPurpose" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');

-- CreateTable: identity-realm tokens. No RLS by design (same as sessions):
-- access is by exact token-hash lookup, then scoped to that user. Only the
-- SHA-256 hash is stored; used_at is set on consume or when superseded by a
-- newer token for the same purpose.
CREATE TABLE "auth_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "AuthTokenPurpose" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "auth_tokens_token_hash_key" ON "auth_tokens"("token_hash");
CREATE INDEX "auth_tokens_user_id_purpose_idx" ON "auth_tokens"("user_id", "purpose");
CREATE INDEX "auth_tokens_expires_at_idx" ON "auth_tokens"("expires_at");
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: tenant-owned staff invitations.
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "MembershipRole" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "invited_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");
CREATE INDEX "invitations_tenant_id_email_idx" ON "invitations"("tenant_id", "email");
CREATE INDEX "invitations_expires_at_idx" ON "invitations"("expires_at");
-- At most one PENDING invitation per (tenant, email). Expired-but-unrevoked
-- rows still count as pending here; the app revokes/rotates expired rows
-- before re-inviting (documented duplicate handling).
CREATE UNIQUE INDEX "invitations_pending_unique"
  ON "invitations"("tenant_id", "email")
  WHERE "accepted_at" IS NULL AND "revoked_at" IS NULL;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_user_id_fkey"
  FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Invitations never grant OWNER (app-enforced too; DB is the second layer).
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_role_not_owner"
  CHECK ("role" <> 'OWNER');

-- ── Row-Level Security: invitations (tenant-owned, fail-closed) ─────────────
-- The accept flow derives tenant context from the server-issued token
-- ("<tenantId>.<secret>", hash-verified), so no public SELECT policy is
-- needed and none is granted.
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invitations" FORCE ROW LEVEL SECURITY;
CREATE POLICY "invitations_select" ON "invitations" FOR SELECT
  USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY "invitations_insert" ON "invitations" FOR INSERT
  WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY "invitations_update" ON "invitations" FOR UPDATE
  USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY "invitations_delete" ON "invitations" FOR DELETE
  USING ("tenant_id" = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- ── Slug availability across ALL stores ─────────────────────────────────────
-- stores SELECT policy hides other tenants' DRAFT stores, so a plain query
-- would report a taken slug as available. This SECURITY DEFINER function
-- (owned by the migrator) answers only the boolean — slugs are public
-- identifiers, so existence is not sensitive (see api-contract.md).
CREATE OR REPLACE FUNCTION public.store_slug_taken(p_slug text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.stores WHERE slug = p_slug)
$$;
REVOKE ALL ON FUNCTION public.store_slug_taken(text) FROM PUBLIC;

-- Runtime role grants (guarded; see init migration for rationale).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'saas_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "auth_tokens", "invitations" TO saas_app';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.store_slug_taken(text) TO saas_app';
  END IF;
END
$$;
