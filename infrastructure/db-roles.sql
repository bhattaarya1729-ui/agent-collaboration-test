-- Database roles for tenant isolation (run once as superuser per environment;
-- also mounted as a Docker init script for local dev).
--
--   saas_migrator : owns schema, runs migrations. BYPASSRLS so DDL/data
--                   migrations are not blocked by FORCE RLS. NEVER used by
--                   application traffic.
--   saas_app      : application runtime role. NOBYPASSRLS — Row-Level
--                   Security always binds it. This is what makes RLS a real
--                   second enforcement layer instead of decoration.
--
-- Production: replace passwords with secrets from the secret manager.
-- Local dev passwords below match .env.example only.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'saas_migrator') THEN
    CREATE ROLE saas_migrator LOGIN PASSWORD 'migrator_dev_pw' BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'saas_app') THEN
    CREATE ROLE saas_app LOGIN PASSWORD 'app_dev_pw' NOBYPASSRLS;
  END IF;
END
$$;

-- Database ownership (skip if the database already exists with this owner).
-- CREATE DATABASE saas_dev OWNER saas_migrator;

GRANT CONNECT ON DATABASE saas_dev TO saas_app;
