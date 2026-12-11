-- ============================================================
-- SUMA ERP — Migración 031: Ajustes de la consola (NIT editable, eliminar
--            usuario, suscripción: suspender/reactivar, días de gracia,
--            cobros extra, próximo pago)
-- ------------------------------------------------------------
-- Cambios pedidos tras la revisión de la consola:
--   1. admin_update_company: ahora permite editar el NIT (validando que no
--      choque con otra empresa).
--   2. admin_delete_user: eliminar un usuario (auth + company_users) — por RPC
--      segura; el borrado de auth.users lo hace la Netlify/CF function con
--      service_role (aquí solo validamos y limpiamos company_users).
--   3. subscriptions: 'dias_gracia' (default 5) para la suspensión automática
--      por falta de pago.
--   4. subscription_overview: último pago, próximo pago y monto aproximado.
--   5. add_billing_extra ya existe (018). Aquí: una RPC para que el superadmin
--      genere un cobro extra independiente o sumado al próximo mes, con envío.
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. NIT editable en admin_update_company (con validación de unicidad)
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_update_company(
  p_company uuid,
  p_name text DEFAULT NULL,
  p_commercial_name text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_plan text DEFAULT NULL,
  p_max_usuarios int DEFAULT NULL,
  p_max_usuarios_operativos int DEFAULT NULL,
  p_nit text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede editar empresas.';
  END IF;

  -- Si se pide cambiar el NIT, validar que no exista en OTRA empresa.
  IF p_nit IS NOT NULL AND trim(p_nit) <> '' THEN
    IF EXISTS (SELECT 1 FROM public.companies WHERE nit = trim(p_nit) AND id <> p_company) THEN
      RAISE EXCEPTION 'Ya existe otra empresa con el NIT %.', p_nit;
    END IF;
  END IF;

  UPDATE public.companies SET
    name            = COALESCE(NULLIF(trim(COALESCE(p_name,'')),''), name),
    nit             = CASE WHEN p_nit IS NULL OR trim(p_nit) = '' THEN nit ELSE trim(p_nit) END,
    commercial_name = CASE WHEN p_commercial_name IS NULL THEN commercial_name
                           ELSE NULLIF(trim(p_commercial_name),'') END,
    city            = CASE WHEN p_city IS NULL THEN city
                           ELSE NULLIF(trim(p_city),'') END,
    plan            = COALESCE(NULLIF(trim(COALESCE(p_plan,'')),''), plan),
    max_usuarios    = COALESCE(p_max_usuarios, max_usuarios),
    max_usuarios_operativos = COALESCE(p_max_usuarios_operativos, max_usuarios_operativos)
  WHERE id = p_company;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_update_company(uuid, text, text, text, text, int, int, text) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 2. Eliminar la fila de company_users de un usuario (parte en BD).
--    El borrado del auth.users se hace aparte con service_role (function).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.admin_unlink_user(p_auth_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede eliminar usuarios.';
  END IF;
  -- Desvincular de empleados (si tenía ficha) y borrar la membresía.
  UPDATE public.employees SET auth_id = NULL WHERE auth_id = p_auth_id;
  DELETE FROM public.company_users WHERE auth_id = p_auth_id;
END $$;

GRANT EXECUTE ON FUNCTION public.admin_unlink_user(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 3. Días de gracia para la suspensión automática por falta de pago.
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS dias_gracia int NOT NULL DEFAULT 5;

-- ════════════════════════════════════════════════════════════
-- 4. Resumen de suscripción: último pago, próximo pago y monto aproximado.
--    El monto aproximado = suma de precios de los módulos activos de la
--    empresa (module_prices). El próximo pago = ventana del mes siguiente.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.subscription_overview(p_company uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_last jsonb;
  v_next_amount numeric := 0;
  v_status text;
  v_autopay boolean;
  v_dias int;
  v_next_period text;
BEGIN
  IF NOT (public.is_superadmin() OR EXISTS (
    SELECT 1 FROM public.subscriptions s WHERE s.company_id = p_company AND p_company = public.current_company_id()
  )) THEN
    RAISE EXCEPTION 'No autorizado.';
  END IF;

  SELECT status, autopay_enabled, dias_gracia
    INTO v_status, v_autopay, v_dias
  FROM public.subscriptions WHERE company_id = p_company;

  -- Último cobro pagado.
  SELECT jsonb_build_object('period', period, 'total', total, 'paid_at', paid_at)
    INTO v_last
  FROM public.billings
  WHERE company_id = p_company AND status = 'pagado'
  ORDER BY period DESC LIMIT 1;

  -- Monto aproximado del próximo = módulos activos × precio.
  SELECT COALESCE(SUM(COALESCE(mp.price_monthly, 0)), 0)
    INTO v_next_amount
  FROM public.company_modules cm
  LEFT JOIN public.module_prices mp ON mp.module_id = cm.module_id
  WHERE cm.company_id = p_company AND cm.status IN ('activo','en_prueba');

  -- Próximo periodo = mes siguiente al actual (YYYY-MM).
  v_next_period := to_char((date_trunc('month', CURRENT_DATE) + interval '1 month'), 'YYYY-MM');

  RETURN jsonb_build_object(
    'status', v_status,
    'autopay', v_autopay,
    'dias_gracia', v_dias,
    'last_payment', v_last,
    'next_period', v_next_period,
    'next_amount_estimate', v_next_amount
  );
END $$;

GRANT EXECUTE ON FUNCTION public.subscription_overview(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 5. Cuenta de cobro EXTRA (afiliaciones, contratos, etc.)
--    Modo 'independiente': crea un billing aparte (periodo 'extra-YYYY-MM-DD')
--      que el cliente paga por separado.
--    Modo 'sumar': usa add_billing_extra para sumarlo al cobro del mes dado.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.create_extra_charge(
  p_company uuid,
  p_description text,
  p_amount numeric,
  p_mode text DEFAULT 'independiente',   -- 'independiente' | 'sumar'
  p_period text DEFAULT NULL              -- requerido si p_mode='sumar'
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_billing_id uuid; v_period text;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede generar cobros.';
  END IF;
  IF COALESCE(p_amount,0) <= 0 THEN
    RAISE EXCEPTION 'El valor del cobro debe ser mayor a 0.';
  END IF;

  IF p_mode = 'sumar' THEN
    v_period := COALESCE(p_period, to_char(CURRENT_DATE, 'YYYY-MM'));
    RETURN public.add_billing_extra(p_company, v_period, p_description, p_amount, 'cobro_extra', NULL);
  END IF;

  -- Independiente: billing propio con periodo marcado como extra.
  v_period := 'extra-' || to_char(CURRENT_DATE, 'YYYY-MM-DD') || '-' || substr(md5(random()::text), 1, 4);
  INSERT INTO public.billings (company_id, period, total, status, due_date, note)
    VALUES (p_company, v_period, p_amount, 'por_cobrar', CURRENT_DATE + 10, p_description)
    RETURNING id INTO v_billing_id;
  INSERT INTO public.billing_items (billing_id, kind, description, qty, unit_price, amount, source_type)
    VALUES (v_billing_id, 'extra', p_description, 1, p_amount, p_amount, 'cobro_extra');
  RETURN v_billing_id;
END $$;

GRANT EXECUTE ON FUNCTION public.create_extra_charge(uuid, text, numeric, text, text) TO authenticated;
