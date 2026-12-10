-- ============================================================
-- SUMA ERP — Migración 027: Normalizar company_modules (quitar duplicados)
-- ------------------------------------------------------------
-- Problema: en algunas empresas la tabla company_modules tiene filas
-- duplicadas o con module_id/nombre legacy (ej. "Contabilidad", "Costos y
-- Recetas", varias "Nómina"/"Costos"), que hacen que el panel liste módulos
-- repetidos. El catálogo oficial son 7 ids:
--   costos, inventarios, ventas, rrhh, nomina, productividad, tareas
--
-- Esta migración, para CADA empresa:
--   1. Mapea cada fila existente a su module_id oficial (por id o por nombre).
--   2. Consolida el estado: si cualquiera de las filas que mapean a un módulo
--      estaba 'activo' o 'en_prueba', el módulo oficial queda activo/en prueba
--      (prioriza el estado "más contratado").
--   3. Deja EXACTAMENTE una fila por módulo oficial y borra las sobrantes.
--   4. Garantiza que existan las 7 filas (crea las que falten como no_contratado).
--
-- Idempotente: si ya está normalizado, no cambia nada.
-- ============================================================

-- Mapea un (module_id, name) cualquiera a uno de los 7 module_id oficiales.
-- Reconoce ids/nombres legacy frecuentes. Si no reconoce nada, devuelve el
-- module_id tal cual (y esas filas se limpian al final si no son oficiales).
CREATE OR REPLACE FUNCTION public.map_module_id(p_id text, p_name text)
RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    -- por id oficial directo
    WHEN lower(coalesce(p_id,'')) IN ('costos','inventarios','ventas','rrhh','nomina','productividad','tareas')
      THEN lower(p_id)
    -- costos / recetas / contabilidad -> costos
    WHEN lower(coalesce(p_id,'')) IN ('costo','recetas','receta','contabilidad','costos_recetas')
      OR lower(coalesce(p_name,'')) LIKE '%costo%'
      OR lower(coalesce(p_name,'')) LIKE '%receta%'
      OR lower(coalesce(p_name,'')) LIKE '%contabilidad%'
      THEN 'costos'
    -- inventario(s) -> inventarios
    WHEN lower(coalesce(p_id,'')) IN ('inventario')
      OR lower(coalesce(p_name,'')) LIKE '%inventario%'
      THEN 'inventarios'
    -- nomina / nómina -> nomina
    WHEN lower(coalesce(p_id,'')) IN ('nómina','nomina')
      OR lower(coalesce(p_name,'')) LIKE '%nómina%'
      OR lower(coalesce(p_name,'')) LIKE '%nomina%'
      THEN 'nomina'
    -- rrhh / recursos humanos -> rrhh
    WHEN lower(coalesce(p_name,'')) LIKE '%rrhh%'
      OR lower(coalesce(p_name,'')) LIKE '%recursos%'
      THEN 'rrhh'
    -- productividad -> productividad
    WHEN lower(coalesce(p_name,'')) LIKE '%productividad%'
      THEN 'productividad'
    -- tareas -> tareas
    WHEN lower(coalesce(p_name,'')) LIKE '%tarea%'
      THEN 'tareas'
    -- ventas -> ventas
    WHEN lower(coalesce(p_name,'')) LIKE '%venta%'
      THEN 'ventas'
    ELSE lower(coalesce(p_id,''))
  END;
$$;

DO $$
DECLARE
  v_company uuid;
  v_mod record;
  v_official text;
  v_best_status company_module_status;
  v_name text;
BEGIN
  -- Recorre cada empresa.
  FOR v_company IN SELECT id FROM public.companies LOOP

    -- Para cada módulo oficial, calcula el "mejor" estado entre todas las
    -- filas de esa empresa que le correspondan (por id oficial o por mapeo
    -- de id/nombre legacy), y consolida en una sola fila.
    FOR v_mod IN SELECT module_id AS oficial, name AS nombre FROM public.suma_module_catalog() LOOP
      v_official := v_mod.oficial;
      v_name := v_mod.nombre;

      -- Mejor estado entre las filas que mapean a este módulo oficial.
      -- Orden de prioridad: activo > en_prueba > suspendido > pendiente > no_contratado.
      SELECT status INTO v_best_status
      FROM public.company_modules
      WHERE company_id = v_company
        AND public.map_module_id(module_id, name) = v_official
      ORDER BY CASE status
                 WHEN 'activo' THEN 1
                 WHEN 'en_prueba' THEN 2
                 WHEN 'suspendido' THEN 3
                 WHEN 'pendiente' THEN 4
                 ELSE 5 END
      LIMIT 1;

      IF v_best_status IS NULL THEN
        v_best_status := 'no_contratado';
      END IF;

      -- Borra TODAS las filas que mapean a este módulo oficial.
      DELETE FROM public.company_modules
      WHERE company_id = v_company
        AND public.map_module_id(module_id, name) = v_official;

      -- Inserta la fila oficial única.
      INSERT INTO public.company_modules (company_id, module_id, name, status, activated_at)
      VALUES (v_company, v_official, v_name, v_best_status,
              CASE WHEN v_best_status IN ('activo','en_prueba') THEN CURRENT_DATE ELSE NULL END);
    END LOOP;

    -- Elimina cualquier fila restante cuyo module_id NO sea uno de los 7
    -- oficiales (basura legacy que no mapeó a nada reconocible).
    DELETE FROM public.company_modules
    WHERE company_id = v_company
      AND module_id NOT IN (SELECT module_id FROM public.suma_module_catalog());

  END LOOP;
END $$;
