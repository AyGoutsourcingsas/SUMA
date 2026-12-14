-- ============================================================
-- SUMA ERP — Migración 041: Cobros en borrador + código RRHH + carrito RRHH
-- ------------------------------------------------------------
-- 1) billings.emitted: un cobro nace en BORRADOR (emitted=false). El cliente
--    NO lo ve hasta que se EMITE (emitted=true), por tu clic o por auto-envío.
-- 2) Código RH-0001 en hr_requests (buscable).
-- 3) Campos de "carrito" en hr_requests: cantidad, perfil/descripcion, modo de
--    pago (siguiente factura / inmediato) y precio tomado del concepto (C1).
-- 4) Al finalizar una solicitud RRHH con pago 'siguiente_factura', se crea un
--    cargo extra PENDIENTE (borrador) en el próximo cobro de la empresa.
-- 5) emit_billings / preview + auto-emisión de cobros vencidos (cron o al abrir).
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. Cobros en borrador / emitido
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.billings
  ADD COLUMN IF NOT EXISTS emitted    boolean NOT NULL DEFAULT true,   -- true por defecto para no ocultar cobros viejos
  ADD COLUMN IF NOT EXISTS emitted_at timestamptz;

-- Los cobros que ya existían quedan como emitidos (visibles). Los NUEVOS que
-- genere generate_billings nacerán en borrador (lo fija la función, abajo).
UPDATE public.billings SET emitted = true, emitted_at = COALESCE(emitted_at, created_at)
 WHERE emitted_at IS NULL AND emitted = true;

-- RLS: el cliente solo ve cobros EMITIDOS; el superadmin ve todo (borradores
-- incluidos). Reescribimos la policy de SELECT.
DROP POLICY IF EXISTS "billings_select" ON public.billings;
CREATE POLICY "billings_select" ON public.billings FOR SELECT
  USING (
    public.is_superadmin()
    OR (company_id = public.current_company_id() AND emitted = true)
  );

-- ════════════════════════════════════════════════════════════
-- 2. Código RH-0001 en hr_requests
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.hr_requests ADD COLUMN IF NOT EXISTS request_no text;

CREATE SEQUENCE IF NOT EXISTS public.hr_request_seq START 1;

CREATE OR REPLACE FUNCTION public.set_hr_request_number()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.request_no IS NULL OR NEW.request_no = '' THEN
    NEW.request_no := 'RH-' || lpad(nextval('public.hr_request_seq')::text, 4, '0');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS hr_requests_set_number ON public.hr_requests;
CREATE TRIGGER hr_requests_set_number BEFORE INSERT ON public.hr_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_hr_request_number();

-- Numerar las solicitudes existentes sin código.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM public.hr_requests WHERE request_no IS NULL OR request_no = '' ORDER BY created_at LOOP
    UPDATE public.hr_requests
       SET request_no = 'RH-' || lpad(nextval('public.hr_request_seq')::text, 4, '0')
     WHERE id = r.id;
  END LOOP;
END $$;

-- ════════════════════════════════════════════════════════════
-- 3. Campos de "carrito" en la solicitud RRHH + precio en el concepto
-- ════════════════════════════════════════════════════════════
-- Precio del concepto (C1): ya existe si lo definiste; lo garantizamos.
ALTER TABLE public.hr_request_concepts
  ADD COLUMN IF NOT EXISTS unit_price numeric NOT NULL DEFAULT 0;

ALTER TABLE public.hr_requests
  ADD COLUMN IF NOT EXISTS qty          int NOT NULL DEFAULT 1,       -- nº de personas / unidades
  ADD COLUMN IF NOT EXISTS profile_desc text,                        -- perfil / detalles del cargo (entrevista)
  ADD COLUMN IF NOT EXISTS unit_price   numeric NOT NULL DEFAULT 0,  -- precio unitario tomado del concepto al crear
  ADD COLUMN IF NOT EXISTS pay_mode     text NOT NULL DEFAULT 'siguiente_factura', -- 'siguiente_factura' | 'inmediato'
  ADD COLUMN IF NOT EXISTS charge_created boolean NOT NULL DEFAULT false;          -- ya se generó su cargo

-- ════════════════════════════════════════════════════════════
-- 4. Al FINALIZAR una solicitud con pago 'siguiente_factura', crear el cargo
--    extra (en borrador) sumado al próximo cobro de la empresa. Trigger sobre
--    el cambio de status a 'finalizada'. Idempotente (charge_created).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.hr_request_autocharge()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_total numeric;
  v_desc text;
  v_period text;
  v_concept_name text;
