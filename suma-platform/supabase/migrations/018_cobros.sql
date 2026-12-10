-- ============================================================
-- SUMA ERP — Migración 018: Módulo COBROS (facturación del SaaS)
-- ------------------------------------------------------------
-- Cómo SUMA (superadmin/Kaizen) le cobra la mensualidad a sus
-- empresas clientes. Estilo kaizen (el SaaS cobrándose a sí mismo):
--   - module_prices: precio por módulo (global). Alimenta la landing.
--   - billings: cobro mensual por empresa (mensualidad).
--   - billing_items: detalle del cobro (módulos + cargos extra,
--     p. ej. afiliaciones a seguridad social que vienen de RRHH).
--
-- Solo el superadmin gestiona precios y cobros. Cada empresa puede
-- VER sus propios cobros (para saber qué debe). Idempotente.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. PRECIO POR MÓDULO (global, lo fija el superadmin)
--    Se refleja en la landing y se usa para generar los cobros.
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.module_prices (
  module_id      text PRIMARY KEY,                 -- 'costos','inventarios','ventas','rrhh','nomina','tareas','productividad'
  name           text NOT NULL,
  price_monthly  numeric NOT NULL DEFAULT 0,
  price_annual   numeric,                           -- opcional (precio anual con descuento)
  is_active      boolean NOT NULL DEFAULT true,     -- si se ofrece actualmente
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Semilla con los módulos actuales (precios de arranque, editables luego).
INSERT INTO public.module_prices (module_id, name, price_monthly) VALUES
  ('costos',        'Costos',         69000),
  ('inventarios',   'Inventario',     69000),
  ('ventas',        'Ventas',         69000),
  ('rrhh',          'RRHH',           89000),
  ('nomina',        'Nómina',         79000),
  ('tareas',        'Tareas',         49000),
  ('productividad', 'Productividad',  69000)
ON CONFLICT (module_id) DO NOTHING;

ALTER TABLE public.module_prices ENABLE ROW LEVEL SECURITY;
-- Lectura: cualquiera autenticado (la landing/portal muestra precios).
DROP POLICY IF EXISTS "module_prices_select" ON public.module_prices;
CREATE POLICY "module_prices_select" ON public.module_prices FOR SELECT
  USING (true);
-- Escritura: solo superadmin.
DROP POLICY IF EXISTS "module_prices_write" ON public.module_prices;
CREATE POLICY "module_prices_write" ON public.module_prices FOR ALL
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 2. COBROS (mensualidades por empresa)
-- ════════════════════════════════════════════════════════════
DO $$ BEGIN
  CREATE TYPE billing_status AS ENUM ('por_cobrar', 'pagado', 'vencido', 'anulado');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.billings (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period      text NOT NULL,                        -- 'YYYY-MM' (mes que se cobra)
  total       numeric NOT NULL DEFAULT 0,
  status      billing_status NOT NULL DEFAULT 'por_cobrar',
  due_date    date,
  paid_at     timestamptz,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, period)
);
CREATE INDEX IF NOT EXISTS billings_company_idx ON public.billings (company_id, period);
CREATE INDEX IF NOT EXISTS billings_status_idx  ON public.billings (status);

CREATE TABLE IF NOT EXISTS public.billing_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_id  uuid NOT NULL REFERENCES public.billings(id) ON DELETE CASCADE,
  kind        text NOT NULL DEFAULT 'modulo',       -- 'modulo' | 'extra' (ej. afiliación SS)
  module_id   text,                                  -- si kind='modulo'
  description text NOT NULL,
  qty         numeric NOT NULL DEFAULT 1,
  unit_price  numeric NOT NULL DEFAULT 0,
  amount      numeric NOT NULL DEFAULT 0,            -- qty * unit_price
  source_type text,                                  -- 'rrhh_afiliacion', etc. (trazabilidad)
  source_id   uuid,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS billing_items_billing_idx ON public.billing_items (billing_id);

-- ── RLS ──
ALTER TABLE public.billings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_items ENABLE ROW LEVEL SECURITY;

