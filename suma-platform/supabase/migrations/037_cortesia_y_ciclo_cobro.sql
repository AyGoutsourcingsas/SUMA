-- ============================================================
-- SUMA ERP — Migración 037: Empresas de cortesía + ciclo de cobro automático
-- ------------------------------------------------------------
-- 1) Flag `is_courtesy` en subscriptions: empresas exentas de cobro
--    (Melté y Alma Raíz, para simulación). No se les generan mensualidades
--    ni se suspenden por falta de pago. Pero SÍ se puede "simular pago".
-- 2) `generate_billings` salta las empresas de cortesía.
-- 3) `simulate_payment`: marca un cobro como pagado sin pasar por Wompi
--    (para probar el workflow completo de punta a punta).
-- 4) `ops_tasks`: columnas `action_url` (a dónde ir al hacer clic) y
--    `company_id` (empresa asociada a la tarea).
-- 5) `ensure_billing_tasks`: crea tareas "Generar cobro de <empresa>" 3 días
--    antes del corte de cada empresa (no cortesía), con enlace a la empresa.
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. Flag de cortesía
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS is_courtesy boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.subscriptions.is_courtesy IS
  'Empresa de cortesía: exenta de cobros y de suspensión por mora. Para simulación.';

-- Setter (solo superadmin) para marcar/desmarcar cortesía.
CREATE OR REPLACE FUNCTION public.set_courtesy(p_company uuid, p_value boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede cambiar la cortesía.';
  END IF;
  UPDATE public.subscriptions SET is_courtesy = p_value WHERE company_id = p_company;
END $$;

GRANT EXECUTE ON FUNCTION public.set_courtesy(uuid, boolean) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 2. generate_billings salta empresas de cortesía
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
    -- Saltar empresas de cortesía (exentas de cobro).
    IF EXISTS (
      SELECT 1 FROM public.subscriptions s
      WHERE s.company_id = v_company.id AND s.is_courtesy = true
    ) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    -- ¿ya existe cobro del periodo para esta empresa?
    IF EXISTS (SELECT 1 FROM public.billings WHERE company_id = v_company.id AND period = p_period) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    v_total := 0;
    INSERT INTO public.billings (company_id, period, total, status, due_date)
      VALUES (v_company.id, p_period, 0, 'por_cobrar', (p_period || '-10')::date)
      RETURNING id INTO v_billing_id;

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
-- 3. simulate_payment: marcar un cobro como pagado sin Wompi (simulación)
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.simulate_payment(p_billing uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_superadmin() THEN
    RAISE EXCEPTION 'Solo el superadmin puede simular pagos.';
  END IF;
  UPDATE public.billings
     SET status = 'pagado', paid_at = now(),
         note = COALESCE(note, '') ||
                CASE WHEN COALESCE(note, '') = '' THEN '' ELSE ' | ' END ||
                'Pago simulado (sin Wompi)'
   WHERE id = p_billing;
END $$;

GRANT EXECUTE ON FUNCTION public.simulate_payment(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 4. ops_tasks: enlace de acción + empresa asociada
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.ops_tasks
  ADD COLUMN IF NOT EXISTS action_url text,
  ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL;

-- Darle enlace a las tareas automáticas ya existentes (SMLV → Nómina,
-- cobros del mes → consola de empresas), si aún no lo tienen.
UPDATE public.ops_tasks
   SET action_url = '/portal/modulos/nomina'
 WHERE source = 'auto' AND title LIKE 'Actualizar SMLV%' AND action_url IS NULL;

UPDATE public.ops_tasks
   SET action_url = '/ops'
 WHERE source = 'auto' AND title LIKE 'Generar cobros del mes%' AND action_url IS NULL;

-- ════════════════════════════════════════════════════════════
-- 5. ensure_billing_tasks: tarea "Generar cobro de <empresa>" 3 días antes
--    del corte de cada empresa (no cortesía). Enlace directo a la empresa.
--    Idempotente: una tarea por empresa y periodo.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.ensure_billing_tasks()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company record;
  v_period text := to_char(CURRENT_DATE, 'YYYY-MM');
  v_cycle jsonb;
  v_cutoff date;
  v_lead_task date;   -- 3 días antes del corte: cuando aparece la tarea
  v_title text;
BEGIN
  IF NOT public.is_superadmin() THEN RETURN; END IF;

  FOR v_company IN
    SELECT c.id, c.name
      FROM public.companies c
      JOIN public.subscriptions s ON s.company_id = c.id
     WHERE COALESCE(s.is_courtesy, false) = false
       AND s.status IN ('activa','en_mora','pausada')
  LOOP
    v_cycle := public.billing_cycle_for(v_company.id, v_period);
    v_cutoff := (v_cycle->>'cutoff_date')::date;
    v_lead_task := v_cutoff - 3;   -- 3 días antes del corte

    -- Solo crear la tarea cuando ya estamos dentro de los 3 días previos
    -- (o después) al corte, y no exista aún para esta empresa y periodo.
    IF CURRENT_DATE >= v_lead_task THEN
      v_title := 'Generar cobro de ' || v_company.name || ' (' || v_period || ')';
      IF NOT EXISTS (
        SELECT 1 FROM public.ops_tasks
         WHERE source = 'auto' AND company_id = v_company.id AND title = v_title
      ) THEN
        INSERT INTO public.ops_tasks (title, detail, status, priority, source, company_id, action_url, due_date)
        VALUES (v_title,
                'El corte de esta empresa es el ' || to_char(v_cutoff, 'DD/MM') ||
                '. Genera su cuenta de cobro; la cuenta debe salir al día siguiente del corte.',
                'pendiente', 'alta', 'auto', v_company.id,
                '/ops?empresa=' || v_company.id, v_cutoff);
      END IF;
    END IF;
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.ensure_billing_tasks() TO authenticated;
