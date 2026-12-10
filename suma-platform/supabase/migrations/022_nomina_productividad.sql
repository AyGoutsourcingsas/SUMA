-- ============================================================
-- SUMA ERP — Migración 022: Productividad + Nómina (ley Colombia)
-- ------------------------------------------------------------
-- PRODUCTIVIDAD: fichaje (entrada/break/almuerzo/salida) -> horas
--   trabajadas; incapacidades que el admin aprueba.
-- NÓMINA: liquidación por empleado tomando horas e incapacidades,
--   con PARÁMETROS DE LEY CONFIGURABLES POR AÑO (SMLV, auxilio de
--   transporte, UVT, %, topes). El superadmin/empresa los actualiza
--   cada año desde la consola. Genera recibos (payslips).
--
-- Los empleados viven en public.employees (migración 020 de RRHH).
-- Si la empresa NO contrató RRHH, Nómina igual puede crear empleados ahí.
-- Idempotente.
-- ============================================================

-- Asegurar que employees exista aunque RRHH (020) no se haya aplicado.
CREATE TABLE IF NOT EXISTS public.employees (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  code         text,
  full_name    text NOT NULL,
  doc_id       text,
  position     text,
  area         text,
  contract_type text,
  start_date   date,
  base_salary  numeric,
  status       text NOT NULL DEFAULT 'activo',
  email        text,
  phone        text,
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, code)
);

-- Campos de nómina adicionales en employees (aditivo).
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS pay_frequency text DEFAULT 'mensual',   -- 'mensual' | 'quincenal'
  ADD COLUMN IF NOT EXISTS transport_aid boolean DEFAULT true,      -- recibe auxilio de transporte
  ADD COLUMN IF NOT EXISTS eps text,                                -- salud
  ADD COLUMN IF NOT EXISTS afp text,                                -- pensión
  ADD COLUMN IF NOT EXISTS arl_level int DEFAULT 1;                 -- nivel de riesgo ARL (1..5)

-- ════════════════════════════════════════════════════════════
-- 1. PARÁMETROS DE LEY POR AÑO (configurables en la consola)
--    El motor aplica las fórmulas; los VALORES viven aquí por año.
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.payroll_params (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id             uuid REFERENCES public.companies(id) ON DELETE CASCADE,  -- NULL = valores base globales
  year                   int NOT NULL,
  smmlv                  numeric NOT NULL DEFAULT 0,       -- salario mínimo mensual
  transport_aid_value    numeric NOT NULL DEFAULT 0,       -- auxilio de transporte mensual
  uvt                    numeric NOT NULL DEFAULT 0,       -- valor de la UVT
  -- Deducciones del trabajador
  health_employee_pct    numeric NOT NULL DEFAULT 0.04,    -- salud 4%
  pension_employee_pct   numeric NOT NULL DEFAULT 0.04,    -- pensión 4%
  -- Aportes del empleador
  health_employer_pct    numeric NOT NULL DEFAULT 0.085,   -- salud 8.5%
  pension_employer_pct   numeric NOT NULL DEFAULT 0.12,    -- pensión 12%
  -- Parafiscales
  sena_pct               numeric NOT NULL DEFAULT 0.02,
  icbf_pct               numeric NOT NULL DEFAULT 0.03,
  caja_pct               numeric NOT NULL DEFAULT 0.04,
  -- Prestaciones (provisiones)
  cesantias_pct          numeric NOT NULL DEFAULT 0.0833,  -- 1 mes de salario / año
  intereses_cesantias_pct numeric NOT NULL DEFAULT 0.12,   -- 12% anual sobre cesantías
  prima_pct              numeric NOT NULL DEFAULT 0.0833,
  vacaciones_pct         numeric NOT NULL DEFAULT 0.0417,  -- 15 días hábiles / año
  -- Recargos/horas extra (factores sobre valor hora ordinaria)
  he_diurna_factor       numeric NOT NULL DEFAULT 1.25,
  he_nocturna_factor     numeric NOT NULL DEFAULT 1.75,
  recargo_nocturno_factor numeric NOT NULL DEFAULT 0.35,
  dominical_factor       numeric NOT NULL DEFAULT 1.75,
  -- Jornada
  horas_mes              numeric NOT NULL DEFAULT 230,      -- base para valor hora (ajustable por reforma)
  -- Incapacidad: % que paga el empleador del día 1-2 y la EPS del 3+
  incap_emp_pct          numeric NOT NULL DEFAULT 0.6667,   -- 66.67% enfermedad general
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, year)
);

ALTER TABLE public.payroll_params ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "payroll_params_select" ON public.payroll_params;
CREATE POLICY "payroll_params_select" ON public.payroll_params FOR SELECT
  USING (company_id IS NULL OR company_id = public.current_company_id() OR public.is_superadmin());
DROP POLICY IF EXISTS "payroll_params_write" ON public.payroll_params;
CREATE POLICY "payroll_params_write" ON public.payroll_params FOR ALL
  USING ((company_id = public.current_company_id() AND public.is_company_admin()) OR public.is_superadmin())
  WITH CHECK ((company_id = public.current_company_id() AND public.is_company_admin()) OR public.is_superadmin());

-- Semilla de valores BASE 2025 (globales, company_id NULL). El usuario los
-- ajusta/crea por empresa y por año desde la consola. Son editables.
INSERT INTO public.payroll_params (company_id, year, smmlv, transport_aid_value, uvt)
VALUES (NULL, 2025, 1300000, 162000, 49799)
ON CONFLICT (company_id, year) DO NOTHING;

