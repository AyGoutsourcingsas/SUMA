-- ============================================================
-- SUMA ERP — Migración 019: Módulo TAREAS
-- ------------------------------------------------------------
-- Gestión de tareas por empresa (inspirado en el mockup del usuario):
-- titulo, descripcion, responsable, prioridad, estado, etiqueta/proyecto,
-- fecha limite y progreso. Multiempresa con RLS.
-- Idempotente.
-- ============================================================

DO $$ BEGIN
  CREATE TYPE task_priority AS ENUM ('alta', 'media', 'baja');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE task_status AS ENUM ('abierta', 'en_espera', 'completada');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.tasks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  title        text NOT NULL,
  description  text,
  assignee_id  uuid REFERENCES public.company_users(auth_id) ON DELETE SET NULL,  -- responsable
  priority     task_priority NOT NULL DEFAULT 'media',
  status       task_status NOT NULL DEFAULT 'abierta',
  tag          text,                               -- etiqueta/proyecto libre (ej. 'Cocina', 'Mantenimiento')
  due_date     date,
  progress     int NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  created_by   uuid,                                -- auth.uid() de quien la creó
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS tasks_company_idx  ON public.tasks (company_id, status);
CREATE INDEX IF NOT EXISTS tasks_assignee_idx ON public.tasks (assignee_id);
CREATE INDEX IF NOT EXISTS tasks_due_idx      ON public.tasks (company_id, due_date);

DROP TRIGGER IF EXISTS tasks_updated_at ON public.tasks;
CREATE TRIGGER tasks_updated_at BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- company_id derivado en la base (no confiar en el cliente), igual que el resto.
DROP TRIGGER IF EXISTS tasks_enforce_company ON public.tasks;
CREATE TRIGGER tasks_enforce_company BEFORE INSERT ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.enforce_company_id();

-- ── RLS: su empresa, o superadmin. Escribe quien pueda editar. ──
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tasks_select" ON public.tasks;
CREATE POLICY "tasks_select" ON public.tasks FOR SELECT
  USING (company_id = public.current_company_id() OR public.is_superadmin());

DROP POLICY IF EXISTS "tasks_insert" ON public.tasks;
CREATE POLICY "tasks_insert" ON public.tasks FOR INSERT
  WITH CHECK ((company_id = public.current_company_id() AND public.can_edit()) OR public.is_superadmin());

DROP POLICY IF EXISTS "tasks_update" ON public.tasks;
CREATE POLICY "tasks_update" ON public.tasks FOR UPDATE
  USING ((company_id = public.current_company_id() AND public.can_edit()) OR public.is_superadmin());

DROP POLICY IF EXISTS "tasks_delete" ON public.tasks;
CREATE POLICY "tasks_delete" ON public.tasks FOR DELETE
  USING ((company_id = public.current_company_id() AND public.can_edit()) OR public.is_superadmin());
