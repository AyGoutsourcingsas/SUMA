-- ============================================================
-- SUMA ERP — Migración 046: emitted nace en FALSO + limpieza y reparación
-- ------------------------------------------------------------
-- Causa raíz del bug "sale emitido": billings.emitted tenía DEFAULT true, así
-- que cualquier cobro creado sin especificar emitted nacía "Emitido" (visible
-- al cliente). Lo cambiamos a DEFAULT false: ningún cobro nace emitido; solo
-- se emite por tu clic o por el cron de las 8am.
--
-- Además:
--   · Repara de nuevo los cobros emitidos "por default" (emitted_at NULL) -> borrador.
--   · Función clean_company_billing(uuid) para borrar cobros + items + cargos en
--     espera de una empresa (para revisar en limpio Alma Raiz / Melté).
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. emitted: default FALSE (nadie nace emitido)
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.billings ALTER COLUMN emitted SET DEFAULT false;

-- ════════════════════════════════════════════════════════════
-- 2. Reparar cobros emitidos "por default" (nunca emitidos de verdad) -> borrador
-- ════════════════════════════════════════════════════════════
UPDATE public.billings b
   SET emitted = false,
       approved = false,
       send_date = COALESCE(b.send_date,
                            (public.billing_cycle_for(b.company_id, b.period)->>'invoice_date')::date)
 WHERE b.emitted = true
   AND b.emitted_at IS NULL
   AND b.status <> 'pagado'
   AND b.status <> 'anulado'
   AND b.period ~ '^\d{4}-\d{2}$';

-- ════════════════════════════════════════════════════════════
-- 3. Limpiar TODO el cobro de una empresa (cobros, items, cargos en espera).
--    Para dejar Alma Raíz / Melté en cero y probar el flujo desde el inicio.
--    Solo superadmin. NO toca empresas reales salvo que la invoques tú.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.clean_company_billing(p_company uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_bill int; v_pend int;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Solo el superadmin.'; END IF;

  SELECT count(*) INTO v_bill FROM public.billings WHERE company_id = p_company;
  SELECT count(*) INTO v_pend FROM public.pending_charges WHERE company_id = p_company;

  -- billing_items se borran en cascada al borrar billings.
  DELETE FROM public.billings WHERE company_id = p_company;
  DELETE FROM public.pending_charges WHERE company_id = p_company;

  RETURN jsonb_build_object('cobros_borrados', v_bill, 'en_espera_borrados', v_pend);
END $$;
GRANT EXECUTE ON FUNCTION public.clean_company_billing(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 4. Limpieza directa de Alma Raíz y Melté (por nombre). Ejecuta ahora mismo
--    para dejarlas en cero. Si sus nombres son otros, ajusta el ILIKE.
-- ════════════════════════════════════════════════════════════
DO $$
DECLARE v_c record;
BEGIN
  FOR v_c IN SELECT id FROM public.companies WHERE name ILIKE '%alma%' OR name ILIKE '%melt%' LOOP
    DELETE FROM public.billings WHERE company_id = v_c.id;
    DELETE FROM public.pending_charges WHERE company_id = v_c.id;
  END LOOP;
END $$;
