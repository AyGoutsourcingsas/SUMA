-- ============================================================
-- SUMA ERP — Migración 040: Código de tareas + ajustes de tareas automáticas
-- ------------------------------------------------------------
-- 1) ops_tasks.task_no (TAR-0001) autogenerado + buscable.
-- 2) ensure_auto_tasks: quitar la tarea GENÉRICA de "Generar cobros del mes"
--    (ya la cubre ensure_billing_tasks, que es POR EMPRESA) y quitar la de
--    SMLV de la consola (pasa a ser responsabilidad de cada empresa).
-- 3) ensure_company_year_tasks: crea en el portal de CADA empresa (tabla
--    public.tasks) el recordatorio "Actualizar SMLV y parámetros de ley <año>",
--    una vez al año, para que la empresa lo parametrice en Nómina.
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. Código de tarea TAR-0001 en ops_tasks
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.ops_tasks ADD COLUMN IF NOT EXISTS task_no text;

CREATE SEQUENCE IF NOT EXISTS public.ops_task_seq START 1;

CREATE OR REPLACE FUNCTION public.set_ops_task_number()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.task_no IS NULL OR NEW.task_no = '' THEN
    NEW.task_no := 'TAR-' || lpad(nextval('public.ops_task_seq')::text, 4, '0');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ops_tasks_set_number ON public.ops_tasks;
CREATE TRIGGER ops_tasks_set_number BEFORE INSERT ON public.ops_tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_ops_task_number();

-- Numerar las tareas existentes que no tengan código (por fecha de creación).
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM public.ops_tasks WHERE task_no IS NULL OR task_no = '' ORDER BY created_at LOOP
    UPDATE public.ops_tasks
       SET task_no = 'TAR-' || lpad(nextval('public.ops_task_seq')::text, 4, '0')
     WHERE id = r.id;
  END LOOP;
END $$;

-- ════════════════════════════════════════════════════════════
-- 2. ensure_auto_tasks: solo deja la tarea de parámetros a nivel plataforma
--    SI acaso (la quitamos de ops). Reemplazamos para NO crear la genérica
--    de cobros (la cubre ensure_billing_tasks por empresa) ni la de SMLV.
--    Además limpiamos las genéricas viejas que pudieran haber quedado.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.ensure_auto_tasks()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN RETURN; END IF;
  -- A partir de la 040 no se crean tareas automáticas genéricas en la consola:
  --  · Los cobros se recuerdan POR EMPRESA (ensure_billing_tasks, migración 037).
  --  · El SMLV lo parametriza cada empresa en su portal (ensure_company_year_tasks).
  -- Esta función se mantiene por compatibilidad (se sigue llamando desde Mis tareas).
  RETURN;
END $$;

GRANT EXECUTE ON FUNCTION public.ensure_auto_tasks() TO authenticated;

-- Limpiar las tareas automáticas GENÉRICAS que la 036 pudo haber creado y que
-- ahora resultan confusas (la genérica de cobros y la de SMLV en ops). Solo
-- borra las 'auto' sin empresa asociada y aún pendientes (no toca historial).
DELETE FROM public.ops_tasks
 WHERE source = 'auto'
   AND company_id IS NULL
   AND status = 'pendiente'
   AND (title LIKE 'Generar cobros del mes%' OR title LIKE 'Actualizar SMLV%');

-- Las tareas de cobro POR EMPRESA ahora llevan a Tarifas (ahí está el botón
-- "Generar cobros del mes"). Actualizamos las existentes.
UPDATE public.ops_tasks
   SET action_url = '/ops/tarifas'
 WHERE source = 'auto' AND title LIKE 'Generar cobro de %';

-- ════════════════════════════════════════════════════════════
-- 3. Recordatorio anual de SMLV en el portal de CADA empresa (public.tasks)
--    Se crea una vez por año y por empresa, con enlace implícito a Nómina.
--    Lo ve la empresa en su módulo de Tareas. Idempotente.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.ensure_company_year_tasks()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company record;
  v_year int := EXTRACT(YEAR FROM CURRENT_DATE)::int;
  v_title text := 'Actualizar SMLV y parámetros de ley ' || EXTRACT(YEAR FROM CURRENT_DATE)::int;
  v_has_params boolean;
BEGIN
  FOR v_company IN
    SELECT c.id FROM public.companies c
      JOIN public.company_modules cm ON cm.company_id = c.id
     WHERE cm.module_id IN ('nomina','rrhh') AND cm.status IN ('activo','en_prueba')
     GROUP BY c.id
  LOOP
    -- ¿La empresa ya tiene parámetros propios del año? Si sí, no molestar.
    SELECT EXISTS (
      SELECT 1 FROM public.payroll_params
       WHERE company_id = v_company.id AND year = v_year
    ) INTO v_has_params;

    IF NOT v_has_params AND NOT EXISTS (
      SELECT 1 FROM public.tasks
       WHERE company_id = v_company.id AND title = v_title
    ) THEN
      INSERT INTO public.tasks (company_id, title, description, priority, status, tag, due_date)
      VALUES (v_company.id, v_title,
              'Actualiza el salario mínimo, auxilio de transporte y UVT del año en Nómina → Parámetros. '
              || 'El motor de nómina usará esos valores para liquidar.',
              'alta', 'abierta', 'Nómina', make_date(v_year, 1, 31));
    END IF;
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.ensure_company_year_tasks() TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 4. Redefinir ensure_billing_tasks: las tareas de cobro por empresa ahora
--    enlazan a /ops/tarifas (donde está el botón "Generar cobros del mes").
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.ensure_billing_tasks()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company record;
  v_period text := to_char(CURRENT_DATE, 'YYYY-MM');
  v_cycle jsonb;
  v_cutoff date;
  v_lead_task date;
  v_title text;
BEGIN
  IF NOT public.is_superadmin() THEN RETURN; END IF;

  FOR v_company IN
    SELECT c.id, c.name
      FROM public.companies c
      JOIN public.subscriptions s ON s.company_id = c.id
     WHERE COALESCE(s.is_courtesy, false) = false
       AND s.status IN ('activa','en_mora','pausada')
  LOOP
    v_cycle := public.billing_cycle_for(v_company.id, v_period);
    v_cutoff := (v_cycle->>'cutoff_date')::date;
    v_lead_task := v_cutoff - 3;

    IF CURRENT_DATE >= v_lead_task THEN
      v_title := 'Generar cobro de ' || v_company.name || ' (' || v_period || ')';
      IF NOT EXISTS (
        SELECT 1 FROM public.ops_tasks
         WHERE source = 'auto' AND company_id = v_company.id AND title = v_title
      ) THEN
        INSERT INTO public.ops_tasks (title, detail, status, priority, source, company_id, action_url, due_date)
        VALUES (v_title,
                'El corte de esta empresa es el ' || to_char(v_cutoff, 'DD/MM') ||
                '. Genera su cuenta de cobro en Tarifas → Generar cobros del mes.',
                'pendiente', 'alta', 'auto', v_company.id,
                '/ops/tarifas', v_cutoff);
      END IF;
    END IF;
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.ensure_billing_tasks() TO authenticated;
