-- ============================================================
-- SUMA ERP — Migración 021: Panel del Superadmin
-- ------------------------------------------------------------
-- Funciones (RPC) para que el superadmin administre empresas y
-- módulos desde la app, de forma segura (SECURITY DEFINER + validación
-- de rol dentro). No expone la service_role en el frontend.
--
--   - create_company_admin: crea empresa, siembra defaults y crea las
--     filas de company_modules (no_contratado por defecto).
--   - set_company_module: activa/suspende/etc. un módulo de una empresa.
--   - admin_company_overview: resumen 360 de una empresa para el panel.
-- Idempotente.
-- ============================================================

-- Catálogo de módulos que ofrece SUMA (para crear las filas de company_modules).
-- Nómina y Productividad se venden juntas; Costos e Inventario también, pero
-- cada uno es su propio module_id (la unión es visual en el menú).
CREATE OR REPLACE FUNCTION public.suma_module_catalog()
RETURNS TABLE(module_id text, name text)
LANGUAGE sql IMMUTABLE AS $$
  SELECT * FROM (VALUES
    ('costos',        'Costos'),
    ('inventarios',   'Inventario'),
    ('ventas',        'Ventas'),
    ('rrhh',          'RRHH'),
    ('nomina',        'Nómina'),
    ('productividad', 'Productividad'),
    ('tareas',        'Tareas')
  ) AS t(module_id, name);
$$;

-- ════════════════════════════════════════════════════════════
-- 1. CREAR EMPRESA (solo superadmin)
--    Crea la empresa, siembra catálogos por defecto y crea las filas
--    de company_modules. Devuelve el id de la empresa creada.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.create_company_admin(
  p_name text,
  p_nit  text,
  p_commercial_name text DEFAULT NULL,
  p_city text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company_id uuid;
  v_mod record;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede crear empresas.';
  END IF;
  IF COALESCE(trim(p_name), '') = '' THEN
    RAISE EXCEPTION 'El nombre de la empresa es obligatorio.';
  END IF;
  IF COALESCE(trim(p_nit), '') = '' THEN
    RAISE EXCEPTION 'El NIT es obligatorio.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.companies WHERE nit = trim(p_nit)) THEN
    RAISE EXCEPTION 'Ya existe una empresa con el NIT %.', p_nit;
  END IF;

  INSERT INTO public.companies (name, nit, commercial_name, city)
    VALUES (trim(p_name), trim(p_nit), NULLIF(trim(COALESCE(p_commercial_name,'')),''), NULLIF(trim(COALESCE(p_city,'')),''))
    RETURNING id INTO v_company_id;

  -- Catálogos por defecto (unidades, grupos, parámetros, sede principal).
  PERFORM public.seed_company_defaults(v_company_id);

  -- Crear las filas de módulos (no contratados por defecto).
  FOR v_mod IN SELECT module_id, name FROM public.suma_module_catalog() LOOP
    INSERT INTO public.company_modules (company_id, module_id, name, status)
      VALUES (v_company_id, v_mod.module_id, v_mod.name, 'no_contratado')
      ON CONFLICT (company_id, module_id) DO NOTHING;
  END LOOP;

  RETURN v_company_id;
END $$;

GRANT EXECUTE ON FUNCTION public.create_company_admin(text, text, text, text) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 2. ACTIVAR / CAMBIAR ESTADO DE UN MÓDULO DE UNA EMPRESA (superadmin)
--    status: 'activo' | 'en_prueba' | 'suspendido' | 'no_contratado'
--    Crea la fila si no existía.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.set_company_module(
  p_company uuid,
  p_module  text,
  p_status  company_module_status
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_name text;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede cambiar módulos de una empresa.';
  END IF;

  SELECT name INTO v_name FROM public.suma_module_catalog() WHERE module_id = p_module;
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Módulo % no reconocido.', p_module;
  END IF;

  INSERT INTO public.company_modules (company_id, module_id, name, status, activated_at)
    VALUES (p_company, p_module, v_name, p_status,
            CASE WHEN p_status IN ('activo','en_prueba') THEN CURRENT_DATE ELSE NULL END)
  ON CONFLICT (company_id, module_id) DO UPDATE
    SET status = EXCLUDED.status,
        activated_at = CASE WHEN EXCLUDED.status IN ('activo','en_prueba')
                            THEN COALESCE(public.company_modules.activated_at, CURRENT_DATE)
                            ELSE public.company_modules.activated_at END;
END $$;

GRANT EXECUTE ON FUNCTION public.set_company_module(uuid, text, company_module_status) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 3. ACTIVAR TODOS LOS MÓDULOS DE UNA EMPRESA (atajo para pruebas)
--    "como si hubieran pagado todo".
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.activate_all_modules(p_company uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_mod record;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede activar módulos.';
  END IF;
  FOR v_mod IN SELECT module_id FROM public.suma_module_catalog() LOOP
    PERFORM public.set_company_module(p_company, v_mod.module_id, 'activo');
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.activate_all_modules(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 4. RESUMEN 360 DE UNA EMPRESA (para el panel; solo superadmin)
--    Módulos activos, último cobro, solicitudes RRHH pendientes, conteos.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_company_overview(p_company uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v jsonb;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede ver el resumen de empresas.';
  END IF;

  SELECT jsonb_build_object(
    'company', (SELECT jsonb_build_object('id', id, 'name', name, 'nit', nit, 'city', city)
                FROM public.companies WHERE id = p_company),
    'modules_active', (SELECT count(*) FROM public.company_modules
                       WHERE company_id = p_company AND status IN ('activo','en_prueba')),
    'users', (SELECT count(*) FROM public.company_users WHERE company_id = p_company),
    'hr_requests_pending', (
      SELECT CASE WHEN to_regclass('public.hr_requests') IS NULL THEN 0
                  ELSE (SELECT count(*) FROM public.hr_requests
                        WHERE company_id = p_company AND status = 'pendiente') END),
    'last_billing', (
      SELECT CASE WHEN to_regclass('public.billings') IS NULL THEN NULL
                  ELSE (SELECT jsonb_build_object('period', period, 'total', total, 'status', status)
                        FROM public.billings WHERE company_id = p_company
                        ORDER BY period DESC LIMIT 1) END)
  ) INTO v;

  RETURN v;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_company_overview(uuid) TO authenticated;
