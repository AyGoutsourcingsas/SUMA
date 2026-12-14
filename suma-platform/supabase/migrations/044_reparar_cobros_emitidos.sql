-- ============================================================
-- SUMA ERP — Migración 044: Reparar cobros que nacieron "emitidos" por error
-- ------------------------------------------------------------
-- Algunos cobros (ej. diciembre/enero) se crearon a partir de cargos extra con
-- la version vieja de add_billing_extra, que insertaba el cobro SIN emitted=false
-- ni send_date. Como la columna emitted tiene default true, nacieron "Emitido"
-- (visibles al cliente) y sin fecha de envío -> no se pueden editar ni aprobar.
--
-- Esta migración:
--   1. Devuelve a BORRADOR los cobros NO pagados que fueron emitidos pero que
--      nunca se emitieron de verdad (emitted_at IS NULL) -> eran emitidos "por
--      default", no por accion del superadmin.
--   2. Les calcula send_date (fecha de emisión del ciclo) si les falta.
--   3. Endurece add_billing_extra: si crea un cobro, nace en borrador + send_date.
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1 + 2. Reparar: emitido "por default" (sin emitted_at) y no pagado -> borrador
-- ════════════════════════════════════════════════════════════
UPDATE public.billings b
   SET emitted = false,
       approved = false,
       send_date = COALESCE(b.send_date,
                            (public.billing_cycle_for(b.company_id, b.period)->>'invoice_date')::date)
 WHERE b.emitted = true
   AND b.emitted_at IS NULL            -- nunca se emitió realmente (fue el default)
   AND b.status <> 'pagado'            -- no tocar cobros ya pagados
   AND b.status <> 'anulado'
   AND b.period ~ '^\d{4}-\d{2}$';     -- solo cobros de periodo mensual (no 'extra-...')

-- Rellenar send_date faltante en cualquier borrador que aún no la tenga.
UPDATE public.billings b
   SET send_date = (public.billing_cycle_for(b.company_id, b.period)->>'invoice_date')::date
 WHERE b.emitted = false AND b.send_date IS NULL AND b.period ~ '^\d{4}-\d{2}$';

-- ════════════════════════════════════════════════════════════
-- 3. add_billing_extra: si crea el cobro del periodo, que nazca en BORRADOR
--    con su send_date (no emitido). (En la 043 solo creaba via INSERT simple.)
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
    -- Cobro del periodo aún no existe: dejar el extra EN ESPERA (Opción 2).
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
-- 4. Descartar un cobro COMPLETO (solo si está en borrador / no emitido).
--    Para cuando todo el cobro está mal y se quiere eliminar.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.discard_billing(p_billing uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_emitted boolean;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Solo el superadmin.'; END IF;
  SELECT emitted INTO v_emitted FROM public.billings WHERE id = p_billing;
  IF v_emitted THEN RAISE EXCEPTION 'No se puede descartar un cobro ya emitido.'; END IF;
  DELETE FROM public.billings WHERE id = p_billing;  -- cascade borra los items
END $$;
GRANT EXECUTE ON FUNCTION public.discard_billing(uuid) TO authenticated;
