-- ============================================================
-- SUMA ERP — Migración 034: PQRS, Mis Tareas y Calendario de la consola
-- ------------------------------------------------------------
-- Herramientas internas del superadmin (consola SUMA) para operar el SaaS:
--   - pqrs_tickets: sistema de tickets tipo IT/Salesforce (peticiones,
--     quejas, reclamos, sugerencias, incidentes). Flujo: abierto → en_progreso
--     → resuelto/cerrado. Con comentarios (hilo) y evidencia (archivo).
--     Los crea una empresa (admin) o el superadmin; los resuelve el superadmin.
--   - ops_tasks: "mis tareas" del superadmin. Entran manualmente, o
--     automáticas (ej. recordatorio anual de SMLV). También reflejan PQRS
--     y solicitudes de RRHH pendientes (vía vistas en el front).
--   - ops_events: calendario del superadmin (reuniones con clientes, fechas).
--   - ops_notifications: campana de notificaciones de la consola.
-- Idempotente y aditivo. RLS: superadmin total; empresas ven/crean SUS PQRS.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. PQRS (tickets de soporte)
-- ════════════════════════════════════════════════════════════
DO $$ BEGIN
  CREATE TYPE pqrs_type AS ENUM ('peticion', 'queja', 'reclamo', 'sugerencia', 'soporte', 'incidente');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE pqrs_status AS ENUM ('abierto', 'en_progreso', 'en_espera', 'resuelto', 'cerrado');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE pqrs_priority AS ENUM ('baja', 'media', 'alta', 'critica');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.pqrs_tickets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_no    text UNIQUE,                       -- PQR-0001 (autogenerado)
  company_id   uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  type         pqrs_type NOT NULL DEFAULT 'soporte',
  priority     pqrs_priority NOT NULL DEFAULT 'media',
  status       pqrs_status NOT NULL DEFAULT 'abierto',
  subject      text NOT NULL,
  description  text,
  created_by   uuid,                              -- auth.uid() del creador
  created_by_email text,
  assigned_to  uuid,                              -- superadmin que lo atiende
  due_date     date,                              -- fecha compromiso de respuesta
  resolution   text,                              -- comentario de resolución
  resolved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pqrs_status_idx ON public.pqrs_tickets (status, created_at);
CREATE INDEX IF NOT EXISTS pqrs_company_idx ON public.pqrs_tickets (company_id);

-- Número de ticket legible (PQR-0001) por orden de creación.
CREATE OR REPLACE FUNCTION public.set_pqrs_number()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n int;
BEGIN
  IF NEW.ticket_no IS NULL THEN
    SELECT COALESCE(MAX((regexp_replace(ticket_no, '\D', '', 'g'))::int), 0) + 1
      INTO v_n FROM public.pqrs_tickets WHERE ticket_no ~ '^PQR-\d+$';
    NEW.ticket_no := 'PQR-' || lpad(v_n::text, 4, '0');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS pqrs_set_number ON public.pqrs_tickets;
CREATE TRIGGER pqrs_set_number BEFORE INSERT ON public.pqrs_tickets
  FOR EACH ROW EXECUTE FUNCTION public.set_pqrs_number();

DROP TRIGGER IF EXISTS pqrs_updated_at ON public.pqrs_tickets;
CREATE TRIGGER pqrs_updated_at BEFORE UPDATE ON public.pqrs_tickets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Comentarios / hilo del ticket.
CREATE TABLE IF NOT EXISTS public.pqrs_comments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   uuid NOT NULL REFERENCES public.pqrs_tickets(id) ON DELETE CASCADE,
  author_id   uuid,
  author_email text,
  is_staff    boolean NOT NULL DEFAULT false,     -- true = respuesta del superadmin
  body        text NOT NULL,
  file_url    text,                               -- evidencia
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pqrs_comments_idx ON public.pqrs_comments (ticket_id, created_at);

-- RLS: superadmin total; empresa ve/crea SUS tickets.
ALTER TABLE public.pqrs_tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pqrs_select" ON public.pqrs_tickets;
CREATE POLICY "pqrs_select" ON public.pqrs_tickets FOR SELECT
  USING (public.is_superadmin() OR company_id = public.current_company_id());
