-- ============================================================
-- SUMA ERP — Migración 030: Suscripciones, autopago (Wompi) y recordatorios
-- ------------------------------------------------------------
-- Modelo de cobro recurrente del SaaS, con Wompi (Bancolombia):
--   - subscriptions: una por empresa. Ciclo (mensual/anual), fechas de
--     corte y de pago, estado, y la "fuente de pago" tokenizada de Wompi
--     (wompi_payment_source_id) para el débito automático (autopay).
--   - Regla de fechas (configurable por empresa):
--       period_start / period_end = mes que se cobra (ej. 1–31 dic).
--       cutoff_date  = fin del periodo (ej. 31 dic).
--       pay_window: desde pay_from hasta pay_to del mes siguiente
--                   (ej. 25–28), cuando se intenta el autopago.
--   - payment_attempts: auditoría de cada intento de cobro (Wompi).
--   - billing_reminders: recordatorios enviados (para no duplicar).
--
-- Seguridad: la tarjeta NUNCA se guarda; solo el token de Wompi
-- (payment_source_id). Las llamadas a Wompi van por Netlify Functions
-- con la llave privada (servidor). El autopago requiere que el cliente
-- lo AUTORICE explícitamente (autopay_enabled + autorización registrada),
-- conforme a la normativa de débito automático.
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. Campos de ciclo en billings (fechas de corte y periodo)
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.billings
  ADD COLUMN IF NOT EXISTS period_start date,
  ADD COLUMN IF NOT EXISTS period_end   date,
  ADD COLUMN IF NOT EXISTS cutoff_date  date,          -- fecha de corte
  ADD COLUMN IF NOT EXISTS pay_from     date,          -- inicio ventana de pago
  ADD COLUMN IF NOT EXISTS pay_to       date,          -- fin ventana de pago
  ADD COLUMN IF NOT EXISTS wompi_transaction_id text,  -- última transacción Wompi
  ADD COLUMN IF NOT EXISTS attempts     int NOT NULL DEFAULT 0;

-- ════════════════════════════════════════════════════════════
-- 2. SUSCRIPCIONES
-- ════════════════════════════════════════════════════════════
DO $$ BEGIN
  CREATE TYPE subscription_status AS ENUM ('activa', 'en_mora', 'cancelada', 'pausada');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id              uuid NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE CASCADE,
  cycle                   text NOT NULL DEFAULT 'mensual',     -- 'mensual' | 'anual'
  status                  subscription_status NOT NULL DEFAULT 'activa',
  -- Ventana de pago del mes (días): por defecto 25 a 28 (configurable).
  pay_from_day            int NOT NULL DEFAULT 25,
  pay_to_day              int NOT NULL DEFAULT 28,
  -- Autopago (débito automático) — requiere autorización del cliente.
  autopay_enabled         boolean NOT NULL DEFAULT false,
  autopay_authorized_at   timestamptz,                         -- cuándo autorizó
  autopay_authorized_by   uuid,                                -- quién autorizó (auth.uid)
  -- Token de Wompi (fuente de pago tokenizada). NUNCA la tarjeta en claro.
  wompi_payment_source_id text,
  wompi_card_brand        text,                                -- 'VISA', 'MASTERCARD'
  wompi_card_last_four    text,                                -- últimos 4 (para mostrar)
  retry_count             int NOT NULL DEFAULT 0,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS subscriptions_updated_at ON public.subscriptions;
CREATE TRIGGER subscriptions_updated_at BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
-- Cada empresa ve/gestiona SU suscripción (admin); el superadmin ve todo.
DROP POLICY IF EXISTS "subscriptions_select" ON public.subscriptions;
CREATE POLICY "subscriptions_select" ON public.subscriptions FOR SELECT
  USING (company_id = public.current_company_id() OR public.is_superadmin());