BEGIN
  IF NEW.status = 'finalizada' AND OLD.status IS DISTINCT FROM 'finalizada'
     AND NEW.pay_mode = 'siguiente_factura' AND NOT NEW.charge_created THEN

    v_total := COALESCE(NEW.unit_price, 0) * COALESCE(NEW.qty, 1);
    IF v_total > 0 THEN
      SELECT name INTO v_concept_name FROM public.hr_request_concepts WHERE id = NEW.concept_id;
      v_desc := COALESCE(v_concept_name, 'Servicio RRHH')
                || CASE WHEN COALESCE(NEW.qty,1) > 1 THEN ' (x' || NEW.qty || ')' ELSE '' END
                || ' [' || COALESCE(NEW.request_no, '') || ']';
      -- Próximo periodo de cobro (mes siguiente al actual).
      v_period := to_char((date_trunc('month', CURRENT_DATE) + interval '1 month'), 'YYYY-MM');
      -- Usa create_extra_charge en modo 'sumar' (lo acumula al periodo).
      PERFORM public.create_extra_charge(NEW.company_id, v_desc, v_total, 'sumar', v_period);
      NEW.charge_created := true;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS hr_requests_autocharge ON public.hr_requests;
CREATE TRIGGER hr_requests_autocharge BEFORE UPDATE OF status ON public.hr_requests
  FOR EACH ROW EXECUTE FUNCTION public.hr_request_autocharge();

-- ════════════════════════════════════════════════════════════
-- 5. generate_billings: los cobros nuevos nacen en BORRADOR (emitted=false).
--    Redefinimos para fijar emitted=false al crear.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.generate_billings(p_period text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company record; v_mod record; v_billing_id uuid; v_total numeric;
  v_created int := 0; v_skipped int := 0;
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

    v_total := 0;
    INSERT INTO public.billings (company_id, period, total, status, due_date, emitted)
      VALUES (v_company.id, p_period, 0, 'por_cobrar', (p_period || '-10')::date, false)   -- BORRADOR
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
-- 6. Previsualización de cobros de un periodo (para la tabla editable en ops)
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.billing_preview(p_period text)
RETURNS TABLE (
  billing_id uuid, company_id uuid, company_name text, total numeric,
  emitted boolean, due_date date, items jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, b.company_id, c.name, b.total, b.emitted, b.due_date,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object('desc', bi.description, 'kind', bi.kind, 'amount', bi.amount) ORDER BY bi.kind)
             FROM public.billing_items bi WHERE bi.billing_id = b.id
         ), '[]'::jsonb)
    FROM public.billings b
    JOIN public.companies c ON c.id = b.company_id
   WHERE b.period = p_period
   ORDER BY c.name;
$$;
GRANT EXECUTE ON FUNCTION public.billing_preview(text) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 7. Emitir cobros (manual: tu clic final). Emite uno o todos los del periodo.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.emit_billing(p_billing uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Solo el superadmin.'; END IF;
  UPDATE public.billings SET emitted = true, emitted_at = now()
   WHERE id = p_billing AND emitted = false;
END $$;
GRANT EXECUTE ON FUNCTION public.emit_billing(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.emit_period(p_period text)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n int;
BEGIN
  IF NOT public.is_superadmin() THEN RAISE EXCEPTION 'Solo el superadmin.'; END IF;
  UPDATE public.billings SET emitted = true, emitted_at = now()
   WHERE period = p_period AND emitted = false;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;
GRANT EXECUTE ON FUNCTION public.emit_period(text) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 8. Auto-emisión: emite los borradores cuya fecha de emisión (invoice_date del
--    ciclo) ya pasó. Se llama desde el cron (/api/run-billing-cycle) y también
--    como respaldo al abrir "Generar cobros" en ops.
--    Regla: si hoy >= invoice_date del periodo del cobro y sigue en borrador,
--    se emite automáticamente (asumes la responsabilidad, como acordamos).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.auto_emit_due_billings()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_b record; v_cycle jsonb; v_invoice date; v_n int := 0;
BEGIN
  FOR v_b IN SELECT id, company_id, period FROM public.billings WHERE emitted = false LOOP
    v_cycle := public.billing_cycle_for(v_b.company_id, v_b.period);
    v_invoice := (v_cycle->>'invoice_date')::date;
    -- Un día después de la fecha de emisión: si no se emitió manual, se emite.
    IF CURRENT_DATE > v_invoice THEN
      UPDATE public.billings SET emitted = true, emitted_at = now() WHERE id = v_b.id;
      v_n := v_n + 1;
    END IF;
  END LOOP;
  RETURN v_n;
END $$;
GRANT EXECUTE ON FUNCTION public.auto_emit_due_billings() TO authenticated;
