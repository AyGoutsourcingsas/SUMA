-- ============================================================
-- SUMA ERP — Migración 016: Auditoría de cambios (bitácora)
-- ------------------------------------------------------------
-- Registra automáticamente INSERT / UPDATE / DELETE en los maestros
-- clave: quién, cuándo, en qué empresa, y el antes/después (JSON).
-- Patrón inspirado en django-simple-history (repo de referencia),
-- adaptado a PostgreSQL con un trigger genérico.
--
-- No reemplaza material_cost_history (historial de costos, más rico);
-- esto es la bitácora general de seguridad/trazabilidad.
--
-- Solo lectura desde la app: las filas se crean por trigger, no a mano.
-- Idempotente.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. TABLA DE BITÁCORA
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id  uuid,                         -- empresa del registro afectado (si aplica)
  table_name  text NOT NULL,                -- tabla afectada
  record_id   uuid,                         -- id del registro afectado
  action      text NOT NULL,                -- INSERT | UPDATE | DELETE
  actor_id    uuid,                         -- auth.uid() de quien hizo el cambio
  actor_email text,                         -- correo del actor (del JWT), para lectura rápida
  changed_cols text[],                      -- columnas que cambiaron (solo en UPDATE)
  old_data    jsonb,                        -- fila anterior (UPDATE/DELETE)
  new_data    jsonb,                        -- fila nueva (INSERT/UPDATE)
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_log_company_idx ON public.audit_log (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_table_idx   ON public.audit_log (table_name, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_record_idx  ON public.audit_log (record_id);

-- ════════════════════════════════════════════════════════════
-- 2. RLS: cada empresa ve SU bitácora; superadmin ve todo.
--    Nadie inserta/edita/borra a mano (lo hace el trigger con
--    SECURITY DEFINER). Solo SELECT para la app.
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_log_select" ON public.audit_log;
CREATE POLICY "audit_log_select" ON public.audit_log FOR SELECT
  USING (company_id = public.current_company_id() OR public.is_superadmin());

-- Sin políticas de INSERT/UPDATE/DELETE: la app no puede escribir aquí.
-- El trigger corre con SECURITY DEFINER y omite RLS para insertar.

-- ════════════════════════════════════════════════════════════
-- 3. FUNCIÓN DE TRIGGER GENÉRICA
--    Deriva company_id, record_id y el actor; calcula columnas
--    cambiadas en UPDATE; guarda old/new como JSON.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.audit_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company   uuid;
  v_record    uuid;
  v_old       jsonb;
  v_new       jsonb;
  v_changed   text[] := '{}';
  v_actor     uuid := auth.uid();
  v_email     text := (auth.jwt() ->> 'email');
  v_key       text;
BEGIN
  IF (TG_OP = 'DELETE') THEN
    v_old := to_jsonb(OLD);
    v_new := NULL;
  ELSIF (TG_OP = 'INSERT') THEN
    v_old := NULL;
    v_new := to_jsonb(NEW);
  ELSE  -- UPDATE
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    -- columnas que realmente cambiaron
    FOR v_key IN SELECT jsonb_object_keys(v_new) LOOP
      IF v_new -> v_key IS DISTINCT FROM v_old -> v_key THEN
        v_changed := array_append(v_changed, v_key);
      END IF;
    END LOOP;
    -- si no cambió nada relevante, no registrar ruido
    IF array_length(v_changed, 1) IS NULL THEN
      RETURN NEW;
    END IF;
  END IF;

  -- company_id: de la fila si la tiene esa columna
  v_company := COALESCE(
    (v_new ->> 'company_id')::uuid,
    (v_old ->> 'company_id')::uuid
  );

  -- record_id: columna id (todas las tablas auditadas la tienen)
  v_record := COALESCE(
    (v_new ->> 'id')::uuid,
    (v_old ->> 'id')::uuid
  );

  INSERT INTO public.audit_log (
    company_id, table_name, record_id, action,
    actor_id, actor_email, changed_cols, old_data, new_data
  ) VALUES (
    v_company, TG_TABLE_NAME, v_record, TG_OP,
    v_actor, v_email, v_changed, v_old, v_new
  );

  RETURN COALESCE(NEW, OLD);
END $$;

-- ════════════════════════════════════════════════════════════
-- 4. APLICAR EL TRIGGER A LOS MAESTROS CLAVE
--    (solo tablas que existen; se omite la bitácora de sí misma)
-- ════════════════════════════════════════════════════════════
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'companies','company_users',
    'item_groups','suppliers','materials','units',
    'recipes','recipe_ingredients',
    'products','purchases','depreciations',
    'locations','sales','company_parameters'
  ] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables
               WHERE table_schema='public' AND table_name=t) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I_audit ON public.%I;', t, t);
      EXECUTE format('CREATE TRIGGER %I_audit
        AFTER INSERT OR UPDATE OR DELETE ON public.%I
        FOR EACH ROW EXECUTE FUNCTION public.audit_trigger();', t, t);
    END IF;
  END LOOP;
END $$;

-- ════════════════════════════════════════════════════════════
-- 5. NOTA
--    recipe_ingredients no tiene company_id directo: su company_id
--    quedará NULL en la bitácora, pero igual registra el cambio con
--    record_id y la receta padre se puede rastrear por el contexto.
--    La app filtra por company_id para el resto (que sí lo tiene).
-- ════════════════════════════════════════════════════════════
