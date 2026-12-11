-- ============================================================
-- SUMA ERP — Migración 036: Tareas automáticas del superadmin
-- ------------------------------------------------------------
-- Genera tareas recurrentes que el superadmin no debe olvidar, de forma
-- idempotente (no duplica si ya existen):
--   - "Actualizar SMLV y parámetros de ley <año>": se crea en enero (o cuando
--     se invoque) si no hay parámetros de nómina para el año en curso.
--   - "Generar cobros del mes <YYYY-MM>": recordatorio mensual.
-- Se invoca desde la pantalla "Mis tareas" al cargar, y/o desde el cron.
-- Idempotente.
-- ============================================================

CREATE OR REPLACE FUNCTION public.ensure_auto_tasks()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_year int := EXTRACT(YEAR FROM CURRENT_DATE)::int;
  v_month text := to_char(CURRENT_DATE, 'YYYY-MM');
  v_has_params boolean;
BEGIN
  IF NOT public.is_superadmin() THEN RETURN; END IF;

  -- 1) Parámetros de ley del año: si no hay fila global ni de empresa para el
  --    año en curso, crear la tarea (una sola vez por año).
  SELECT EXISTS (SELECT 1 FROM public.payroll_params WHERE year = v_year) INTO v_has_params;
  IF NOT v_has_params THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.ops_tasks
      WHERE source = 'auto' AND title = 'Actualizar SMLV y parámetros de ley ' || v_year
    ) THEN
      INSERT INTO public.ops_tasks (title, detail, status, priority, source, due_date)
      VALUES ('Actualizar SMLV y parámetros de ley ' || v_year,
              'Configura el salario mínimo, auxilio de transporte, UVT y % del año en Nómina → Parámetros, y en Tarifas si cambian precios.',
              'pendiente', 'alta', 'auto', make_date(v_year, 1, 31));
    END IF;
  END IF;

  -- 2) Recordatorio mensual de generar cobros (si no existe para este mes).
  IF NOT EXISTS (
    SELECT 1 FROM public.ops_tasks
    WHERE source = 'auto' AND title = 'Generar cobros del mes ' || v_month
  ) THEN
    INSERT INTO public.ops_tasks (title, detail, status, priority, source, due_date)
    VALUES ('Generar cobros del mes ' || v_month,
            'Genera las mensualidades del periodo y revisa cobros extra pendientes (afiliaciones, etc.).',
            'pendiente', 'media', 'auto', (v_month || '-03')::date);
  END IF;
END $$;

GRANT EXECUTE ON FUNCTION public.ensure_auto_tasks() TO authenticated;
