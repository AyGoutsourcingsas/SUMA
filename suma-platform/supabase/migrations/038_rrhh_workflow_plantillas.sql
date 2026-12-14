-- ============================================================
-- SUMA ERP — Migración 038: Workflow de RRHH con plantillas por concepto
-- ------------------------------------------------------------
-- Cada CONCEPTO de solicitud (ej. "Proceso de entrevista") tiene una
-- PLANTILLA de tareas/checklist (ej. 1.subir oferta, 2.elegir perfiles,
-- 3.primera entrevista, 4.pruebas, 5.segunda entrevista, 6.entregar
-- candidatos). Al crear una solicitud con un concepto, se copian sus pasos
-- como tareas. Al completar todas, la solicitud se finaliza. Cada tarea
-- cerrada puede notificar al cliente (correo, desde el frontend).
--
-- Modelado como TABLAS (no enum) para que los conceptos sean configurables.
-- Idempotente y aditivo. No rompe el flujo RRHH existente.
-- ============================================================

-- ════════════════════════════════════════════════════════════
-- 1. Conceptos (global o por empresa)
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.hr_request_concepts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid REFERENCES public.companies(id) ON DELETE CASCADE,  -- NULL = global
  name        text NOT NULL,
  description text,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_concepts_company_idx ON public.hr_request_concepts (company_id);

-- ════════════════════════════════════════════════════════════
-- 2. Pasos de la plantilla de cada concepto (checklist ordenado)
-- ════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.hr_concept_template_items (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  concept_id   uuid NOT NULL REFERENCES public.hr_request_concepts(id) ON DELETE CASCADE,
  position     int  NOT NULL DEFAULT 1,            -- orden del paso
  title        text NOT NULL,
  description  text,
  notify_client boolean NOT NULL DEFAULT true,     -- ¿avisar al cliente al cerrar este paso?
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_template_items_concept_idx
  ON public.hr_concept_template_items (concept_id, position);

-- ════════════════════════════════════════════════════════════
-- 3. hr_requests: enlazar a un concepto (opcional, aditivo)
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.hr_requests
  ADD COLUMN IF NOT EXISTS concept_id uuid REFERENCES public.hr_request_concepts(id) ON DELETE SET NULL;

-- Extender el enum de estado con 'finalizada' (fin del workflow de tareas).
DO $$ BEGIN
  ALTER TYPE hr_request_status ADD VALUE IF NOT EXISTS 'finalizada';
EXCEPTION WHEN others THEN NULL; END $$;

-- ════════════════════════════════════════════════════════════
-- 4. Tareas (instancias) de una solicitud, copiadas de la plantilla
-- ════════════════════════════════════════════════════════════
DO $$ BEGIN
  CREATE TYPE hr_task_status AS ENUM ('pendiente', 'en_progreso', 'hecha');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.hr_request_tasks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id   uuid NOT NULL REFERENCES public.hr_requests(id) ON DELETE CASCADE,
  company_id   uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  template_item_id uuid REFERENCES public.hr_concept_template_items(id) ON DELETE SET NULL,
  position     int  NOT NULL DEFAULT 1,
  title        text NOT NULL,
  description  text,
  notify_client boolean NOT NULL DEFAULT true,
  status       hr_task_status NOT NULL DEFAULT 'pendiente',
  done_at      timestamptz,
  done_by      uuid,
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_request_tasks_req_idx ON public.hr_request_tasks (request_id, position);

DROP TRIGGER IF EXISTS hr_request_tasks_updated_at ON public.hr_request_tasks;
CREATE TRIGGER hr_request_tasks_updated_at BEFORE UPDATE ON public.hr_request_tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ════════════════════════════════════════════════════════════
-- 5. RLS: la empresa ve/gestiona lo suyo; superadmin todo.
--    Conceptos y plantillas: lectura para empresa (globales + propios),
--    escritura solo superadmin (él define los procesos).
-- ════════════════════════════════════════════════════════════
ALTER TABLE public.hr_request_concepts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_concept_template_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_request_tasks ENABLE ROW LEVEL SECURITY;

-- Conceptos: SELECT globales (company_id null) o de la empresa; escritura superadmin.
DROP POLICY IF EXISTS "hr_concepts_select" ON public.hr_request_concepts;
CREATE POLICY "hr_concepts_select" ON public.hr_request_concepts FOR SELECT
  USING (company_id IS NULL OR company_id = public.current_company_id() OR public.is_superadmin());
DROP POLICY IF EXISTS "hr_concepts_write" ON public.hr_request_concepts;
CREATE POLICY "hr_concepts_write" ON public.hr_request_concepts FOR ALL
  USING (public.is_superadmin()) WITH CHECK (public.is_superadmin());

-- Pasos de plantilla: SELECT si puede ver el concepto; escritura superadmin.
DROP POLICY IF EXISTS "hr_template_items_select" ON public.hr_concept_template_items;
CREATE POLICY "hr_template_items_select" ON public.hr_concept_template_items FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.hr_request_concepts c
     WHERE c.id = concept_id
       AND (c.company_id IS NULL OR c.company_id = public.current_company_id() OR public.is_superadmin())
  ));
DROP POLICY IF EXISTS "hr_template_items_write" ON public.hr_concept_template_items;
CREATE POLICY "hr_template_items_write" ON public.hr_concept_template_items FOR ALL
  USING (public.is_superadmin()) WITH CHECK (public.is_superadmin());