DROP POLICY IF EXISTS "subscriptions_write" ON public.subscriptions;
CREATE POLICY "subscriptions_write" ON public.subscriptions FOR ALL
  USING ((company_id = public.current_company_id() AND public.is_company_admin()) OR public.is_superadmin())
  WITH CHECK ((company_id = public.current_company_id() AND public.is_company_admin()) OR public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 3. INTENTOS DE PAGO (auditoría)
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.payment_attempts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  billing_id     uuid REFERENCES public.billings(id) ON DELETE SET NULL,
  kind           text NOT NULL DEFAULT 'autopago',    -- 'autopago' | 'manual'
  amount         numeric NOT NULL DEFAULT 0,
  wompi_transaction_id text,
  result         text NOT NULL DEFAULT 'pendiente',   -- 'aprobado'|'rechazado'|'pendiente'|'error'
  detail         text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_attempts_idx ON public.payment_attempts (company_id, created_at);

ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "payment_attempts_select" ON public.payment_attempts;
CREATE POLICY "payment_attempts_select" ON public.payment_attempts FOR SELECT
  USING (company_id = public.current_company_id() OR public.is_superadmin());
-- Escritura solo desde el servidor (service_role ignora RLS); superadmin también.
DROP POLICY IF EXISTS "payment_attempts_write" ON public.payment_attempts;
CREATE POLICY "payment_attempts_write" ON public.payment_attempts FOR ALL
  USING (public.is_superadmin()) WITH CHECK (public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 4. RECORDATORIOS ENVIADOS (para no duplicar por día)
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.billing_reminders (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_id  uuid NOT NULL REFERENCES public.billings(id) ON DELETE CASCADE,
  company_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  sent_on     date NOT NULL DEFAULT CURRENT_DATE,
  channel     text NOT NULL DEFAULT 'email',
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (billing_id, sent_on)
);
ALTER TABLE public.billing_reminders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "billing_reminders_all" ON public.billing_reminders;
CREATE POLICY "billing_reminders_all" ON public.billing_reminders FOR ALL
  USING (public.is_superadmin()) WITH CHECK (public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 5. Asegurar una suscripción por empresa (default mensual).
--    Las empresas existentes quedan con suscripción 'activa' sin autopago.
-- ════════════════════════════════════════════════════════════
INSERT INTO public.subscriptions (company_id, cycle, status)
SELECT c.id, 'mensual', 'activa'
FROM public.companies c
WHERE NOT EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.company_id = c.id)
ON CONFLICT (company_id) DO NOTHING;

-- Crear la suscripción al crear la empresa (si se crea por la RPC).
CREATE OR REPLACE FUNCTION public.ensure_subscription(p_company uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.subscriptions (company_id, cycle, status)
  VALUES (p_company, 'mensual', 'activa')
  ON CONFLICT (company_id) DO NOTHING;
$$;
GRANT EXECUTE ON FUNCTION public.ensure_subscription(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 6. FECHAS DE CICLO para un billing al generarlo.
--    period = 'YYYY-MM'. cutoff = fin de ese mes. pay_from/pay_to = días
--    de la ventana de pago en el MES SIGUIENTE (default 25–28).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.fill_billing_cycle(p_billing uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rec record;
  v_start date; v_end date; v_cutoff date; v_payfrom date; v_payto date;
  v_from_day int; v_to_day int;
BEGIN
  SELECT b.*, s.pay_from_day, s.pay_to_day
    INTO v_rec
  FROM public.billings b
  LEFT JOIN public.subscriptions s ON s.company_id = b.company_id
  WHERE b.id = p_billing;
  IF NOT FOUND THEN RETURN; END IF;

  v_from_day := COALESCE(v_rec.pay_from_day, 25);
  v_to_day   := COALESCE(v_rec.pay_to_day, 28);

  v_start  := (v_rec.period || '-01')::date;
  v_end    := (date_trunc('month', v_start) + interval '1 month - 1 day')::date;
  v_cutoff := v_end;
  -- ventana de pago en el mes siguiente
  v_payfrom := (date_trunc('month', v_start) + interval '1 month')::date + (v_from_day - 1);
  v_payto   := (date_trunc('month', v_start) + interval '1 month')::date + (v_to_day - 1);

  UPDATE public.billings
     SET period_start = v_start, period_end = v_end,
         cutoff_date = v_cutoff, pay_from = v_payfrom, pay_to = v_payto,
         due_date = COALESCE(due_date, v_payto)
   WHERE id = p_billing;
END $$;
GRANT EXECUTE ON FUNCTION public.fill_billing_cycle(uuid) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 7. Rellenar el ciclo de los cobros ya existentes que no lo tengan.
-- ════════════════════════════════════════════════════════════
DO $$
DECLARE b record;
BEGIN
  FOR b IN SELECT id FROM public.billings WHERE cutoff_date IS NULL LOOP
    PERFORM public.fill_billing_cycle(b.id);
  END LOOP;
END $$;

-- ════════════════════════════════════════════════════════════
-- 8. Cobros candidatos a AUTOPAGO para una fecha dada (lo usa el cron).
--    Devuelve cobros 'por_cobrar'/'vencido' de empresas con autopago
--    autorizado y token de Wompi, cuya ventana de pago incluye la fecha.
--    SECURITY DEFINER: la Netlify Function (service_role) igual lo salta,
--    pero esto permite exponerlo de forma controlada.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.billings_due_for_autopay(p_date date)
RETURNS TABLE (
  billing_id uuid, company_id uuid, total numeric,
  payment_source_id text, attempts int
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, b.company_id, b.total, s.wompi_payment_source_id, b.attempts
  FROM public.billings b
  JOIN public.subscriptions s ON s.company_id = b.company_id
  WHERE b.status IN ('por_cobrar','vencido')
    AND b.total > 0
    AND s.autopay_enabled = true
    AND s.status = 'activa'
    AND s.wompi_payment_source_id IS NOT NULL
    AND p_date BETWEEN COALESCE(b.pay_from, b.cutoff_date) AND COALESCE(b.pay_to, b.due_date)
    AND b.attempts < 4;   -- máx 4 intentos
$$;
GRANT EXECUTE ON FUNCTION public.billings_due_for_autopay(date) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 9. Cobros que requieren RECORDATORIO en una fecha (ventana de pago,
--    aún no pagados, no recordados hoy).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.billings_need_reminder(p_date date)
RETURNS TABLE (billing_id uuid, company_id uuid, total numeric, pay_to date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, b.company_id, b.total, b.pay_to
  FROM public.billings b
  WHERE b.status IN ('por_cobrar','vencido')
    AND b.total > 0
    AND p_date BETWEEN COALESCE(b.cutoff_date, b.pay_from) AND COALESCE(b.pay_to, b.due_date)
    AND NOT EXISTS (
      SELECT 1 FROM public.billing_reminders r
      WHERE r.billing_id = b.id AND r.sent_on = p_date
    );
$$;
GRANT EXECUTE ON FUNCTION public.billings_need_reminder(date) TO authenticated;
