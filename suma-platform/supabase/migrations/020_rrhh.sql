-- ============================================================
-- SUMA ERP — Migración 020: Módulo RRHH
-- ------------------------------------------------------------
-- Empleados + buzón de solicitudes (vacaciones, desprendibles,
-- certificados y AFILIACIÓN A SEGURIDAD SOCIAL). Multiempresa (RLS).
--
-- La afiliación a seguridad social es la pieza de negocio: cuando el
-- superadmin la marca TRAMITADA con un costo, se genera un cargo extra
-- en el cobro del mes de esa empresa (via add_billing_extra, de la
-- migración 018 Cobros, si está disponible).
-- Idempotente.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. EMPLEADOS
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.employees (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  code         text,
  full_name    text NOT NULL,
  doc_id       text,                                -- cédula/NIT
  position     text,                                -- cargo
  area         text,                                -- área/departamento
  contract_type text,                               -- 'termino_fijo','indefinido','prestacion',...
  start_date   date,
  base_salary  numeric,
  status       text NOT NULL DEFAULT 'activo',      -- 'activo' | 'inactivo' | 'vacaciones'
  email        text,
  phone        text,
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);
CREATE INDEX IF NOT EXISTS employees_company_idx ON public.employees (company_id, status);

DROP TRIGGER IF EXISTS employees_updated_at ON public.employees;
CREATE TRIGGER employees_updated_at BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS employees_enforce_company ON public.employees;
CREATE TRIGGER employees_enforce_company BEFORE INSERT ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.enforce_company_id();

-- ════════════════════════════════════════════════════════════
-- 2. SOLICITUDES (buzón de RRHH)
-- ════════════════════════════════════════════════════════════
DO $$ BEGIN
  CREATE TYPE hr_request_type AS ENUM ('vacaciones', 'desprendible', 'certificado_laboral', 'certificado_ingresos', 'afiliacion_ss', 'otro');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE hr_request_status AS ENUM ('pendiente', 'en_tramite', 'aprobada', 'rechazada', 'tramitada');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.hr_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id  uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  type         hr_request_type NOT NULL,
  status       hr_request_status NOT NULL DEFAULT 'pendiente',
  date_from    date,                                -- vacaciones
  date_to      date,
  detail       text,                                -- motivo / datos de la afiliación
  resolution   text,                                -- respuesta de RRHH/Kaizen
  -- afiliación a seguridad social: costo que se cobrará a la empresa
  extra_cost   numeric,                             -- valor del trámite (afiliación)
  billed       boolean NOT NULL DEFAULT false,      -- ya se cargó al cobro del mes
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_requests_company_idx ON public.hr_requests (company_id, status);
CREATE INDEX IF NOT EXISTS hr_requests_type_idx    ON public.hr_requests (type);

DROP TRIGGER IF EXISTS hr_requests_updated_at ON public.hr_requests;
CREATE TRIGGER hr_requests_updated_at BEFORE UPDATE ON public.hr_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS hr_requests_enforce_company ON public.hr_requests;
CREATE TRIGGER hr_requests_enforce_company BEFORE INSERT ON public.hr_requests
  FOR EACH ROW EXECUTE FUNCTION public.enforce_company_id();

-- ════════════════════════════════════════════════════════════
-- 3. RLS (su empresa, o superadmin)
-- ════════════════════════════════════════════════════════════
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['employees','hr_requests'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);

    EXECUTE format('DROP POLICY IF EXISTS "%s_select" ON public.%I;', t, t);
    EXECUTE format($f$CREATE POLICY "%s_select" ON public.%I FOR SELECT
      USING (company_id = public.current_company_id() OR public.is_superadmin());$f$, t, t);

    EXECUTE format('DROP POLICY IF EXISTS "%s_insert" ON public.%I;', t, t);
    EXECUTE format($f$CREATE POLICY "%s_insert" ON public.%I FOR INSERT
      WITH CHECK ((company_id = public.current_company_id() AND public.can_edit()) OR public.is_superadmin());$f$, t, t);

    EXECUTE format('DROP POLICY IF EXISTS "%s_update" ON public.%I;', t, t);
    EXECUTE format($f$CREATE POLICY "%s_update" ON public.%I FOR UPDATE
      USING ((company_id = public.current_company_id() AND public.can_edit()) OR public.is_superadmin());$f$, t, t);

    EXECUTE format('DROP POLICY IF EXISTS "%s_delete" ON public.%I;', t, t);
    EXECUTE format($f$CREATE POLICY "%s_delete" ON public.%I FOR DELETE
      USING ((company_id = public.current_company_id() AND public.can_edit()) OR public.is_superadmin());$f$, t, t);
  END LOOP;
END $$;

-- ════════════════════════════════════════════════════════════
-- 4. FACTURAR UNA AFILIACIÓN (RPC, solo superadmin)
--    Marca la solicitud como TRAMITADA y, si existe el módulo Cobros
--    (add_billing_extra de la 018), genera el cargo en el cobro del mes.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.bill_hr_request(p_request uuid, p_period text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_req record;
  v_has_cobros boolean;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede facturar afiliaciones.';
  END IF;

  SELECT * INTO v_req FROM public.hr_requests WHERE id = p_request;
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitud no encontrada.'; END IF;
  IF v_req.billed THEN RAISE EXCEPTION 'Esta solicitud ya fue facturada.'; END IF;
  IF COALESCE(v_req.extra_cost, 0) <= 0 THEN RAISE EXCEPTION 'Define el costo del trámite antes de facturar.'; END IF;

  -- ¿Está disponible el módulo Cobros?
  SELECT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'add_billing_extra'
  ) INTO v_has_cobros;

  IF v_has_cobros THEN
    PERFORM public.add_billing_extra(
      v_req.company_id, p_period,
      'Afiliación seguridad social (RRHH)', v_req.extra_cost,
      'rrhh_afiliacion', v_req.id
    );
  END IF;

  UPDATE public.hr_requests
     SET status = 'tramitada', billed = true
   WHERE id = p_request;

  RETURN jsonb_build_object('facturado', v_has_cobros, 'periodo', p_period, 'valor', v_req.extra_cost);
END $$;

GRANT EXECUTE ON FUNCTION public.bill_hr_request(uuid, text) TO authenticated;
