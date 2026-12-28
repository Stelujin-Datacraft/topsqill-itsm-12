-- Populate queue ownership from the workflow so jobs appear in the project queue monitor.
CREATE OR REPLACE FUNCTION public.fill_workflow_queue_scope()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  SELECT w.project_id, COALESCE(w.organization_id, p.organization_id)
    INTO NEW.project_id, NEW.organization_id
  FROM public.workflows w
  LEFT JOIN public.projects p ON p.id = w.project_id
  WHERE w.id = NEW.workflow_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS fill_workflow_queue_scope ON public.workflow_queue;
CREATE TRIGGER fill_workflow_queue_scope
BEFORE INSERT ON public.workflow_queue
FOR EACH ROW EXECUTE FUNCTION public.fill_workflow_queue_scope();

UPDATE public.workflow_queue q
SET project_id = w.project_id,
    organization_id = COALESCE(w.organization_id, p.organization_id)
FROM public.workflows w
LEFT JOIN public.projects p ON p.id = w.project_id
WHERE q.workflow_id = w.id
  AND (q.project_id IS NULL OR q.organization_id IS NULL);

ALTER TABLE public.workflow_executions DROP CONSTRAINT IF EXISTS workflow_executions_status_check;
ALTER TABLE public.workflow_executions ADD CONSTRAINT workflow_executions_status_check
  CHECK (status = ANY (ARRAY['running','completed','failed','paused','waiting','cancelled']));

CREATE TABLE IF NOT EXISTS public.workflow_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id uuid NOT NULL REFERENCES public.workflows(id) ON DELETE CASCADE,
  -- The designer deletes and reinserts nodes when saving; retain schedule state across saves.
  start_node_id uuid NOT NULL UNIQUE,
  schedule_key text NOT NULL,
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_status text,
  last_error text,
  paused boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workflow_job_history (
  id bigserial PRIMARY KEY,
  workflow_id uuid NOT NULL REFERENCES public.workflows(id) ON DELETE CASCADE,
  project_id uuid,
  organization_id uuid,
  queue_id uuid,
  execution_id uuid,
  submission_id uuid,
  event text NOT NULL,
  status text,
  actor_id uuid,
  message text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS workflow_job_history_project_idx ON public.workflow_job_history(project_id, id DESC);
CREATE INDEX IF NOT EXISTS workflow_job_history_workflow_idx ON public.workflow_job_history(workflow_id, id DESC);
CREATE INDEX IF NOT EXISTS workflow_job_history_execution_idx ON public.workflow_job_history(execution_id, id DESC);
CREATE INDEX IF NOT EXISTS workflow_job_history_queue_idx ON public.workflow_job_history(queue_id, id DESC);
CREATE INDEX IF NOT EXISTS workflow_queue_project_created_idx ON public.workflow_queue(project_id, created_at DESC);

ALTER TABLE public.workflow_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_job_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workflow_schedules FROM anon, authenticated;
REVOKE ALL ON public.workflow_job_history FROM anon, authenticated;
GRANT ALL ON public.workflow_schedules TO service_role;
GRANT ALL ON public.workflow_job_history TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.workflow_job_history_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.record_workflow_job_history()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  w record;
  qid uuid;
  eid uuid;
  sid uuid;
  ev text;
  msg text;
  info jsonb := '{}'::jsonb;
BEGIN
  SELECT wf.id, wf.project_id, COALESCE(wf.organization_id, p.organization_id) AS organization_id
    INTO w
  FROM public.workflows wf
  LEFT JOIN public.projects p ON p.id = wf.project_id
  WHERE wf.id = NEW.workflow_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  IF TG_TABLE_NAME = 'workflow_queue' THEN
    IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
    qid := NEW.id;
    eid := NEW.execution_id;
    sid := NEW.submission_id;
    ev := CASE NEW.status
      WHEN 'pending' THEN CASE WHEN TG_OP = 'INSERT' THEN 'queued' ELSE 'requeued' END
      WHEN 'processing' THEN 'processing'
      ELSE 'queue_' || NEW.status END;
    msg := NEW.last_error;
    info := jsonb_build_object(
      'source', NEW.trigger_source,
      'retryCount', NEW.retry_count,
      'nextRetryAt', NEW.next_retry_at,
      'parentExecutionId', NEW.trigger_data->'parentExecutionId',
      'originalExecutionId', NEW.trigger_data->'originalExecutionId'
    );
  ELSE
    IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
    eid := NEW.id;
    sid := COALESCE(NEW.form_submission_id, NEW.trigger_submission_id);
    SELECT id INTO qid FROM public.workflow_queue WHERE execution_id = NEW.id LIMIT 1;
    ev := 'execution_' || NEW.status;
    msg := NEW.error_message;
    info := jsonb_build_object(
      'currentNodeId', NEW.current_node_id,
      'source', NEW.trigger_data->>'triggerSource',
      'parentExecutionId', NEW.trigger_data->'parentExecutionId',
      'originalExecutionId', NEW.trigger_data->'originalExecutionId'
    );
  END IF;

  INSERT INTO public.workflow_job_history
    (workflow_id, project_id, organization_id, queue_id, execution_id, submission_id, event, status, actor_id, message, details)
  VALUES (
    NEW.workflow_id, w.project_id, w.organization_id, qid, eid, sid, ev, NEW.status,
    CASE WHEN COALESCE(NEW.trigger_data->>'actorId','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (NEW.trigger_data->>'actorId')::uuid ELSE NULL END,
    msg, info
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS record_workflow_queue_history ON public.workflow_queue;
CREATE TRIGGER record_workflow_queue_history
AFTER INSERT OR UPDATE OF status ON public.workflow_queue
FOR EACH ROW EXECUTE FUNCTION public.record_workflow_job_history();

DROP TRIGGER IF EXISTS record_workflow_execution_history ON public.workflow_executions;
CREATE TRIGGER record_workflow_execution_history
AFTER INSERT OR UPDATE OF status ON public.workflow_executions
FOR EACH ROW EXECUTE FUNCTION public.record_workflow_job_history();

-- Preserve a starting history entry for executions that existed before this migration.
INSERT INTO public.workflow_job_history
  (workflow_id, project_id, organization_id, queue_id, execution_id, submission_id, event, status, message, created_at)
SELECT e.workflow_id, w.project_id, COALESCE(w.organization_id, p.organization_id),
       (SELECT q.id FROM public.workflow_queue q WHERE q.execution_id = e.id LIMIT 1),
       e.id, COALESCE(e.form_submission_id, e.trigger_submission_id),
       'execution_' || e.status, e.status, e.error_message,
       COALESCE(e.completed_at, e.started_at)
FROM public.workflow_executions e
JOIN public.workflows w ON w.id = e.workflow_id
LEFT JOIN public.projects p ON p.id = w.project_id
WHERE NOT EXISTS (SELECT 1 FROM public.workflow_job_history h WHERE h.execution_id = e.id);

NOTIFY pgrst, 'reload schema';
