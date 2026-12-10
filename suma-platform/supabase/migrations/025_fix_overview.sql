-- ============================================================
-- SUMA ERP — Migración 025: arreglar admin_company_overview
-- ------------------------------------------------------------
-- Bug: el patrón `CASE WHEN to_regclass(...) IS NULL ... ELSE SELECT FROM
-- esa_tabla` NO protege si la tabla no existe, porque PostgreSQL debe
-- PLANIFICAR el subquery (y falla con "relation does not exist") aunque
-- la rama del CASE no se ejecute.
--
-- Solución: consultar hr_requests y billings con EXECUTE dinámico, que
-- solo se planifica en tiempo de ejecución y únicamente si la tabla existe.
-- Así el resumen 360 funciona aunque falten migraciones (020/018).
-- Idempotente.
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_company_overview(p_company uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company jsonb;
  v_modules int := 0;
  v_users   int := 0;
  v_hr      int := 0;
  v_billing jsonb := NULL;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede ver el resumen de empresas.';
  END IF;

  SELECT jsonb_build_object('id', id, 'name', name, 'nit', nit, 'city', city)
    INTO v_company FROM public.companies WHERE id = p_company;

  SELECT count(*) INTO v_modules FROM public.company_modules
   WHERE company_id = p_company AND status IN ('activo','en_prueba');

  SELECT count(*) INTO v_users FROM public.company_users WHERE company_id = p_company;

  -- hr_requests: solo si la tabla existe (EXECUTE dinámico, no se planifica si no existe).
  IF to_regclass('public.hr_requests') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.hr_requests WHERE company_id = $1 AND status = ''pendiente'''
      INTO v_hr USING p_company;
  END IF;

  -- billings: igual.
  IF to_regclass('public.billings') IS NOT NULL THEN
    EXECUTE 'SELECT jsonb_build_object(''period'', period, ''total'', total, ''status'', status)
             FROM public.billings WHERE company_id = $1 ORDER BY period DESC LIMIT 1'
      INTO v_billing USING p_company;
  END IF;

  RETURN jsonb_build_object(
    'company', v_company,
    'modules_active', v_modules,
    'users', v_users,
    'hr_requests_pending', v_hr,
    'last_billing', v_billing
  );
END $$;

GRANT EXECUTE ON FUNCTION public.admin_company_overview(uuid) TO authenticated;
