-- ============================================================
-- SUMA ERP — Migración 029: Novedades de personal (antes "Incapacidades")
-- ------------------------------------------------------------
-- El módulo pasa de solo "incapacidades" a NOVEDADES de personal, con los
-- tipos de la ley colombiana vigente (parametrizables, NO hardcode):
--   incapacidad enfermedad general, incapacidad laboral (ARL),
--   licencia de maternidad, licencia de paternidad, licencia de luto,
--   licencia no remunerada, licencia remunerada, calamidad doméstica, otra.
--
-- Días legales por tipo: viven en una tabla de parámetros editable por el
-- superadmin (novedad_params), por año. Valores de referencia Colombia 2026
-- como semilla (el superadmin los ajusta cuando cambie la ley):
--   maternidad 126 días, paternidad 14 días, luto 5 días hábiles.
--   Las incapacidades (EG/laboral) toman los días del certificado médico.
--
-- La tabla incapacities ya existe (022) con kind/date_from/date_to/days/
-- file_url. Aquí ampliamos el catálogo de 'kind' (es text, no enum, así que
-- no requiere ALTER TYPE) y agregamos la tabla de parámetros.
-- Idempotente y aditivo.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. PARÁMETROS DE NOVEDADES (días legales por tipo, por año)
--    company_id NULL = valores base globales. El superadmin los edita.
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.novedad_params (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    uuid REFERENCES public.companies(id) ON DELETE CASCADE,  -- NULL = global
  year          int  NOT NULL,
  kind          text NOT NULL,          -- coincide con incapacities.kind
  label         text NOT NULL,          -- nombre visible
  default_days  int,                    -- días legales por defecto (NULL = según certificado)
  day_basis     text NOT NULL DEFAULT 'calendario',  -- 'calendario' | 'habiles'
  paid_by       text NOT NULL DEFAULT 'empleador',   -- 'eps' | 'arl' | 'empleador' | 'no_remunerada'
  requires_file boolean NOT NULL DEFAULT true,       -- exige soporte (PDF)
  active        boolean NOT NULL DEFAULT true,
  sort_order    int NOT NULL DEFAULT 100,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, year, kind)
);

ALTER TABLE public.novedad_params ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "novedad_params_select" ON public.novedad_params;
CREATE POLICY "novedad_params_select" ON public.novedad_params FOR SELECT
  USING (company_id IS NULL OR company_id = public.current_company_id() OR public.is_superadmin());
DROP POLICY IF EXISTS "novedad_params_write" ON public.novedad_params;
CREATE POLICY "novedad_params_write" ON public.novedad_params FOR ALL
  USING ((company_id = public.current_company_id() AND public.is_company_admin()) OR public.is_superadmin())
  WITH CHECK ((company_id = public.current_company_id() AND public.is_company_admin()) OR public.is_superadmin());

-- Semilla global 2026 (Colombia). Editable por el superadmin.
-- paternidad 14 días calendario (2 semanas, Ley 2114/2021),
-- maternidad 126 días calendario (18 semanas, Ley 1822/2017),
-- luto 5 días hábiles, incapacidades según certificado (default_days NULL).
INSERT INTO public.novedad_params (company_id, year, kind, label, default_days, day_basis, paid_by, requires_file, sort_order) VALUES
  (NULL, 2026, 'enfermedad_general',    'Incapacidad por enfermedad general', NULL, 'calendario', 'eps',           true, 10),
  (NULL, 2026, 'laboral',               'Incapacidad laboral (ARL)',          NULL, 'calendario', 'arl',           true, 20),
  (NULL, 2026, 'maternidad',            'Licencia de maternidad',             126,  'calendario', 'eps',           true, 30),
  (NULL, 2026, 'paternidad',            'Licencia de paternidad',             14,   'calendario', 'eps',           true, 40),
  (NULL, 2026, 'luto',                  'Licencia de luto',                   5,    'habiles',    'empleador',     true, 50),
  (NULL, 2026, 'licencia_remunerada',   'Licencia remunerada',                NULL, 'calendario', 'empleador',     true, 60),
  (NULL, 2026, 'licencia_no_remunerada','Licencia no remunerada',             NULL, 'calendario', 'no_remunerada', false, 70),
  (NULL, 2026, 'calamidad',             'Calamidad doméstica',                NULL, 'calendario', 'empleador',     false, 80),
  (NULL, 2026, 'otra',                  'Otra novedad',                       NULL, 'calendario', 'empleador',     false, 99)
