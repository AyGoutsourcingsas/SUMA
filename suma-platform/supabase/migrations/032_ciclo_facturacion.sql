-- ============================================================
-- SUMA ERP — Migración 032: Ciclo de facturación (según lógica del usuario)
-- ------------------------------------------------------------
-- Regla (ejemplo: contrata el 12 de diciembre, día de corte = 11):
--   - Periodo de servicio: 12 dic → 11 ene (del día siguiente al corte, al corte).
--   - La factura del periodo 12 ene–11 feb se ENVÍA 8 días antes del corte (3 ene).
--   - Fecha límite de pago: 3 días DESPUÉS del corte (14 ene).
--   - Recordatorios: desde que se envía la factura hasta el día de pago.
--   - Suspensión: 'dias_gracia' días después del pago (14 + 5 = 19 ene).
--   - Si se suspendió, la siguiente factura lleva un RECARGO por reconexión.
--   - Los cobros extra (afiliaciones, etc.) se acumulan y entran en el
--     SIGUIENTE corte (hay un ciclo de margen para verificar), o se pueden
--     cobrar de una vez (independiente) — eso ya existe (create_extra_charge).
--
-- Parámetros configurables por empresa (en subscriptions):
--   cutoff_day        = día de corte (default 11)
--   invoice_lead_days = cuántos días ANTES del corte se emite la factura (8)
--   pay_offset_days   = cuántos días DESPUÉS del corte vence el pago (3)
--   dias_gracia       = días tras el pago para suspender (5)  [ya existe]
--   reconnect_fee     = recargo por reconexión (default 0; se define luego)
-- Idempotente y aditivo.
-- ============================================================

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS cutoff_day        int NOT NULL DEFAULT 11,
  ADD COLUMN IF NOT EXISTS invoice_lead_days int NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS pay_offset_days   int NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS reconnect_fee     numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS start_date        date;    -- fecha de contratación

-- Marca en billings: si este cobro ya incluyó el recargo de reconexión.
ALTER TABLE public.billings
  ADD COLUMN IF NOT EXISTS has_reconnect boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS invoice_sent_at timestamptz;   -- cuándo se envió la factura/recibo

-- Al crear la suscripción, si no tiene start_date, usar hoy.
UPDATE public.subscriptions SET start_date = CURRENT_DATE WHERE start_date IS NULL;

-- ════════════════════════════════════════════════════════════
-- 1. Fechas del ciclo para un periodo (YYYY-MM) de una empresa.
--    Devuelve corte, emisión de factura, límite de pago y suspensión.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.billing_cycle_for(p_company uuid, p_period text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cutoff_day int; v_lead int; v_pay_offset int; v_grace int;
  v_year int; v_month int;
  v_cutoff date; v_invoice date; v_pay_due date; v_suspend date;
  v_period_start date; v_period_end date;
BEGIN
  SELECT cutoff_day, invoice_lead_days, pay_offset_days, dias_gracia
    INTO v_cutoff_day, v_lead, v_pay_offset, v_grace
  FROM public.subscriptions WHERE company_id = p_company;

  v_cutoff_day := COALESCE(v_cutoff_day, 11);
  v_lead := COALESCE(v_lead, 8);
  v_pay_offset := COALESCE(v_pay_offset, 3);
  v_grace := COALESCE(v_grace, 5);

  v_year := split_part(p_period, '-', 1)::int;
  v_month := split_part(p_period, '-', 2)::int;

  -- Corte de ESTE periodo: día de corte del mes del periodo.
  v_cutoff := make_date(v_year, v_month, LEAST(v_cutoff_day, 28));
  -- Periodo de servicio: del día siguiente al corte anterior, al corte de este mes.
  v_period_start := (v_cutoff - interval '1 month')::date + 1;
  v_period_end := v_cutoff;
  -- La factura se emite 'lead' días antes del corte.
  v_invoice := v_cutoff - v_lead;
  -- Pago vence 'pay_offset' días después del corte.
  v_pay_due := v_cutoff + v_pay_offset;
  -- Suspensión: 'grace' días después del límite de pago.
  v_suspend := v_pay_due + v_grace;

  RETURN jsonb_build_object(
    'period', p_period,
    'period_start', v_period_start,
    'period_end', v_period_end,
    'cutoff_date', v_cutoff,
    'invoice_date', v_invoice,
    'pay_due', v_pay_due,
    'suspend_date', v_suspend
  );
END $$;

GRANT EXECUTE ON FUNCTION public.billing_cycle_for(uuid, text) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 2. Detalle de una factura/recibo (para el PDF/correo tipo operador).
--    Devuelve datos de la empresa + líneas (módulos y extras) + totales.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.invoice_detail(p_billing uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v jsonb; v_company jsonb; v_items jsonb; v_b record;
BEGIN
  SELECT * INTO v_b FROM public.billings WHERE id = p_billing;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cobro no encontrado.'; END IF;

  -- Autoriza: superadmin o la propia empresa.
  IF NOT (public.is_superadmin() OR v_b.company_id = public.current_company_id()) THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  SELECT jsonb_build_object('id', id, 'name', name, 'nit', nit, 'city', city,
                            'commercial_name', commercial_name)
    INTO v_company FROM public.companies WHERE id = v_b.company_id;

  SELECT jsonb_agg(jsonb_build_object(
           'description', description, 'kind', kind, 'qty', qty,
           'unit_price', unit_price, 'amount', amount) ORDER BY kind, description)
    INTO v_items FROM public.billing_items WHERE billing_id = p_billing;

  v := jsonb_build_object(
    'billing_id', v_b.id,
    'company', v_company,
    'period', v_b.period,
    'period_start', v_b.period_start,
    'period_end', v_b.period_end,
    'cutoff_date', v_b.cutoff_date,
    'pay_to', v_b.pay_to,
    'due_date', v_b.due_date,
    'total', v_b.total,
    'status', v_b.status,
    'paid_at', v_b.paid_at,
    'has_reconnect', v_b.has_reconnect,
    'items', COALESCE(v_items, '[]'::jsonb)
  );
  RETURN v;
END $$;

GRANT EXECUTE ON FUNCTION public.invoice_detail(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 3. Marcar que la factura/recibo fue enviada (evita reenvíos dobles).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.mark_invoice_sent(p_billing uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'No autorizado.'; END IF;
  UPDATE public.billings SET invoice_sent_at = now() WHERE id = p_billing;
END $$;

GRANT EXECUTE ON FUNCTION public.mark_invoice_sent(uuid) TO authenticated;
