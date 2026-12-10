-- ============================================================
-- SUMA ERP — Migración 024: Alta híbrida de clientes
-- ------------------------------------------------------------
-- Flujo: el cliente contrata/paga en la web pública -> queda una
-- 'application' (solicitud) con sus datos (NIT, contacto, módulos).
-- El superadmin la revisa y, con UN clic, la CONVIERTE en empresa:
--   crea la company, siembra defaults, crea company_modules y ACTIVA
--   los módulos que contrató, y marca la solicitud como 'cuenta_creada'.
-- (La creación de USUARIOS con login queda para una función serverless
--  por requerir service_role; aquí se crea la empresa y sus módulos.)
-- Idempotente.
-- ============================================================

CREATE OR REPLACE FUNCTION public.convert_application_to_company(p_application text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_app     record;
  v_company uuid;
  v_mod     text;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede crear empresas desde solicitudes.';
  END IF;

  SELECT * INTO v_app FROM public.applications WHERE id = p_application;
  IF NOT FOUND THEN RAISE EXCEPTION 'Solicitud no encontrada.'; END IF;
  IF v_app.company_id IS NOT NULL THEN
    RAISE EXCEPTION 'Esta solicitud ya tiene empresa creada.';
  END IF;
  IF COALESCE(trim(v_app.nit), '') = '' THEN
    RAISE EXCEPTION 'La solicitud no tiene NIT; complétalo antes de crear la empresa.';
  END IF;

  -- Reusar la lógica central de creación (crea company + defaults + company_modules).
  v_company := public.create_company_admin(
    COALESCE(v_app.company_name, 'Empresa sin nombre'),
    v_app.nit,
    v_app.commercial_name,
    v_app.city
  );

  -- Activar los módulos contratados en la solicitud.
  IF v_app.modules IS NOT NULL THEN
    FOREACH v_mod IN ARRAY v_app.modules LOOP
      -- solo si es un módulo válido del catálogo
      IF EXISTS (SELECT 1 FROM public.suma_module_catalog() WHERE module_id = v_mod) THEN
        PERFORM public.set_company_module(v_company, v_mod, 'activo');
      END IF;
    END LOOP;
  END IF;

  -- Enlazar la solicitud con la empresa y marcarla.
  UPDATE public.applications
     SET company_id = v_company,
         status = 'cuenta_creada',
         history = COALESCE(history, '[]'::jsonb) || jsonb_build_object(
           'timestamp', now(), 'event', 'Empresa creada desde la solicitud'
         )
   WHERE id = p_application;

  RETURN v_company;
END $$;

GRANT EXECUTE ON FUNCTION public.convert_application_to_company(text) TO authenticated;
