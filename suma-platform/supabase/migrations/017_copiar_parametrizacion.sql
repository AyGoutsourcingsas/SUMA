-- ============================================================
-- SUMA ERP — Migración 017: Copiar parametrización entre empresas
-- ------------------------------------------------------------
-- Como World Office / el 'copiar parametrización' de kaizen:
-- las BASES NO se mezclan (nunca se copian datos: insumos, recetas,
-- ventas, movimientos), pero la CONFIGURACIÓN sí se puede copiar de
-- una empresa a otra para no reconfigurar desde cero.
--
-- Partes que se copian (todas CONFIGURACIÓN, por clave natural):
--   - unidades        (units, por 'code')
--   - grupos          (item_groups, por 'kind'+'name')
--   - parametros       (company_parameters, por 'key')
--   - sedes           (locations, por 'name'; estructura vacía, sin stock)
--
-- Reglas (igual que kaizen):
--   - get-or-create por clave natural: no duplica.
--   - por defecto NO reemplaza lo existente (solo agrega lo que falta);
--     con p_reemplazar = true, actualiza los campos de lo que ya existe.
--   - Solo superadmin o admin pueden copiar (se valida dentro).
--   - Transaccional (una función = una transacción): todo o nada.
--
-- Devuelve un JSON con el conteo por parte: creados / actualizados / omitidos.
-- Idempotente.
-- ============================================================

CREATE OR REPLACE FUNCTION public.copy_company_config(
  p_origin  uuid,
  p_dest    uuid,
  p_parts   text[] DEFAULT ARRAY['unidades','grupos','parametros','sedes'],
  p_reemplazar boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_super boolean := public.is_superadmin();
  v_current  uuid    := public.current_company_id();
  v_res jsonb := '{}'::jsonb;
  v_created int; v_updated int;
  r record;
BEGIN
  -- ── Validación de permisos ──
  IF p_origin = p_dest THEN
    RAISE EXCEPTION 'El origen y el destino son la misma empresa.';
  END IF;
  IF NOT v_is_super THEN
    -- un admin solo puede copiar HACIA su propia empresa y debe ser admin
    IF NOT public.is_company_admin() THEN
      RAISE EXCEPTION 'Solo un administrador o superadmin puede copiar parametrización.';
    END IF;
    IF p_dest <> v_current THEN
      RAISE EXCEPTION 'Solo puedes copiar parametrización HACIA tu empresa activa.';
    END IF;
  END IF;

  -- ── UNIDADES (por code) ──
  IF 'unidades' = ANY(p_parts) THEN
    v_created := 0; v_updated := 0;
    FOR r IN SELECT * FROM public.units WHERE company_id = p_origin LOOP
      IF EXISTS (SELECT 1 FROM public.units WHERE company_id = p_dest AND code = r.code) THEN
        IF p_reemplazar THEN
          UPDATE public.units SET name = r.name, dimension = r.dimension, base_code = r.base_code, factor = r.factor
            WHERE company_id = p_dest AND code = r.code;
          v_updated := v_updated + 1;
        END IF;
      ELSE
        INSERT INTO public.units (company_id, code, name, dimension, base_code, factor)
          VALUES (p_dest, r.code, r.name, r.dimension, r.base_code, r.factor);
        v_created := v_created + 1;
      END IF;
    END LOOP;
    v_res := v_res || jsonb_build_object('unidades', jsonb_build_object('creados', v_created, 'actualizados', v_updated));
  END IF;

  -- ── GRUPOS (por kind + name) ──
  IF 'grupos' = ANY(p_parts) THEN
    v_created := 0; v_updated := 0;
    FOR r IN SELECT * FROM public.item_groups WHERE company_id = p_origin LOOP
      IF EXISTS (SELECT 1 FROM public.item_groups WHERE company_id = p_dest AND kind = r.kind AND name = r.name) THEN
        IF p_reemplazar THEN
          UPDATE public.item_groups SET description = r.description, sort_order = r.sort_order
            WHERE company_id = p_dest AND kind = r.kind AND name = r.name;
          v_updated := v_updated + 1;
        END IF;
      ELSE
        INSERT INTO public.item_groups (company_id, name, kind, sort_order, description)
          VALUES (p_dest, r.name, r.kind, r.sort_order, r.description);
        v_created := v_created + 1;
      END IF;
    END LOOP;
    v_res := v_res || jsonb_build_object('grupos', jsonb_build_object('creados', v_created, 'actualizados', v_updated));
  END IF;

  -- ── PARÁMETROS (por key) ──
  IF 'parametros' = ANY(p_parts) THEN
    v_created := 0; v_updated := 0;
    FOR r IN SELECT * FROM public.company_parameters WHERE company_id = p_origin LOOP
      IF EXISTS (SELECT 1 FROM public.company_parameters WHERE company_id = p_dest AND key = r.key) THEN
        IF p_reemplazar THEN
          UPDATE public.company_parameters SET value = r.value, value_type = r.value_type, label = r.label, description = r.description
            WHERE company_id = p_dest AND key = r.key;
          v_updated := v_updated + 1;
        END IF;
      ELSE
        INSERT INTO public.company_parameters (company_id, key, value, value_type, label, description)
          VALUES (p_dest, r.key, r.value, r.value_type, r.label, r.description);
        v_created := v_created + 1;
      END IF;
    END LOOP;
    v_res := v_res || jsonb_build_object('parametros', jsonb_build_object('creados', v_created, 'actualizados', v_updated));
  END IF;

  -- ── SEDES (por name; estructura vacía, sin stock ni movimientos) ──
  IF 'sedes' = ANY(p_parts) THEN
    v_created := 0; v_updated := 0;
    FOR r IN SELECT * FROM public.locations WHERE company_id = p_origin AND is_active = true LOOP
      IF EXISTS (SELECT 1 FROM public.locations WHERE company_id = p_dest AND name = r.name) THEN
        IF p_reemplazar THEN
          UPDATE public.locations SET code = r.code, address = r.address, cost_policy = r.cost_policy
            WHERE company_id = p_dest AND name = r.name;
          v_updated := v_updated + 1;
        END IF;
      ELSE
        -- la copia nunca queda como predeterminada automáticamente (is_default=false)
        INSERT INTO public.locations (company_id, name, code, address, cost_policy, is_default, is_active)
          VALUES (p_dest, r.name, r.code, r.address, r.cost_policy, false, true);
        v_created := v_created + 1;
      END IF;
    END LOOP;
    v_res := v_res || jsonb_build_object('sedes', jsonb_build_object('creados', v_created, 'actualizados', v_updated));
  END IF;

  RETURN v_res;
END $$;

-- Permiso de ejecución para usuarios autenticados (la función valida el rol dentro).
GRANT EXECUTE ON FUNCTION public.copy_company_config(uuid, uuid, text[], boolean) TO authenticated;