DROP POLICY IF EXISTS "pqrs_insert" ON public.pqrs_tickets;
CREATE POLICY "pqrs_insert" ON public.pqrs_tickets FOR INSERT
  WITH CHECK (public.is_superadmin() OR company_id = public.current_company_id());
DROP POLICY IF EXISTS "pqrs_update" ON public.pqrs_tickets;
CREATE POLICY "pqrs_update" ON public.pqrs_tickets FOR UPDATE
  USING (public.is_superadmin() OR company_id = public.current_company_id());

ALTER TABLE public.pqrs_comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pqrs_comments_all" ON public.pqrs_comments;
CREATE POLICY "pqrs_comments_all" ON public.pqrs_comments FOR ALL
  USING (EXISTS (SELECT 1 FROM public.pqrs_tickets t WHERE t.id = ticket_id
                 AND (public.is_superadmin() OR t.company_id = public.current_company_id())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.pqrs_tickets t WHERE t.id = ticket_id
                 AND (public.is_superadmin() OR t.company_id = public.current_company_id())));

-- ════════════════════════════════════════════════════════════
-- 2. MIS TAREAS (del superadmin) — tabla simple
-- ════════════════════════════════════════════════════════════
DO $$ BEGIN
  CREATE TYPE ops_task_status AS ENUM ('pendiente', 'en_progreso', 'hecha');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.ops_tasks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL,
  detail      text,
  status      ops_task_status NOT NULL DEFAULT 'pendiente',
  priority    pqrs_priority NOT NULL DEFAULT 'media',
  due_date    date,
  source      text,                               -- 'manual' | 'auto' | 'pqrs' | 'rrhh'
  source_id   uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_tasks_idx ON public.ops_tasks (status, due_date);

DROP TRIGGER IF EXISTS ops_tasks_updated_at ON public.ops_tasks;
CREATE TRIGGER ops_tasks_updated_at BEFORE UPDATE ON public.ops_tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.ops_tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ops_tasks_all" ON public.ops_tasks;
CREATE POLICY "ops_tasks_all" ON public.ops_tasks FOR ALL
  USING (public.is_superadmin()) WITH CHECK (public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 3. CALENDARIO de la consola (reuniones con clientes, fechas)
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.ops_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL,
  description text,
  company_id  uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz,
  location    text,
  meeting_url text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_events_idx ON public.ops_events (starts_at);

ALTER TABLE public.ops_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ops_events_all" ON public.ops_events;
CREATE POLICY "ops_events_all" ON public.ops_events FOR ALL
  USING (public.is_superadmin()) WITH CHECK (public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 4. NOTIFICACIONES de la consola (campana)
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.ops_notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL DEFAULT 'info',       -- 'pqrs' | 'pago' | 'tarea' | 'info'
  title       text NOT NULL,
  body        text,
  link        text,                               -- ruta interna (ej. /ops/pqrs)
  read        boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_notif_idx ON public.ops_notifications (read, created_at);

ALTER TABLE public.ops_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ops_notif_all" ON public.ops_notifications;
CREATE POLICY "ops_notif_all" ON public.ops_notifications FOR ALL
  USING (public.is_superadmin()) WITH CHECK (public.is_superadmin());

-- Al crear un PQRS, generar una notificación para la campana.
CREATE OR REPLACE FUNCTION public.notify_new_pqrs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.ops_notifications (kind, title, body, link)
  VALUES ('pqrs', 'Nuevo PQRS: ' || NEW.ticket_no,
          COALESCE(NEW.subject, ''), '/ops/pqrs');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS pqrs_notify ON public.pqrs_tickets;
CREATE TRIGGER pqrs_notify AFTER INSERT ON public.pqrs_tickets
  FOR EACH ROW EXECUTE FUNCTION public.notify_new_pqrs();

-- ════════════════════════════════════════════════════════════
-- 5. STORAGE para evidencias de PQRS (bucket privado)
-- ════════════════════════════════════════════════════════════
INSERT INTO storage.buckets (id, name, public)
VALUES ('pqrs', 'pqrs', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "pqrs_files_rw" ON storage.objects;
CREATE POLICY "pqrs_files_rw" ON storage.objects FOR ALL
  USING (bucket_id = 'pqrs' AND (public.is_superadmin() OR auth.uid() IS NOT NULL))
  WITH CHECK (bucket_id = 'pqrs' AND (public.is_superadmin() OR auth.uid() IS NOT NULL));