-- Cada empresa ve SUS cobros; el superadmin ve y gestiona todo.
DROP POLICY IF EXISTS "billings_select" ON public.billings;
CREATE POLICY "billings_select" ON public.billings FOR SELECT
  USING (company_id = public.current_company_id() OR public.is_superadmin());
DROP POLICY IF EXISTS "billings_write" ON public.billings;
CREATE POLICY "billings_write" ON public.billings FOR ALL
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

-- Los items siguen al cobro padre.
DROP POLICY IF EXISTS "billing_items_select" ON public.billing_items;
CREATE POLICY "billing_items_select" ON public.billing_items FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.billings b WHERE b.id = billing_id
      AND (b.company_id = public.current_company_id() OR public.is_superadmin())
  ));
DROP POLICY IF EXISTS "billing_items_write" ON public.billing_items;
CREATE POLICY "billing_items_write" ON public.billing_items FOR ALL
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 3. GENERAR COBROS DEL MES (RPC, solo superadmin)
--    Crea un cobro por cada empresa con módulos activos, sumando
--    el precio de cada módulo. Idempotente por (company, period):
--    si ya existe el cobro del periodo, no lo duplica.
--    Los cargos extra (afiliaciones) se agregan aparte (ver RRHH).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.generate_billings(p_period text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company record;
  v_mod record;
  v_billing_id uuid;
  v_total numeric;
  v_created int := 0;
  v_skipped int := 0;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede generar cobros.';
  END IF;
  IF p_period !~ '^\d{4}-\d{2}$' THEN
    RAISE EXCEPTION 'Periodo invalido; use YYYY-MM.';
  END IF;

  FOR v_company IN SELECT id FROM public.companies LOOP
    -- ¿ya existe cobro del periodo para esta empresa?
    IF EXISTS (SELECT 1 FROM public.billings WHERE company_id = v_company.id AND period = p_period) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    v_total := 0;
    -- crear cobro vacío
    INSERT INTO public.billings (company_id, period, total, status, due_date)
      VALUES (v_company.id, p_period, 0, 'por_cobrar', (p_period || '-10')::date)
      RETURNING id INTO v_billing_id;

    -- una línea por módulo activo/en prueba, con su precio
    FOR v_mod IN
      SELECT cm.module_id, COALESCE(mp.name, cm.name, cm.module_id) AS name,
             COALESCE(mp.price_monthly, 0) AS price
        FROM public.company_modules cm
        LEFT JOIN public.module_prices mp ON mp.module_id = cm.module_id
       WHERE cm.company_id = v_company.id
         AND cm.status IN ('activo','en_prueba')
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
-- 4. AGREGAR UN CARGO EXTRA A UN COBRO (RPC, solo superadmin)
--    Lo usa RRHH para las afiliaciones a seguridad social del mes.
--    Recalcula el total del cobro.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.add_billing_extra(
  p_company uuid, p_period text, p_description text, p_amount numeric,
  p_source_type text DEFAULT NULL, p_source_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_billing_id uuid;
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede agregar cargos.';
  END IF;

  SELECT id INTO v_billing_id FROM public.billings WHERE company_id = p_company AND period = p_period;
  IF v_billing_id IS NULL THEN
    INSERT INTO public.billings (company_id, period, total, status, due_date)
      VALUES (p_company, p_period, 0, 'por_cobrar', (p_period || '-10')::date)
      RETURNING id INTO v_billing_id;
  END IF;

  INSERT INTO public.billing_items (billing_id, kind, description, qty, unit_price, amount, source_type, source_id)
    VALUES (v_billing_id, 'extra', p_description, 1, p_amount, p_amount, p_source_type, p_source_id);

  UPDATE public.billings
     SET total = (SELECT COALESCE(SUM(amount),0) FROM public.billing_items WHERE billing_id = v_billing_id)
   WHERE id = v_billing_id;

  RETURN v_billing_id;
END $$;

GRANT EXECUTE ON FUNCTION public.add_billing_extra(uuid, text, text, numeric, text, uuid) TO authenticated;
