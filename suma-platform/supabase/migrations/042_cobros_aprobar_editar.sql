-- ============================================================
-- SUMA ERP — Migración 042: Aprobar cobros + editar líneas + envío 8am (cron)
-- ------------------------------------------------------------
-- Flujo de emisión definitivo:
--   borrador (emitted=false, approved=false)  -> solo lo ve ops, editable
--   aprobado (emitted=false, approved=true)   -> tu visto bueno; espera el cron
--   emitido  (emitted=true)                   -> visible para el cliente
--
-- El cron (/api/run-billing-cycle) corre cada día a las 8am y:
--   · emite los cobros APROBADOS cuya fecha de envío (send_date) ya llegó.
--   · como respaldo, emite tambien los NO aprobados cuya fecha de emision del
--     ciclo ya paso (asi ningun cobro se queda sin enviar).
-- Mientras no llegue la hora del cron, puedes devolver a borrador (retractar).
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. Estado "aprobado" + fecha de envío programada
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.billings
  ADD COLUMN IF NOT EXISTS approved    boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS send_date   date;   -- día en que el cron debe emitir (8am)

-- Al preparar un cobro, su send_date = fecha de emisión del ciclo (invoice_date).
-- Rellenamos los borradores actuales que no la tengan.
UPDATE public.billings b
   SET send_date = (public.billing_cycle_for(b.company_id, b.period)->>'invoice_date')::date
 WHERE b.emitted = false AND b.send_date IS NULL;

-- ════════════════════════════════════════════════════════════
-- 2. generate_billings: fija send_date al preparar (nace en borrador).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.generate_billings(p_period text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company record; v_mod record; v_billing_id uuid; v_total numeric;
  v_created int := 0; v_skipped int := 0; v_send date;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Solo el superadmin puede generar cobros.'; END IF;
  IF p_period !~ '^\d{4}-\d{2}$' THEN RAISE EXCEPTION 'Periodo invalido; use YYYY-MM.'; END IF;

  FOR v_company IN SELECT id FROM public.companies LOOP
    IF EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.company_id = v_company.id AND s.is_courtesy = true) THEN
      v_skipped := v_skipped + 1; CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM public.billings WHERE company_id = v_company.id AND period = p_period) THEN
      v_skipped := v_skipped + 1; CONTINUE;
    END IF;

    v_send := (public.billing_cycle_for(v_company.id, p_period)->>'invoice_date')::date;
    v_total := 0;
    INSERT INTO public.billings (company_id, period, total, status, due_date, emitted, approved, send_date)
      VALUES (v_company.id, p_period, 0, 'por_cobrar', (p_period || '-10')::date, false, false, v_send)
      RETURNING id INTO v_billing_id;

    FOR v_mod IN
      SELECT cm.module_id, COALESCE(mp.name, cm.name, cm.module_id) AS name,
             COALESCE(mp.price_monthly, 0) AS price
        FROM public.company_modules cm
        LEFT JOIN public.module_prices mp ON mp.module_id = cm.module_id
       WHERE cm.company_id = v_company.id AND cm.status IN ('activo','en_prueba')
    LOOP
      INSERT INTO public.billing_items (billing_id, kind, module_id, description, qty, unit_price, amount)
        VALUES (v_billing_id, 'modulo', v_mod.module_id, v_mod.name, 1, v_mod.price, v_mod.price);
      v_total := v_total + v_mod.price;
    END LOOP;

    UPDATE public.billings SET total = v_total WHERE id = v_billing_id;
    v_created := v_created + 1;
  END LOOP;

  RETURN jsonb_build_object('periodo', p_period, 'creados', v_created, 'omitidos', v_skipped);
END $$;
GRANT EXECUTE ON FUNCTION public.generate_billings(text) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 3. billing_preview: incluir approved y send_date.
--    Cambia el tipo de retorno, por eso DROP antes de recrear (Postgres no
--    permite CREATE OR REPLACE con columnas de salida distintas).
-- ════════════════════════════════════════════════════════════
DROP FUNCTION IF EXISTS public.billing_preview(text);
CREATE FUNCTION public.billing_preview(p_period text)
RETURNS TABLE (
  billing_id uuid, company_id uuid, company_name text, total numeric,
  emitted boolean, approved boolean, send_date date, due_date date, items jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, b.company_id, c.name, b.total, b.emitted, b.approved, b.send_date, b.due_date,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
                    'id', bi.id, 'desc', bi.description, 'kind', bi.kind, 'amount', bi.amount
                  ) ORDER BY bi.kind)
             FROM public.billing_items bi WHERE bi.billing_id = b.id
         ), '[]'::jsonb)
    FROM public.billings b
    JOIN public.companies c ON c.id = b.company_id
   WHERE b.period = p_period
   ORDER BY c.name;
