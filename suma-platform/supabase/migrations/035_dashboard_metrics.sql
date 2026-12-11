-- ============================================================
-- SUMA ERP — Migración 035: Métricas del dashboard de la consola
-- ------------------------------------------------------------
-- RPCs agregadas (solo superadmin) para el tablero tipo "Power BI" del SaaS:
--   - ops_dashboard_summary: KPIs generales (empresas activas, suspendidas,
--     canceladas; ingresos del mes y del año; cobros por cobrar/vencidos;
--     PQRS abiertos).
--   - ops_revenue_by_month: ingresos pagados por mes (para la gráfica).
--   - ops_modules_sold: cuántas empresas tienen cada módulo activo (ranking).
--   - ops_companies_status: lista de empresas con su estado de suscripción y
--     próximo pago estimado (para "al día / próximas / suspendidas").
-- Idempotente.
-- ============================================================

-- KPIs generales.
CREATE OR REPLACE FUNCTION public.ops_dashboard_summary()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_total int; v_activas int; v_suspendidas int; v_canceladas int;
  v_ingreso_mes numeric; v_ingreso_anio numeric;
  v_por_cobrar numeric; v_vencido numeric; v_pqrs_abiertos int;
  v_mes text; v_anio text;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Solo superadmin.'; END IF;
  v_mes := to_char(CURRENT_DATE, 'YYYY-MM');
  v_anio := to_char(CURRENT_DATE, 'YYYY');

  SELECT count(*) INTO v_total FROM public.companies;
  SELECT count(*) INTO v_activas FROM public.subscriptions WHERE status = 'activa';
  SELECT count(*) INTO v_suspendidas FROM public.subscriptions WHERE status IN ('pausada');
  SELECT count(*) INTO v_canceladas FROM public.subscriptions WHERE status = 'cancelada';

  SELECT COALESCE(SUM(total),0) INTO v_ingreso_mes FROM public.billings
    WHERE status = 'pagado' AND period = v_mes;
  SELECT COALESCE(SUM(total),0) INTO v_ingreso_anio FROM public.billings
    WHERE status = 'pagado' AND period LIKE v_anio || '-%';
  SELECT COALESCE(SUM(total),0) INTO v_por_cobrar FROM public.billings WHERE status = 'por_cobrar';
  SELECT COALESCE(SUM(total),0) INTO v_vencido FROM public.billings WHERE status = 'vencido';

  v_pqrs_abiertos := 0;
  IF to_regclass('public.pqrs_tickets') IS NOT NULL THEN
    SELECT count(*) INTO v_pqrs_abiertos FROM public.pqrs_tickets WHERE status IN ('abierto','en_progreso','en_espera');
  END IF;

  RETURN jsonb_build_object(
    'empresas_total', v_total,
    'empresas_activas', v_activas,
    'empresas_suspendidas', v_suspendidas,
    'empresas_canceladas', v_canceladas,
    'ingreso_mes', v_ingreso_mes,
    'ingreso_anio', v_ingreso_anio,
    'por_cobrar', v_por_cobrar,
    'vencido', v_vencido,
    'pqrs_abiertos', v_pqrs_abiertos,
    'mes', v_mes, 'anio', v_anio
  );
END $$;
GRANT EXECUTE ON FUNCTION public.ops_dashboard_summary() TO authenticated;

-- Ingresos pagados por mes (últimos 12 meses).
CREATE OR REPLACE FUNCTION public.ops_revenue_by_month()
RETURNS TABLE (period text, total numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT period, SUM(total)::numeric
  FROM public.billings
  WHERE status = 'pagado'
  GROUP BY period
  ORDER BY period DESC
  LIMIT 12;
$$;
GRANT EXECUTE ON FUNCTION public.ops_revenue_by_month() TO authenticated;

-- Módulos más vendidos (cuántas empresas los tienen activos).
CREATE OR REPLACE FUNCTION public.ops_modules_sold()
RETURNS TABLE (module_id text, name text, empresas int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT cm.module_id, COALESCE(mp.name, cm.name, cm.module_id) AS name, count(*)::int
  FROM public.company_modules cm
  LEFT JOIN public.module_prices mp ON mp.module_id = cm.module_id
  WHERE cm.status IN ('activo','en_prueba')
  GROUP BY cm.module_id, COALESCE(mp.name, cm.name, cm.module_id)
  ORDER BY count(*) DESC;
$$;
GRANT EXECUTE ON FUNCTION public.ops_modules_sold() TO authenticated;

-- Empresas con su estado de suscripción y próximo monto estimado.
CREATE OR REPLACE FUNCTION public.ops_companies_status()
RETURNS TABLE (
  company_id uuid, name text, nit text, sub_status text,
  next_amount numeric, last_paid_period text, pending numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    c.id, c.name, c.nit,
    COALESCE(s.status::text, 'sin_suscripcion'),
    COALESCE((SELECT SUM(COALESCE(mp.price_monthly,0))
              FROM public.company_modules cm
              LEFT JOIN public.module_prices mp ON mp.module_id = cm.module_id
              WHERE cm.company_id = c.id AND cm.status IN ('activo','en_prueba')), 0),
    (SELECT b.period FROM public.billings b WHERE b.company_id = c.id AND b.status='pagado' ORDER BY b.period DESC LIMIT 1),
    COALESCE((SELECT SUM(b.total) FROM public.billings b WHERE b.company_id = c.id AND b.status IN ('por_cobrar','vencido')), 0)
  FROM public.companies c
  LEFT JOIN public.subscriptions s ON s.company_id = c.id
  ORDER BY c.name;
$$;
GRANT EXECUTE ON FUNCTION public.ops_companies_status() TO authenticated;
