-- ============================================================
-- SUMA ERP — Migración 015: Endurecer seguridad multiempresa
-- ------------------------------------------------------------
-- Objetivos (PR de seguridad):
--  1. Cerrar el hueco "OR current_company_id() IS NULL" que dejaba
--     ver/editar TODO a un usuario sin empresa asignada.
--     Nuevo patrón único: datos de MI empresa, o superadmin. Nada más.
--  2. Helpers de rol limpios: is_company_admin() y can_edit() (usan los
--     roles 'editor'/'viewer' que agrega la migración 014).
--  3. Límite de usuarios por empresa (companies.max_usuarios, default 2).
--  4. Preparar el futuro nivel "Organización" (organization_id nullable,
--     apagado por ahora) sin usarlo todavía.
--
-- Idempotente y reversible (solo redefine policies y agrega columnas).
-- NO edita migraciones viejas; es una capa nueva encima.
-- Los roles 'editor'/'viewer' se agregan en la migración 014 (aparte).
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. COLUMNAS NUEVAS EN companies
--    - max_usuarios: tope de usuarios de la empresa (plan). Default 2
--      (1 admin + 1 editor), como la idea actual. Se sube por empresa
--      cuando el plan lo permita, SIN tocar código.
--    - organization_id: preparado para el futuro nivel "Organización".
--      Nullable y sin uso por ahora (no hay tabla organizations todavía).
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS max_usuarios   int NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS organization_id uuid;  -- reservado (apagado)

-- ════════════════════════════════════════════════════════════
-- 2. HELPERS DE ROL (limpios y centralizados)
--    current_company_id() e is_superadmin() ya existen (001/002).
--    Redefinimos is_company_admin() y agregamos can_edit().
-- ════════════════════════════════════════════════════════════

-- Admin de la empresa (o superadmin). 'owner' se mantiene por compatibilidad.
CREATE OR REPLACE FUNCTION public.is_company_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    public.current_role_code() IN ('owner', 'admin', 'superadmin'),
    false
  ) OR public.is_superadmin();
$$;

-- ¿Puede escribir? admin/owner/editor/superadmin SÍ; viewer y user NO escriben datos de módulos.
-- Nota: 'user' se trata como editor por compatibilidad con datos existentes
--        (hoy el segundo acceso de la empresa es 'user'); los nuevos usarán 'editor'.
CREATE OR REPLACE FUNCTION public.can_edit()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    public.current_role_code() IN ('owner', 'admin', 'editor', 'user', 'superadmin'),
    false
  ) OR public.is_superadmin();
$$;

-- ¿Pertenece a una empresa? (usuario con company_id asignado)
CREATE OR REPLACE FUNCTION public.has_company()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_company_id() IS NOT NULL;
$$;

-- ════════════════════════════════════════════════════════════
-- 3. CERRAR EL HUECO: reconstruir las policies que todavía usan
--    "OR current_company_id() IS NULL".
--    Patrón nuevo: (company_id = current_company_id()) OR is_superadmin()
--    El superadmin sigue viendo todo; un usuario SIN empresa ya NO.
-- ════════════════════════════════════════════════════════════

-- 3.1 companies (de 001): quien pertenece a la empresa la ve; superadmin ve todas.
DROP POLICY IF EXISTS "companies_select" ON public.companies;
CREATE POLICY "companies_select" ON public.companies FOR SELECT
  USING (id = public.current_company_id() OR public.is_superadmin());

DROP POLICY IF EXISTS "companies_update" ON public.companies;
CREATE POLICY "companies_update" ON public.companies FOR UPDATE
  USING ((id = public.current_company_id() AND public.is_company_admin()) OR public.is_superadmin());

-- 3.2 Tablas company-scoped con policies CRUD (de 001): inventory_items, recipes, sales.
--     Reconstruimos las 4 operaciones sin el IS NULL.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['inventory_items','recipes','sales'] LOOP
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

-- 3.3 Tablas con policy "ALL" (de 002_multilevel y 013): purchases, depreciations, product_items.
--     product_items filtra por su producto padre (no tiene company_id directo).
DROP POLICY IF EXISTS "purchases_all" ON public.purchases;
CREATE POLICY "purchases_all" ON public.purchases FOR ALL
  USING (company_id = public.current_company_id() OR public.is_superadmin())
  WITH CHECK (company_id = public.current_company_id() OR public.is_superadmin());

