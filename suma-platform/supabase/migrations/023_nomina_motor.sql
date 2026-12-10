-- ============================================================
-- SUMA ERP — Migración 023: Motor de liquidación de nómina (Colombia)
-- ------------------------------------------------------------
-- RPC run_payroll(empresa, periodo, year): liquida a TODOS los empleados
-- activos del periodo con los parámetros de ley del año (editables).
-- Crea payroll_runs + un payslip por empleado con su desglose.
--
-- Cálculo (mensual, base):
--   devengado = salario_periodo + auxilio_transporte(si aplica y salario<=2 SMLV)
--   deducciones = salud 4% + pensión 4% (+ FSP si salario alto) sobre base
--   provisiones (costo empleador, informativas): cesantías, intereses, prima, vacaciones
--   incapacidad: reduce días trabajados; se paga el % de ley (incap_emp_pct)
-- Los % y valores vienen de payroll_params (configurables). Idempotente por periodo.
-- ============================================================

CREATE OR REPLACE FUNCTION public.run_payroll(p_company uuid, p_period text, p_year int)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  p            public.payroll_params;
  v_run_id     uuid;
  v_emp        record;
  v_dias_mes   numeric := 30;          -- base comercial colombiana
  v_salario    numeric;
  v_dia        numeric;                -- valor día
  v_incap_dias numeric;
  v_worked     numeric;
  v_aux        numeric;
  v_dev        numeric;
  v_base_ss    numeric;                -- base seguridad social
  v_salud      numeric;
  v_pension    numeric;
  v_fsp        numeric;
  v_ded        numeric;
  v_incap_pago numeric;
  v_neto       numeric;
  v_devj       jsonb; v_dedj jsonb; v_provj jsonb;
  v_tot_dev numeric := 0; v_tot_ded numeric := 0; v_tot_neto numeric := 0;
BEGIN
  IF NOT (public.is_company_admin() OR public.is_superadmin()) THEN
    RAISE EXCEPTION 'Solo un administrador puede liquidar la nómina.';
  END IF;

  -- Parámetros efectivos (empresa o globales) para el año.
  SELECT * INTO p FROM public.payroll_params_effective(p_company, p_year);
  IF p.id IS NULL THEN
    RAISE EXCEPTION 'No hay parámetros de nómina para el año %. Configúralos en la consola.', p_year;
  END IF;

  -- Crear/obtener la corrida del periodo.
  SELECT id INTO v_run_id FROM public.payroll_runs WHERE company_id = p_company AND period = p_period;
  IF v_run_id IS NULL THEN
    INSERT INTO public.payroll_runs (company_id, period, status) VALUES (p_company, p_period, 'borrador')
      RETURNING id INTO v_run_id;
  ELSE
    -- re-liquidar: limpiar recibos previos de esa corrida
    DELETE FROM public.payslips WHERE run_id = v_run_id;
  END IF;

  FOR v_emp IN
    SELECT * FROM public.employees WHERE company_id = p_company AND status <> 'inactivo'
  LOOP
    v_salario := COALESCE(v_emp.base_salary, 0);
    IF v_salario <= 0 THEN CONTINUE; END IF;
    v_dia := v_salario / v_dias_mes;

    -- Días de incapacidad APROBADA que caen en el periodo (aprox: por mes).
    SELECT COALESCE(SUM(days), 0) INTO v_incap_dias
      FROM public.incapacities
     WHERE company_id = p_company AND employee_id = v_emp.id AND status = 'aprobada'
       AND to_char(date_from, 'YYYY-MM') = left(p_period, 7);

    v_incap_dias := LEAST(v_incap_dias, v_dias_mes);
    v_worked := v_dias_mes - v_incap_dias;

    -- Devengado: salario por días trabajados + pago de incapacidad (% de ley).
    v_incap_pago := v_dia * v_incap_dias * COALESCE(p.incap_emp_pct, 0.6667);
    v_dev := (v_dia * v_worked) + v_incap_pago;

    -- Auxilio de transporte: si lo recibe y gana <= 2 SMLV (proporcional a días).
    v_aux := 0;
    IF COALESCE(v_emp.transport_aid, true) AND v_salario <= (2 * p.smmlv) THEN
      v_aux := p.transport_aid_value * ((v_worked + v_incap_dias) / v_dias_mes);
    END IF;
    v_dev := v_dev + v_aux;

    -- Base de seguridad social: salario del periodo (sin auxilio de transporte).
    v_base_ss := (v_dia * v_worked) + v_incap_pago;
    v_salud   := round(v_base_ss * p.health_employee_pct);
    v_pension := round(v_base_ss * p.pension_employee_pct);
    -- Fondo de Solidaridad Pensional (FSP): 1% si la base >= 4 SMLV (simplificado).
    v_fsp := 0;
    IF v_base_ss >= (4 * p.smmlv) THEN v_fsp := round(v_base_ss * 0.01); END IF;

    v_ded := v_salud + v_pension + v_fsp;
    v_neto := v_dev - v_ded;

    v_devj := jsonb_build_object(
      'salario_dias', round(v_dia * v_worked),
      'incapacidad', round(v_incap_pago),
      'auxilio_transporte', round(v_aux)
    );
    v_dedj := jsonb_build_object('salud', v_salud, 'pension', v_pension, 'fsp', v_fsp);
    v_provj := jsonb_build_object(
      'cesantias', round(v_dev * p.cesantias_pct),
      'intereses_cesantias', round(v_dev * p.cesantias_pct * p.intereses_cesantias_pct),
      'prima', round(v_dev * p.prima_pct),
      'vacaciones', round((v_dia * v_worked) * p.vacaciones_pct),
      'salud_empleador', round(v_base_ss * p.health_employer_pct),
      'pension_empleador', round(v_base_ss * p.pension_employer_pct),
      'sena', round(v_base_ss * p.sena_pct),
      'icbf', round(v_base_ss * p.icbf_pct),
      'caja', round(v_base_ss * p.caja_pct)
    );

    INSERT INTO public.payslips (
      run_id, company_id, employee_id, employee_name, worked_days, incap_days,
      devengado, deducido, provisiones, total_devengado, total_deducido, neto_pagar
    ) VALUES (
      v_run_id, p_company, v_emp.id, v_emp.full_name, v_worked, v_incap_dias,
      v_devj, v_dedj, v_provj, round(v_dev), round(v_ded), round(v_neto)
    );

    v_tot_dev := v_tot_dev + round(v_dev);
    v_tot_ded := v_tot_ded + round(v_ded);
    v_tot_neto := v_tot_neto + round(v_neto);
  END LOOP;

  UPDATE public.payroll_runs
     SET total_devengado = v_tot_dev, total_deducido = v_tot_ded, total_neto = v_tot_neto
   WHERE id = v_run_id;

  RETURN jsonb_build_object('run_id', v_run_id, 'total_neto', v_tot_neto, 'total_devengado', v_tot_dev);
END $$;

GRANT EXECUTE ON FUNCTION public.run_payroll(uuid, text, int) TO authenticated;
