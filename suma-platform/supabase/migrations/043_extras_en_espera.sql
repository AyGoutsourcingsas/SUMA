-- ============================================================
-- SUMA ERP — Migración 043: Cargos extra "en espera" (Opción 2)
-- ------------------------------------------------------------
-- Antes, un cargo extra "a la siguiente factura" CREABA el cobro del mes
-- futuro (borrador fantasma). Ahora: si el cobro de ese periodo aún no existe,
-- el extra se guarda EN ESPERA (tabla pending_charges) y se INYECTA cuando se
-- genere el cobro de ese periodo. Si el cobro ya existe, se suma directo.
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. Tabla de cargos extra en espera
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.pending_charges (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period       text NOT NULL,                 -- periodo destino 'YYYY-MM'
  description  text NOT NULL,
  amount       numeric NOT NULL DEFAULT 0,
  source_type  text,
  source_id    uuid,
  applied      boolean NOT NULL DEFAULT false, -- ya se inyectó en un cobro
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pending_charges_idx ON public.pending_charges (company_id, period, applied);

ALTER TABLE public.pending_charges ENABLE ROW LEVEL SECURITY;
-- La empresa ve sus cargos en espera (para el carrito del cliente); escribe superadmin.
DROP POLICY IF EXISTS "pending_charges_select" ON public.pending_charges;
CREATE POLICY "pending_charges_select" ON public.pending_charges FOR SELECT
  USING (company_id = public.current_company_id() OR public.is_superadmin());
DROP POLICY IF EXISTS "pending_charges_write" ON public.pending_charges;
CREATE POLICY "pending_charges_write" ON public.pending_charges FOR ALL
  USING (public.is_superadmin()) WITH CHECK (public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 2. add_billing_extra: si el cobro del periodo NO existe, guardar en espera
--    (no crear borrador). Si existe, sumar directo como antes.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.add_billing_extra(
  p_company uuid, p_period text, p_description text, p_amount numeric,
  p_source_type text DEFAULT NULL, p_source_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_billing_id uuid;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede agregar cargos.';
  END IF;

  SELECT id INTO v_billing_id FROM public.billings WHERE company_id = p_company AND period = p_period;

  IF v_billing_id IS NULL THEN
    -- Cobro del periodo aún no existe: dejar el extra EN ESPERA.
    INSERT INTO public.pending_charges (company_id, period, description, amount, source_type, source_id)
      VALUES (p_company, p_period, p_description, p_amount, p_source_type, p_source_id);
    RETURN NULL;
  END IF;

  -- Cobro ya existe: sumar la línea directamente.
  INSERT INTO public.billing_items (billing_id, kind, description, qty, unit_price, amount, source_type, source_id)
    VALUES (v_billing_id, 'extra', p_description, 1, p_amount, p_amount, p_source_type, p_source_id);

  UPDATE public.billings
     SET total = (SELECT COALESCE(SUM(amount),0) FROM public.billing_items WHERE billing_id = v_billing_id)
   WHERE id = v_billing_id;

  RETURN v_billing_id;
END $$;
GRANT EXECUTE ON FUNCTION public.add_billing_extra(uuid, text, text, numeric, text, uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 3. Inyectar los cargos en espera de un cobro recién creado.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.apply_pending_charges(p_company uuid, p_period text, p_billing uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_pc record;
BEGIN
  FOR v_pc IN
    SELECT * FROM public.pending_charges
     WHERE company_id = p_company AND period = p_period AND applied = false
  LOOP
    INSERT INTO public.billing_items (billing_id, kind, description, qty, unit_price, amount, source_type, source_id)
      VALUES (p_billing, 'extra', v_pc.description, 1, v_pc.amount, v_pc.amount, v_pc.source_type, v_pc.source_id);
    UPDATE public.pending_charges SET applied = true WHERE id = v_pc.id;
  END LOOP;

  UPDATE public.billings
     SET total = (SELECT COALESCE(SUM(amount),0) FROM public.billing_items WHERE billing_id = p_billing)
   WHERE id = p_billing;
END $$;
GRANT EXECUTE ON FUNCTION public.apply_pending_charges(uuid, text, uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 4. generate_billings: al crear cada cobro, inyecta sus cargos en espera.
--    (Misma lógica de la 042 + apply_pending_charges.)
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
    -- Inyectar cargos en espera de este periodo (Opción 2).
    PERFORM public.apply_pending_charges(v_company.id, p_period, v_billing_id);
    v_created := v_created + 1;
  END LOOP;

  RETURN jsonb_build_object('periodo', p_period, 'creados', v_created, 'omitidos', v_skipped);
END $$;
GRANT EXECUTE ON FUNCTION public.generate_billings(text) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 5. Limpieza: borradores "fantasma" ya existentes que solo tengan extras
--    (sin módulos) y que nacieron del mecanismo viejo. Los pasamos a
--    pending_charges y borramos el borrador, para dejar todo consistente.
--    Solo toca cobros NO emitidos, periodos futuros (> mes actual).
-- ════════════════════════════════════════════════════════════
DO $$
DECLARE v_b record;
BEGIN
  FOR v_b IN
    SELECT b.id, b.company_id, b.period
      FROM public.billings b
     WHERE b.emitted = false
       AND b.period > to_char(CURRENT_DATE, 'YYYY-MM')
       AND NOT EXISTS (SELECT 1 FROM public.billing_items bi WHERE bi.billing_id = b.id AND bi.kind = 'modulo')
       AND EXISTS (SELECT 1 FROM public.billing_items bi WHERE bi.billing_id = b.id AND bi.kind = 'extra')
  LOOP
    INSERT INTO public.pending_charges (company_id, period, description, amount, source_type, source_id)
      SELECT v_b.company_id, v_b.period, bi.description, bi.amount, bi.source_type, bi.source_id
        FROM public.billing_items bi WHERE bi.billing_id = v_b.id AND bi.kind = 'extra';
    DELETE FROM public.billings WHERE id = v_b.id;  -- cascade borra sus items
  END LOOP;
END $$;