$$;
GRANT EXECUTE ON FUNCTION public.billing_preview(text) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 4. Aprobar / desaprobar (retractar) un cobro. No lo emite: solo marca el
--    visto bueno. El envío real lo hace el cron a las 8am.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.approve_billing(p_billing uuid, p_value boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Solo el superadmin.'; END IF;
  UPDATE public.billings
     SET approved = p_value, approved_at = CASE WHEN p_value THEN now() ELSE NULL END
   WHERE id = p_billing AND emitted = false;  -- no se puede tocar lo ya emitido
END $$;
GRANT EXECUTE ON FUNCTION public.approve_billing(uuid, boolean) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 5. Editar líneas de un cobro (agregar / quitar / cambiar). Recalcula total.
--    Solo sobre cobros NO emitidos.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.recalc_billing_total(p_billing uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.billings b
     SET total = COALESCE((SELECT sum(amount) FROM public.billing_items WHERE billing_id = p_billing), 0)
   WHERE b.id = p_billing;
END $$;
GRANT EXECUTE ON FUNCTION public.recalc_billing_total(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.upsert_billing_item(
  p_billing uuid, p_item uuid, p_desc text, p_qty numeric, p_unit_price numeric
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_emitted boolean;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Solo el superadmin.'; END IF;
  SELECT emitted INTO v_emitted FROM public.billings WHERE id = p_billing;
  IF v_emitted THEN RAISE EXCEPTION 'No se puede editar un cobro ya emitido.'; END IF;

  IF p_item IS NULL THEN
    INSERT INTO public.billing_items (billing_id, kind, description, qty, unit_price, amount)
      VALUES (p_billing, 'extra', p_desc, p_qty, p_unit_price, p_qty * p_unit_price)
      RETURNING id INTO v_id;
  ELSE
    UPDATE public.billing_items
       SET description = p_desc, qty = p_qty, unit_price = p_unit_price, amount = p_qty * p_unit_price
     WHERE id = p_item AND billing_id = p_billing
     RETURNING id INTO v_id;
  END IF;

  PERFORM public.recalc_billing_total(p_billing);
  RETURN v_id;
END $$;
GRANT EXECUTE ON FUNCTION public.upsert_billing_item(uuid, uuid, text, numeric, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_billing_item(p_item uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_billing uuid; v_emitted boolean;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Solo el superadmin.'; END IF;
  SELECT bi.billing_id INTO v_billing FROM public.billing_items bi WHERE bi.id = p_item;
  SELECT emitted INTO v_emitted FROM public.billings WHERE id = v_billing;
  IF v_emitted THEN RAISE EXCEPTION 'No se puede editar un cobro ya emitido.'; END IF;
  DELETE FROM public.billing_items WHERE id = p_item;
  PERFORM public.recalc_billing_total(v_billing);
END $$;
GRANT EXECUTE ON FUNCTION public.delete_billing_item(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 6. El cron de las 8am: emitir aprobados cuya send_date llegó + respaldo de
--    no aprobados vencidos. Reemplaza a auto_emit_due_billings.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.auto_emit_due_billings()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n int := 0; v_tmp int := 0;
BEGIN
  -- a) Aprobados cuya fecha de envío ya llegó (hoy o antes).
  UPDATE public.billings
     SET emitted = true, emitted_at = now()
   WHERE emitted = false AND approved = true
     AND send_date IS NOT NULL AND send_date <= CURRENT_DATE;
  GET DIAGNOSTICS v_tmp = ROW_COUNT;
  v_n := v_n + v_tmp;

  -- b) Respaldo: no aprobados cuya fecha de emisión del ciclo ya pasó.
  WITH vencidos AS (
    SELECT b.id
      FROM public.billings b
     WHERE b.emitted = false AND b.approved = false
       AND CURRENT_DATE > (public.billing_cycle_for(b.company_id, b.period)->>'invoice_date')::date
  )
  UPDATE public.billings SET emitted = true, emitted_at = now()
   WHERE id IN (SELECT id FROM vencidos);
  GET DIAGNOSTICS v_tmp = ROW_COUNT;
  v_n := v_n + v_tmp;

  RETURN v_n;
END $$;
GRANT EXECUTE ON FUNCTION public.auto_emit_due_billings() TO authenticated;