DROP POLICY IF EXISTS "depreciations_all" ON public.depreciations;
CREATE POLICY "depreciations_all" ON public.depreciations FOR ALL
  USING (company_id = public.current_company_id() OR public.is_superadmin())
  WITH CHECK (company_id = public.current_company_id() OR public.is_superadmin());

-- product_items: pertenece a un product de mi empresa (o superadmin)
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema='public' AND table_name='product_items') THEN
    EXECUTE 'ALTER TABLE public.product_items ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "product_items_all" ON public.product_items';
    EXECUTE $p$CREATE POLICY "product_items_all" ON public.product_items FOR ALL
      USING (EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id
             AND (p.company_id = public.current_company_id() OR public.is_superadmin())))
      WITH CHECK (EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id
             AND (p.company_id = public.current_company_id() OR public.is_superadmin())));$p$;
  END IF;
END $$;

-- 3.4 Barrido defensivo: por si alguna de las tablas del ciclo de 003
--     (units, item_groups, suppliers, company_parameters, materials,
--      products, module_sessions) quedara con el patrón viejo tras un
--      re-run desordenado, las re-afirmamos con el patrón correcto.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'units','item_groups','suppliers','company_parameters',
    'materials','products','module_sessions'
  ] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables
               WHERE table_schema='public' AND table_name=t) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);

      EXECUTE format('DROP POLICY IF EXISTS "%s_select" ON public.%I;', t, t);
      EXECUTE format($f$CREATE POLICY "%s_select" ON public.%I FOR SELECT
        USING (company_id = public.current_company_id() OR public.is_superadmin());$f$, t, t);

      EXECUTE format('DROP POLICY IF EXISTS "%s_insert" ON public.%I;', t, t);
      EXECUTE format($f$CREATE POLICY "%s_insert" ON public.%I FOR INSERT
        WITH CHECK (company_id = public.current_company_id() OR public.is_superadmin());$f$, t, t);

      EXECUTE format('DROP POLICY IF EXISTS "%s_update" ON public.%I;', t, t);
      EXECUTE format($f$CREATE POLICY "%s_update" ON public.%I FOR UPDATE
        USING (company_id = public.current_company_id() OR public.is_superadmin());$f$, t, t);

      EXECUTE format('DROP POLICY IF EXISTS "%s_delete" ON public.%I;', t, t);
      EXECUTE format($f$CREATE POLICY "%s_delete" ON public.%I FOR DELETE
        USING (company_id = public.current_company_id() OR public.is_superadmin());$f$, t, t);
    END IF;
  END LOOP;
END $$;

-- ════════════════════════════════════════════════════════════
-- 4. CONTROL DE LÍMITE DE USUARIOS POR EMPRESA
--    Trigger que impide agregar más usuarios 'Activo' que max_usuarios.
--    El superadmin no cuenta y no queda limitado.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.enforce_user_limit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limit int;
  v_count int;
BEGIN
  -- Solo aplica a usuarios asignados a una empresa y en estado Activo.
  IF NEW.company_id IS NULL OR NEW.role = 'superadmin' THEN
    RETURN NEW;
  END IF;

  SELECT max_usuarios INTO v_limit FROM public.companies WHERE id = NEW.company_id;
  IF v_limit IS NULL THEN
    RETURN NEW;  -- sin límite definido
  END IF;

  SELECT count(*) INTO v_count
    FROM public.company_users
   WHERE company_id = NEW.company_id
     AND role <> 'superadmin'
     AND status = 'Activo'
     AND auth_id IS DISTINCT FROM NEW.auth_id;  -- no contar la propia fila en UPDATE

  IF (NEW.status = 'Activo') AND (v_count + 1 > v_limit) THEN
    RAISE EXCEPTION 'La empresa alcanzó su límite de % usuarios activos. Aumenta el plan (max_usuarios) para agregar más.', v_limit;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS company_users_user_limit ON public.company_users;
CREATE TRIGGER company_users_user_limit
  BEFORE INSERT OR UPDATE ON public.company_users
  FOR EACH ROW EXECUTE FUNCTION public.enforce_user_limit();

-- ════════════════════════════════════════════════════════════
-- 5. NOTA DE VERIFICACIÓN (leer antes de dar por bueno el deploy)
--    Después de aplicar esta migración, inicia sesión como SUPERADMIN
--    y confirma que sigues viendo las empresas y sus datos.
--    Un usuario Activo con empresa debe ver SOLO su empresa.
--    Un usuario SIN empresa (p. ej. recién registrado) NO debe ver datos
--    de módulos (antes veía todo: ese era el hueco que cerramos).
-- ════════════════════════════════════════════════════════════
