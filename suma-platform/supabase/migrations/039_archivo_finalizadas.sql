-- ============================================================
-- SUMA ERP — Migración 039: Archivo de "Finalizadas" tras 5 días
-- ------------------------------------------------------------
-- PQRS, tareas (ops_tasks), solicitudes de alta (applications) y solicitudes
-- RRHH (hr_requests): cuando se cierran, se sella `closed_at`. En el frontend,
-- un ítem se considera "archivado" (filtro Finalizadas) cuando ya pasaron
-- >= 5 días desde `closed_at`. No requiere cron: es un cálculo por fecha.
--
-- Esta migración agrega `closed_at` donde falta y triggers que lo sellan al
-- cerrar cada entidad. Idempotente y aditivo.
-- ============================================================

-- Días que un ítem cerrado permanece en la bandeja activa antes de archivarse.
-- (Se expone como función para que el frontend no "hardcodee" el número.)
CREATE OR REPLACE FUNCTION public.archive_after_days()
RETURNS int LANGUAGE sql IMMUTABLE AS $$ SELECT 5 $$;

-- ════════════════════════════════════════════════════════════
-- 1. ops_tasks: closed_at al pasar a 'hecha'
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.ops_tasks ADD COLUMN IF NOT EXISTS closed_at timestamptz;

CREATE OR REPLACE FUNCTION public.ops_tasks_seal_closed()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'hecha' AND (OLD.status IS DISTINCT FROM 'hecha') THEN
    NEW.closed_at := now();
  ELSIF NEW.status <> 'hecha' THEN
    NEW.closed_at := NULL;   -- reabrir limpia la marca
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ops_tasks_seal_closed_trg ON public.ops_tasks;
CREATE TRIGGER ops_tasks_seal_closed_trg BEFORE UPDATE ON public.ops_tasks
  FOR EACH ROW EXECUTE FUNCTION public.ops_tasks_seal_closed();

-- Sellar las que ya estaban hechas (una sola vez).
UPDATE public.ops_tasks SET closed_at = COALESCE(closed_at, updated_at)
 WHERE status = 'hecha' AND closed_at IS NULL;

-- ════════════════════════════════════════════════════════════
-- 2. pqrs_tickets: usar resolved_at como cierre; sellarlo también en 'cerrado'
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.pqrs_seal_closed()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('resuelto','cerrado') AND NEW.resolved_at IS NULL THEN
    NEW.resolved_at := now();
  ELSIF NEW.status NOT IN ('resuelto','cerrado') THEN
    NEW.resolved_at := NULL;  -- reabrir
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS pqrs_seal_closed_trg ON public.pqrs_tickets;
CREATE TRIGGER pqrs_seal_closed_trg BEFORE UPDATE ON public.pqrs_tickets
  FOR EACH ROW EXECUTE FUNCTION public.pqrs_seal_closed();

UPDATE public.pqrs_tickets SET resolved_at = COALESCE(resolved_at, updated_at)
 WHERE status IN ('resuelto','cerrado') AND resolved_at IS NULL;

-- ════════════════════════════════════════════════════════════
-- 3. hr_requests: closed_at al finalizar / tramitar / rechazar
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.hr_requests ADD COLUMN IF NOT EXISTS closed_at timestamptz;

CREATE OR REPLACE FUNCTION public.hr_requests_seal_closed()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('finalizada','tramitada','rechazada') AND (OLD.status IS DISTINCT FROM NEW.status) THEN
    NEW.closed_at := now();
  ELSIF NEW.status NOT IN ('finalizada','tramitada','rechazada') THEN
    NEW.closed_at := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS hr_requests_seal_closed_trg ON public.hr_requests;
CREATE TRIGGER hr_requests_seal_closed_trg BEFORE UPDATE ON public.hr_requests
  FOR EACH ROW EXECUTE FUNCTION public.hr_requests_seal_closed();

UPDATE public.hr_requests SET closed_at = COALESCE(closed_at, updated_at)
 WHERE status IN ('finalizada','tramitada','rechazada') AND closed_at IS NULL;

-- ════════════════════════════════════════════════════════════
-- 4. applications (solicitudes de alta): closed_at al cerrarse
--    Estados "cerrados": activa, cuenta_creada, rechazada.
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.applications ADD COLUMN IF NOT EXISTS closed_at timestamptz;

CREATE OR REPLACE FUNCTION public.applications_seal_closed()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('activa','cuenta_creada','rechazada') AND (OLD.status IS DISTINCT FROM NEW.status) THEN
    NEW.closed_at := now();
  ELSIF NEW.status NOT IN ('activa','cuenta_creada','rechazada') THEN
    NEW.closed_at := NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS applications_seal_closed_trg ON public.applications;
CREATE TRIGGER applications_seal_closed_trg BEFORE UPDATE ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.applications_seal_closed();

UPDATE public.applications SET closed_at = COALESCE(closed_at, submitted_at)
 WHERE status IN ('activa','cuenta_creada','rechazada') AND closed_at IS NULL;
