-- ============================================================
-- SUMA ERP — Migración 045: No sumar cargos extra a cobros ya EMITIDOS (Opción B)
-- ------------------------------------------------------------
-- Un cargo extra NUNCA debe entrar a un cobro que ya fue emitido (el cliente ya
-- vio ese total). Si el cobro del periodo destino ya está emitido, add_billing_extra
-- rechaza la acción con un mensaje claro para que el superadmin elija otro periodo.
-- Casos:
--   · El cobro del periodo NO existe        -> queda EN ESPERA (pending_charges).
--   · El cobro existe y NO está emitido      -> se suma la línea (borrador/aprobado).
--   · El cobro existe y YA está emitido      -> ERROR: "elige otro periodo".
-- Idempotente y aditivo.
-- ============================================================

CREATE OR REPLACE FUNCTION public.add_billing_extra(
  p_company uuid, p_period text, p_description text, p_amount numeric,
  p_source_type text DEFAULT NULL, p_source_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_billing_id uuid; v_emitted boolean;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede agregar cargos.';
  END IF;

  SELECT id, emitted INTO v_billing_id, v_emitted
    FROM public.billings WHERE company_id = p_company AND period = p_period;

  IF v_billing_id IS NULL THEN
    -- Cobro del periodo aún no existe: dejar el extra EN ESPERA (Opción 2).
    INSERT INTO public.pending_charges (company_id, period, description, amount, source_type, source_id)
      VALUES (p_company, p_period, p_description, p_amount, p_source_type, p_source_id);
    RETURN NULL;
  END IF;

  -- Opción B: si el cobro del periodo ya fue EMITIDO, no se le puede agregar nada.
  IF v_emitted THEN
    RAISE EXCEPTION 'El cobro del periodo % ya fue emitido al cliente. Elige otro periodo (ej. el mes siguiente) para este cargo.', p_period
      USING ERRCODE = 'P0001';
  END IF;

  -- Cobro existe y NO emitido: sumar la línea.
  INSERT INTO public.billing_items (billing_id, kind, description, qty, unit_price, amount, source_type, source_id)
    VALUES (v_billing_id, 'extra', p_description, 1, p_amount, p_amount, p_source_type, p_source_id);

  UPDATE public.billings
     SET total = (SELECT COALESCE(SUM(amount),0) FROM public.billing_items WHERE billing_id = v_billing_id)
   WHERE id = v_billing_id;

  RETURN v_billing_id;
END $$;
GRANT EXECUTE ON FUNCTION public.add_billing_extra(uuid, text, text, numeric, text, uuid) TO authenticated;
