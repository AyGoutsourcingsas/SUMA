-- ============================================================
-- SUMA ERP — Migración 014: Nuevos valores de rol (enum)
-- ------------------------------------------------------------
-- Añade 'editor' y 'viewer' al enum role_code.
-- Va en su PROPIA migración porque PostgreSQL no permite usar un
-- valor de enum recién agregado dentro de la MISMA transacción.
-- La 015 (policies/funciones) ya puede referenciarlos con seguridad.
-- Idempotente.
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'role_code' AND e.enumlabel = 'editor'
  ) THEN
    ALTER TYPE role_code ADD VALUE 'editor';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'role_code' AND e.enumlabel = 'viewer'
  ) THEN
    ALTER TYPE role_code ADD VALUE 'viewer';
  END IF;
END $$;
