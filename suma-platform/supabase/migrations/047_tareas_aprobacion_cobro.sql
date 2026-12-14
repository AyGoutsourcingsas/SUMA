-- ============================================================
-- SUMA ERP — Migración 047: Tareas de aprobación de cobro (ventana por ciclo)
-- ------------------------------------------------------------
-- Para cada cobro en BORRADOR, cuando llega "1 día antes de su fecha de envío"
-- (send_date - 1), se crea una tarea automática por empresa:
--   "Aprobar cobro de <empresa> (<periodo>)"
-- que aparece en Mis Tareas, en el Calendario (due_date) y genera notificación.
-- Respeta el ciclo de facturación propio de cada empresa (send_date lo fija
-- billing_cycle_for). Idempotente: una tarea por empresa+periodo.
--
-- La REGLA de "no aprobar antes de tiempo" se valida tambien en BD: approve_billing
-- rechaza si falta mas de 1 dia para send_date (defensa; la UI ya lo bloquea).
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. approve_billing: solo permite aprobar desde (send_date - 1).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.approve_billing(p_billing uuid, p_value boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_emitted boolean; v_send date;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Solo el superadmin.'; END IF;

  SELECT emitted, send_date INTO v_emitted, v_send FROM public.billings WHERE id = p_billing;
  IF v_emitted THEN RAISE EXCEPTION 'Este cobro ya fue emitido.'; END IF;

  -- Solo al aprobar (no al retractar) se valida la ventana.
  IF p_value AND v_send IS NOT NULL AND CURRENT_DATE < (v_send - 1) THEN
    RAISE EXCEPTION 'Aún no puedes aprobar este cobro. Estará disponible desde el %.', to_char(v_send - 1, 'DD/MM/YYYY')
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.billings
     SET approved = p_value, approved_at = CASE WHEN p_value THEN now() ELSE NULL END
   WHERE id = p_billing AND emitted = false;
END $$;
GRANT EXECUTE ON FUNCTION public.approve_billing(uuid, boolean) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 2. ensure_approval_tasks: crea la tarea de aprobación por empresa cuando
--    entra la ventana (send_date - 1 <= hoy) y el cobro sigue en borrador.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.ensure_approval_tasks()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_b record;
  v_company_name text;
  v_title text;
BEGIN
  IF NOT public.is_superadmin() THEN RETURN; END IF;

  FOR v_b IN
    SELECT b.id, b.company_id, b.period, b.send_date
      FROM public.billings b
     WHERE b.emitted = false
       AND b.approved = false
       AND b.send_date IS NOT NULL
       AND CURRENT_DATE >= (b.send_date - 1)   -- ya entró la ventana
  LOOP
    SELECT name INTO v_company_name FROM public.companies WHERE id = v_b.company_id;
    v_title := 'Aprobar cobro de ' || COALESCE(v_company_name, 'empresa') || ' (' || v_b.period || ')';

    IF NOT EXISTS (
      SELECT 1 FROM public.ops_tasks
       WHERE source = 'auto' AND company_id = v_b.company_id AND title = v_title
    ) THEN
      INSERT INTO public.ops_tasks (title, detail, status, priority, source, company_id, action_url, due_date)
      VALUES (v_title,
              'Revisa y aprueba el cobro de ' || COALESCE(v_company_name, 'la empresa') ||
              '. Se envía a las 8am del ' || to_char(v_b.send_date, 'DD/MM') || '. Si no apruebas, se envía igual.',
              'pendiente', 'alta', 'auto', v_b.company_id, '/ops/tarifas', v_b.send_date);

      -- Notificación (campana).
      INSERT INTO public.ops_notifications (kind, title, body, link)
      VALUES ('pago', v_title, 'El cobro entra en ventana de aprobación.', '/ops/tarifas');
    END IF;
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.ensure_approval_tasks() TO authenticated;
