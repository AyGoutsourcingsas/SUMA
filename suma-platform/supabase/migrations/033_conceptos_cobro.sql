-- ============================================================
-- SUMA ERP — Migración 033: Conceptos de cobro editables (tarifas)
-- ------------------------------------------------------------
-- Catálogo de conceptos que el superadmin puede cobrar como "extra"
-- (afiliaciones, contratos, entrevistas, reconexión, etc.), con un precio
-- base editable. En el cobro extra se elige el concepto y la cantidad, y el
-- valor = precio × cantidad. El superadmin administra estos conceptos y sus
-- precios desde la consola (igual que los precios de módulos).
-- Idempotente y aditivo.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.charge_concepts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,          -- 'Afiliación seguridad social'
  unit_price  numeric NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  sort_order  int NOT NULL DEFAULT 100,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS charge_concepts_updated_at ON public.charge_concepts;
CREATE TRIGGER charge_concepts_updated_at BEFORE UPDATE ON public.charge_concepts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.charge_concepts ENABLE ROW LEVEL SECURITY;
-- Lectura: cualquier autenticado (para poblar la lista en el cobro extra).
DROP POLICY IF EXISTS "charge_concepts_select" ON public.charge_concepts;
CREATE POLICY "charge_concepts_select" ON public.charge_concepts FOR SELECT
  USING (true);
-- Escritura: solo superadmin.
DROP POLICY IF EXISTS "charge_concepts_write" ON public.charge_concepts;
CREATE POLICY "charge_concepts_write" ON public.charge_concepts FOR ALL
  USING (public.is_superadmin())
  WITH CHECK (public.is_superadmin());

-- Semilla de conceptos de arranque (precios editables luego por el superadmin).
INSERT INTO public.charge_concepts (name, unit_price, sort_order) VALUES
  ('Afiliación a seguridad social', 0, 10),
  ('Elaboración de contrato',       0, 20),
  ('Proceso de entrevista',         0, 30),
  ('Reconexión del servicio',       0, 40),
  ('Otro concepto',                 0, 99)
ON CONFLICT DO NOTHING;

-- ════════════════════════════════════════════════════════════
-- Asegurar que TODAS las empresas tengan suscripción (por si alguna quedó
-- sin fila; el panel la necesita para suspender/reactivar).
-- ════════════════════════════════════════════════════════════
INSERT INTO public.subscriptions (company_id, cycle, status)
SELECT c.id, 'mensual', 'activa'
FROM public.companies c
WHERE NOT EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.company_id = c.id)
ON CONFLICT (company_id) DO NOTHING;
