-- ============================================================
-- SUMA ERP — Migración 028: Empleados con login, código auto, tareas
--                          por empleado y calendario/reuniones
-- ------------------------------------------------------------
-- Visión del usuario:
--  - El empleado se crea en RRHH. Desde su ficha se le puede generar un
--    ACCESO (login) para que entre, vea SUS tareas, las marque y fiche su
--    turno en Productividad. Un empleado = una persona; su login (si tiene)
--    queda ligado a la ficha (employees.auth_id -> company_users.auth_id).
--  - Las TAREAS se asignan a EMPLEADOS (no solo a cuentas sueltas).
--  - CALENDARIO: entregas de tareas y reuniones (admin<->empleados), con
--    fecha, invitados de la organización y link de sala (Teams/Meet/presencial).
--  - Código de empleado AUTOMÁTICO por empresa: EMP-001, EMP-002, ...
--
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. VINCULAR EMPLEADO ↔ LOGIN
--    employees.auth_id apunta a la cuenta de login del empleado (si tiene).
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS auth_id uuid;  -- login del empleado (company_users.auth_id)

CREATE INDEX IF NOT EXISTS employees_auth_idx ON public.employees (auth_id);

-- ════════════════════════════════════════════════════════════
-- 2. CÓDIGO DE EMPLEADO AUTOMÁTICO (EMP-001 por empresa)
--    Secuencia por empresa calculada al vuelo (sin tabla de contadores):
--    toma el máximo número existente con patrón EMP-### y suma 1.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.next_employee_code(p_company uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT 'EMP-' || lpad((
    COALESCE(
      MAX( (regexp_replace(code, '\D', '', 'g'))::int ),
      0
    ) + 1
  )::text, 3, '0')
  FROM public.employees
  WHERE company_id = p_company
    AND code ~ '^EMP-\d+$';
$$;

GRANT EXECUTE ON FUNCTION public.next_employee_code(uuid) TO authenticated;

-- Al INSERTAR un empleado sin código, se autogenera EMP-###.
CREATE OR REPLACE FUNCTION public.set_employee_code()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.code IS NULL OR trim(NEW.code) = '' THEN
    NEW.code := public.next_employee_code(NEW.company_id);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS employees_set_code ON public.employees;
CREATE TRIGGER employees_set_code BEFORE INSERT ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.set_employee_code();

-- ════════════════════════════════════════════════════════════
-- 3. TAREAS ASIGNADAS A EMPLEADOS
--    Nueva columna employee_id (además de assignee_id, que queda por compat).
--    Un empleado con login verá sus tareas; el admin las asigna por empleado.
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS tasks_employee_idx ON public.tasks (employee_id);

-- ════════════════════════════════════════════════════════════
-- 4. CALENDARIO: entregas y reuniones
-- ════════════════════════════════════════════════════════════
DO $$ BEGIN
  CREATE TYPE calendar_event_type AS ENUM ('reunion', 'entrega', 'recordatorio', 'otro');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.calendar_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  type         calendar_event_type NOT NULL DEFAULT 'reunion',
  title        text NOT NULL,
  description  text,
  starts_at    timestamptz NOT NULL,
  ends_at      timestamptz,
  all_day      boolean NOT NULL DEFAULT false,
  location     text,                 -- 'Sala 2', 'Oficina', dirección presencial
  meeting_url  text,                 -- link Teams / Google Meet / Zoom
  task_id      uuid REFERENCES public.tasks(id) ON DELETE SET NULL,  -- si es una entrega de tarea
  created_by   uuid,                 -- auth.uid() de quien lo creó
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS calendar_company_idx ON public.calendar_events (company_id, starts_at);

DROP TRIGGER IF EXISTS calendar_updated_at ON public.calendar_events;
CREATE TRIGGER calendar_updated_at BEFORE UPDATE ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS calendar_enforce_company ON public.calendar_events;
CREATE TRIGGER calendar_enforce_company BEFORE INSERT ON public.calendar_events
  FOR EACH ROW EXECUTE FUNCTION public.enforce_company_id();

-- Invitados a un evento (empleados de la organización).
CREATE TABLE IF NOT EXISTS public.calendar_event_guests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid NOT NULL REFERENCES public.calendar_events(id) ON DELETE CASCADE,
  employee_id  uuid REFERENCES public.employees(id) ON DELETE CASCADE,
  response     text NOT NULL DEFAULT 'pendiente',  -- 'pendiente'|'acepta'|'rechaza'
  UNIQUE (event_id, employee_id)
);
CREATE INDEX IF NOT EXISTS calendar_guests_event_idx ON public.calendar_event_guests (event_id);

-- ── RLS: su empresa, o superadmin. Cualquier usuario de la empresa puede
--    crear reuniones (admin o empleado), por eso INSERT/UPDATE con has_company
--    en vez de can_edit (un empleado 'viewer' también agenda su reunión). ──
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "calendar_select" ON public.calendar_events;
CREATE POLICY "calendar_select" ON public.calendar_events FOR SELECT
  USING (company_id = public.current_company_id() OR public.is_superadmin());

DROP POLICY IF EXISTS "calendar_insert" ON public.calendar_events;
CREATE POLICY "calendar_insert" ON public.calendar_events FOR INSERT
  WITH CHECK (company_id = public.current_company_id() OR public.is_superadmin());

DROP POLICY IF EXISTS "calendar_update" ON public.calendar_events;
CREATE POLICY "calendar_update" ON public.calendar_events FOR UPDATE
  USING (company_id = public.current_company_id() OR public.is_superadmin());

DROP POLICY IF EXISTS "calendar_delete" ON public.calendar_events;
CREATE POLICY "calendar_delete" ON public.calendar_events FOR DELETE
  USING ((company_id = public.current_company_id() AND public.can_edit()) OR public.is_superadmin());

-- Invitados: visibles/gestionables por la misma empresa (via el evento).
ALTER TABLE public.calendar_event_guests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "calendar_guests_all" ON public.calendar_event_guests;
CREATE POLICY "calendar_guests_all" ON public.calendar_event_guests FOR ALL
  USING (EXISTS (
    SELECT 1 FROM public.calendar_events e
    WHERE e.id = event_id
      AND (e.company_id = public.current_company_id() OR public.is_superadmin())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.calendar_events e
    WHERE e.id = event_id
      AND (e.company_id = public.current_company_id() OR public.is_superadmin())
  ));