-- Tareas de solicitud: la empresa las ve; escritura empresa (can_edit) o superadmin.
DROP POLICY IF EXISTS "hr_request_tasks_select" ON public.hr_request_tasks;
CREATE POLICY "hr_request_tasks_select" ON public.hr_request_tasks FOR SELECT
  USING (company_id = public.current_company_id() OR public.is_superadmin());
DROP POLICY IF EXISTS "hr_request_tasks_write" ON public.hr_request_tasks;
CREATE POLICY "hr_request_tasks_write" ON public.hr_request_tasks FOR ALL
  USING ((company_id = public.current_company_id() AND public.can_edit()) OR public.is_superadmin())
  WITH CHECK ((company_id = public.current_company_id() AND public.can_edit()) OR public.is_superadmin());

-- ════════════════════════════════════════════════════════════
-- 6. Al enlazar un concepto a una solicitud: copiar sus pasos como tareas.
--    Trigger AFTER INSERT/UPDATE de concept_id en hr_requests. Idempotente:
--    no duplica si la solicitud ya tiene tareas.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.hr_seed_tasks_from_concept()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.concept_id IS NULL THEN RETURN NEW; END IF;
  -- No sembrar si ya hay tareas para esta solicitud.
  IF EXISTS (SELECT 1 FROM public.hr_request_tasks WHERE request_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.hr_request_tasks
    (request_id, company_id, template_item_id, position, title, description, notify_client)
  SELECT NEW.id, NEW.company_id, ti.id, ti.position, ti.title, ti.description, ti.notify_client
    FROM public.hr_concept_template_items ti
   WHERE ti.concept_id = NEW.concept_id
   ORDER BY ti.position;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS hr_requests_seed_tasks ON public.hr_requests;
CREATE TRIGGER hr_requests_seed_tasks
  AFTER INSERT OR UPDATE OF concept_id ON public.hr_requests
  FOR EACH ROW EXECUTE FUNCTION public.hr_seed_tasks_from_concept();

-- ════════════════════════════════════════════════════════════
-- 7. Al completar TODAS las tareas de una solicitud → finalizarla.
--    Trigger AFTER UPDATE de status en hr_request_tasks.
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.hr_check_request_complete()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_pendientes int;
BEGIN
  SELECT count(*) INTO v_pendientes
    FROM public.hr_request_tasks
   WHERE request_id = NEW.request_id AND status <> 'hecha';

  IF v_pendientes = 0 THEN
    UPDATE public.hr_requests SET status = 'finalizada'
     WHERE id = NEW.request_id AND status <> 'finalizada';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS hr_tasks_check_complete ON public.hr_request_tasks;
CREATE TRIGGER hr_tasks_check_complete
  AFTER UPDATE OF status ON public.hr_request_tasks
  FOR EACH ROW EXECUTE FUNCTION public.hr_check_request_complete();

-- ════════════════════════════════════════════════════════════
-- 8. RPC: marcar/alternar una tarea y devolver el progreso.
--    (El correo al cliente lo dispara el frontend con el dato notify_client.)
-- ════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.hr_set_task_status(p_task uuid, p_status hr_task_status)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_req uuid;
  v_done int; v_total int;
BEGIN
  UPDATE public.hr_request_tasks
     SET status = p_status,
         done_at = CASE WHEN p_status = 'hecha' THEN now() ELSE NULL END,
         done_by = CASE WHEN p_status = 'hecha' THEN auth.uid() ELSE NULL END
   WHERE id = p_task
   RETURNING request_id INTO v_req;

  SELECT count(*) FILTER (WHERE status = 'hecha'), count(*)
    INTO v_done, v_total
    FROM public.hr_request_tasks WHERE request_id = v_req;

  RETURN jsonb_build_object('request_id', v_req, 'done', v_done, 'total', v_total);
END $$;

GRANT EXECUTE ON FUNCTION public.hr_set_task_status(uuid, hr_task_status) TO authenticated;

-- ════════════════════════════════════════════════════════════
-- 9. Semilla: concepto "Proceso de entrevista" con sus 6 pasos (global),
--    solo si no existe ya un concepto global con ese nombre.
-- ════════════════════════════════════════════════════════════
DO $$
DECLARE v_concept uuid;
BEGIN
  SELECT id INTO v_concept
    FROM public.hr_request_concepts
   WHERE company_id IS NULL AND name = 'Proceso de entrevista'
   LIMIT 1;

  IF v_concept IS NULL THEN
    INSERT INTO public.hr_request_concepts (company_id, name, description)
    VALUES (NULL, 'Proceso de entrevista',
            'Reclutamiento y selección: desde publicar la oferta hasta entregar los candidatos finalistas.')
    RETURNING id INTO v_concept;

    INSERT INTO public.hr_concept_template_items (concept_id, position, title, description, notify_client) VALUES
      (v_concept, 1, 'Subir oferta',            'Publicar la vacante en los canales acordados.',            true),
      (v_concept, 2, 'Elegir perfiles',         'Preseleccionar hojas de vida que cumplen el perfil.',      true),
      (v_concept, 3, 'Primera entrevista',      'Entrevista inicial con los candidatos preseleccionados.',  true),
      (v_concept, 4, 'Pruebas',                 'Aplicar pruebas técnicas / psicotécnicas.',                true),
      (v_concept, 5, 'Segunda entrevista',      'Entrevista final con los mejores candidatos.',             true),
      (v_concept, 6, 'Entregar candidatos',     'Entregar al cliente los candidatos finalistas.',           true);
  END IF;
END $$;