ON CONFLICT (company_id, year, kind) DO NOTHING;

-- ════════════════════════════════════════════════════════════
-- 2. CAMPOS NUEVOS EN incapacities (la tabla de "novedades")
--    Un título opcional y created_by. 'kind' ya es text (admite los nuevos).
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.incapacities
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS day_basis  text DEFAULT 'calendario';

-- ════════════════════════════════════════════════════════════
-- 3. PARÁMETROS DE NOVEDADES EFECTIVOS (empresa > global) para un año.
--    Devuelve el catálogo activo que la UI usa para poblar el tipo y
--    calcular días por defecto.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.novedad_params_effective(p_company uuid, p_year int)
RETURNS TABLE (
  kind text, label text, default_days int, day_basis text,
  paid_by text, requires_file boolean, sort_order int
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  -- Para cada kind, prioriza la fila de la empresa sobre la global.
  SELECT DISTINCT ON (kind)
    kind, label, default_days, day_basis, paid_by, requires_file, sort_order
  FROM public.novedad_params
  WHERE (company_id = p_company OR company_id IS NULL)
    AND year = p_year AND active = true
  ORDER BY kind, company_id NULLS LAST;
$$;

GRANT EXECUTE ON FUNCTION public.novedad_params_effective(uuid, int) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 4. CÁLCULO DE DÍAS HÁBILES (para luto y licencias en días hábiles)
--    Cuenta días de lunes a viernes entre dos fechas (sin festivos; los
--    festivos se pueden refinar luego con una tabla de festivos).
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.business_days(p_from date, p_to date)
RETURNS int
LANGUAGE sql IMMUTABLE AS $$
  SELECT COUNT(*)::int
  FROM generate_series(p_from, p_to, interval '1 day') d
  WHERE EXTRACT(ISODOW FROM d) < 6;  -- 1..5 = lun..vie
$$;

GRANT EXECUTE ON FUNCTION public.business_days(date, date) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 5. STORAGE: bucket para soportes de novedades (PDF/imágenes)
--    Privado. Cada empresa guarda sus archivos bajo una carpeta con su
--    company_id; las policies limitan acceso a la empresa dueña o superadmin.
-- ════════════════════════════════════════════════════════════
INSERT INTO storage.buckets (id, name, public)
VALUES ('novedades', 'novedades', false)
ON CONFLICT (id) DO NOTHING;

-- Lectura: usuarios de la empresa dueña (primer segmento del path = company_id)
-- o superadmin.
DROP POLICY IF EXISTS "novedades_read" ON storage.objects;
CREATE POLICY "novedades_read" ON storage.objects FOR SELECT
  USING (
    bucket_id = 'novedades'
    AND (
      public.is_superadmin()
      OR (split_part(name, '/', 1) = public.current_company_id()::text)
    )
  );

-- Subir: igual que lectura, pero con permiso de edición.
DROP POLICY IF EXISTS "novedades_insert" ON storage.objects;
CREATE POLICY "novedades_insert" ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'novedades'
    AND (
      public.is_superadmin()
      OR (split_part(name, '/', 1) = public.current_company_id()::text)
    )
  );

DROP POLICY IF EXISTS "novedades_delete" ON storage.objects;
CREATE POLICY "novedades_delete" ON storage.objects FOR DELETE
  USING (
    bucket_id = 'novedades'
    AND (
      public.is_superadmin()
      OR (split_part(name, '/', 1) = public.current_company_id()::text)
    )
  );