-- ════════════════════════════════════════════════════════════
-- 2. FICHAJE (PRODUCTIVIDAD): eventos de jornada
-- ════════════════════════════════════════════════════════════
DO $$ BEGIN
  CREATE TYPE time_event AS ENUM ('entrada', 'break_inicio', 'break_fin', 'almuerzo_inicio', 'almuerzo_fin', 'salida');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.time_entries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  user_auth_id uuid,                                 -- quién ficha (si es el propio usuario)
  event       time_event NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  day         date NOT NULL DEFAULT CURRENT_DATE,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS time_entries_idx ON public.time_entries (company_id, employee_id, day);

DROP TRIGGER IF EXISTS time_entries_enforce_company ON public.time_entries;
CREATE TRIGGER time_entries_enforce_company BEFORE INSERT ON public.time_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_company_id();

ALTER TABLE public.time_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "time_entries_all" ON public.time_entries;
CREATE POLICY "time_entries_all" ON public.time_entries FOR ALL
  USING (company_id = public.current_company_id() OR public.is_superadmin())
  WITH CHECK (company_id = public.current_company_id() OR public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 3. INCAPACIDADES
-- ════════════════════════════════════════════════════════════
DO $$ BEGIN
  CREATE TYPE incapacity_status AS ENUM ('pendiente', 'aprobada', 'rechazada');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.incapacities (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  kind        text NOT NULL DEFAULT 'enfermedad_general',  -- enfermedad_general | laboral | maternidad
  date_from   date NOT NULL,
  date_to     date NOT NULL,
  days        int GENERATED ALWAYS AS (GREATEST(1, (date_to - date_from) + 1)) STORED,
  status      incapacity_status NOT NULL DEFAULT 'pendiente',
  file_url    text,                                         -- soporte subido
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS incapacities_idx ON public.incapacities (company_id, employee_id);

DROP TRIGGER IF EXISTS incapacities_updated_at ON public.incapacities;
CREATE TRIGGER incapacities_updated_at BEFORE UPDATE ON public.incapacities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS incapacities_enforce_company ON public.incapacities;
CREATE TRIGGER incapacities_enforce_company BEFORE INSERT ON public.incapacities
  FOR EACH ROW EXECUTE FUNCTION public.enforce_company_id();

ALTER TABLE public.incapacities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "incapacities_all" ON public.incapacities;
CREATE POLICY "incapacities_all" ON public.incapacities FOR ALL
  USING (company_id = public.current_company_id() OR public.is_superadmin())
  WITH CHECK (company_id = public.current_company_id() OR public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 4. NÓMINA: corridas (payroll_runs) y recibos (payslips)
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.payroll_runs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period      text NOT NULL,                       -- 'YYYY-MM' o 'YYYY-MM-Q1/Q2' para quincenal
  frequency   text NOT NULL DEFAULT 'mensual',
  status      text NOT NULL DEFAULT 'borrador',    -- borrador | cerrada
  total_devengado numeric NOT NULL DEFAULT 0,
  total_deducido  numeric NOT NULL DEFAULT 0,
  total_neto      numeric NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, period)
);

CREATE TABLE IF NOT EXISTS public.payslips (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id        uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  company_id    uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id   uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  employee_name text NOT NULL,
  worked_days   numeric NOT NULL DEFAULT 0,
  incap_days    numeric NOT NULL DEFAULT 0,
  -- Desglose (JSON para flexibilidad: cada concepto con su valor)
  devengado     jsonb NOT NULL DEFAULT '{}',        -- salario, aux_transporte, he, recargos...
  deducido      jsonb NOT NULL DEFAULT '{}',        -- salud, pension, fsp, retencion...
  provisiones   jsonb NOT NULL DEFAULT '{}',        -- cesantias, prima, vacaciones (costo empleador)
  total_devengado numeric NOT NULL DEFAULT 0,
  total_deducido  numeric NOT NULL DEFAULT 0,
  neto_pagar      numeric NOT NULL DEFAULT 0,
  sent_at       timestamptz,                        -- cuándo se envió el PDF por correo
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payslips_run_idx ON public.payslips (run_id);
CREATE INDEX IF NOT EXISTS payslips_company_idx ON public.payslips (company_id);

DROP TRIGGER IF EXISTS payroll_runs_enforce_company ON public.payroll_runs;
CREATE TRIGGER payroll_runs_enforce_company BEFORE INSERT ON public.payroll_runs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_company_id();

ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payslips ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payroll_runs_all" ON public.payroll_runs;
CREATE POLICY "payroll_runs_all" ON public.payroll_runs FOR ALL
  USING (company_id = public.current_company_id() OR public.is_superadmin())
  WITH CHECK (company_id = public.current_company_id() OR public.is_superadmin());

DROP POLICY IF EXISTS "payslips_all" ON public.payslips;
CREATE POLICY "payslips_all" ON public.payslips FOR ALL
  USING (company_id = public.current_company_id() OR public.is_superadmin())
  WITH CHECK (company_id = public.current_company_id() OR public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 5. PARÁMETROS EFECTIVOS: los de la empresa para el año, con
--    respaldo en los globales (company_id NULL). Devuelve una fila.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.payroll_params_effective(p_company uuid, p_year int)
RETURNS public.payroll_params
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM public.payroll_params
   WHERE (company_id = p_company OR company_id IS NULL) AND year = p_year
   ORDER BY company_id NULLS LAST  -- prioriza los de la empresa sobre los globales
   LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.payroll_params_effective(uuid, int) TO authenticated;
