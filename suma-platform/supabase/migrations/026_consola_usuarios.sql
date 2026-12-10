-- ============================================================
-- SUMA ERP — Migración 026: Consola SUMA — gestión de usuarios y empresas
-- ------------------------------------------------------------
-- Lo que agrega (todo RPC SECURITY DEFINER validando is_superadmin()):
--   1. Límite de usuarios por empresa, según plan:
--      - Base: companies.max_usuarios (sube el default 2 -> 3).
--      - Si la empresa tiene Tareas o Productividad activos, el tope lo
--        define companies.max_usuarios_operativos (lo fija el superadmin
--        según el plan contratado: 5, 10, 15...). Esto permite que cada
--        empleado tenga su login para ver tareas y fichar productividad.
--   2. company_user_limit(company): calcula el tope efectivo.
--   3. admin_update_company: editar razón social / comercial / ciudad /
--      plan / topes de usuarios (NIT NO se edita: es la llave única).
--   4. admin_set_user_status: bloquear / activar un usuario de una empresa.
--   5. admin_set_user_role: cambiar el rol de un usuario.
--   6. admin_delete_company: eliminar empresa (cascada). Solo superadmin.
--   El reset de contraseña y el alta de usuario (que crean/tocan auth.users)
--   se hacen en Netlify Functions con service_role; aquí solo lo de negocio.
-- Idempotente y aditivo (no rompe nada existente).
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. COLUMNAS DE PLAN EN companies
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS max_usuarios_operativos int;  -- tope cuando hay Tareas/Productividad

-- Subir el default del tope base de 2 a 3 (para nuevas empresas).
ALTER TABLE public.companies ALTER COLUMN max_usuarios SET DEFAULT 3;

-- Empresas existentes que tengan el viejo default 2 suben a 3
-- (sin tocar las que el superadmin ya haya ajustado a otro valor).
UPDATE public.companies SET max_usuarios = 3 WHERE max_usuarios = 2;

-- ════════════════════════════════════════════════════════════
-- 2. TOPE DE USUARIOS EFECTIVO DE UNA EMPRESA
--    Base = max_usuarios. Si tiene Tareas o Productividad activos,
--    usa max_usuarios_operativos (si está definido y es mayor).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.company_user_limit(p_company uuid)
RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM public.company_modules
       WHERE company_id = p_company
         AND module_id IN ('tareas','productividad')
         AND status IN ('activo','en_prueba')
    )
    THEN GREATEST(
      COALESCE((SELECT max_usuarios FROM public.companies WHERE id = p_company), 3),
      COALESCE((SELECT max_usuarios_operativos FROM public.companies WHERE id = p_company), 0)
    )
    ELSE COALESCE((SELECT max_usuarios FROM public.companies WHERE id = p_company), 3)
  END;
$$;

GRANT EXECUTE ON FUNCTION public.company_user_limit(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 3. ¿CABE UN USUARIO MÁS? (para que la Netlify Function valide antes de crear)
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.company_can_add_user(p_company uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_limit int;
  v_count int;
BEGIN
  v_limit := public.company_user_limit(p_company);
  SELECT count(*) INTO v_count FROM public.company_users WHERE company_id = p_company;
  RETURN jsonb_build_object(
    'limit', v_limit,
    'count', v_count,
    'can_add', v_count < v_limit
  );
END $$;

GRANT EXECUTE ON FUNCTION public.company_can_add_user(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 4. EDITAR DATOS DE UNA EMPRESA (superadmin). NIT no se toca.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_update_company(
  p_company uuid,
  p_name text DEFAULT NULL,
  p_commercial_name text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_plan text DEFAULT NULL,
  p_max_usuarios int DEFAULT NULL,
  p_max_usuarios_operativos int DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede editar empresas.';
  END IF;

  UPDATE public.companies SET
    name            = COALESCE(NULLIF(trim(COALESCE(p_name,'')),''), name),
    commercial_name = CASE WHEN p_commercial_name IS NULL THEN commercial_name
                           ELSE NULLIF(trim(p_commercial_name),'') END,
    city            = CASE WHEN p_city IS NULL THEN city
                           ELSE NULLIF(trim(p_city),'') END,
    plan            = COALESCE(NULLIF(trim(COALESCE(p_plan,'')),''), plan),
    max_usuarios    = COALESCE(p_max_usuarios, max_usuarios),
    max_usuarios_operativos = COALESCE(p_max_usuarios_operativos, max_usuarios_operativos)
  WHERE id = p_company;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_update_company(uuid, text, text, text, text, int, int) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 5. BLOQUEAR / ACTIVAR UN USUARIO (superadmin)
--    status: 'Activo' | 'Suspendido' (enum user_status)
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_set_user_status(
  p_auth_id uuid,
  p_status  user_status
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede cambiar el estado de un usuario.';
  END IF;
  UPDATE public.company_users SET status = p_status WHERE auth_id = p_auth_id;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_set_user_status(uuid, user_status) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 6. CAMBIAR EL ROL DE UN USUARIO (superadmin)
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_set_user_role(
  p_auth_id uuid,
  p_role    role_code
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede cambiar el rol de un usuario.';
  END IF;
  -- No permitir que se asigne 'superadmin' desde aquí (eso se maneja por la
  -- tabla superadmins). Roles de empresa válidos: admin/editor/user/viewer.
  IF p_role = 'superadmin' OR p_role = 'super_admin' THEN
    RAISE EXCEPTION 'No se puede asignar el rol superadmin desde la consola.';
  END IF;
  UPDATE public.company_users SET role = p_role WHERE auth_id = p_auth_id;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, role_code) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 7. ELIMINAR EMPRESA (superadmin). Cascada por las FKs ON DELETE CASCADE.
--    Nota: borra sus datos (empleados, tareas, ventas, etc.). Los usuarios
--    de auth.users NO se borran aquí (eso requiere service_role); se
--    desvinculan (company_users se borra por cascada). El superadmin puede
--    luego borrar el auth user desde la Netlify Function si lo desea.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_delete_company(p_company uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede eliminar empresas.';
  END IF;
  DELETE FROM public.companies WHERE id = p_company;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_delete_company(uuid) TO authenticated;
