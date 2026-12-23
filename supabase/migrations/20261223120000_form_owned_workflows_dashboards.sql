-- Optional form ownership for workflows and dashboards.
-- Project-level lists stay as they are: form_id is nullable, ON DELETE SET NULL,
-- and existing rows keep working with form_id NULL.

ALTER TABLE public.workflows
  ADD COLUMN IF NOT EXISTS form_id uuid REFERENCES public.forms(id) ON DELETE SET NULL;

ALTER TABLE public.dashboards
  ADD COLUMN IF NOT EXISTS form_id uuid REFERENCES public.forms(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS workflows_form_id_idx
  ON public.workflows (form_id)
  WHERE form_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS dashboards_form_id_idx
  ON public.dashboards (form_id)
  WHERE form_id IS NOT NULL;

-- Backfill a workflow only when it has exactly one trigger form.
UPDATE public.workflows w
SET form_id = t.source_form_id
FROM (
  SELECT target_workflow_id, MIN(source_form_id) AS source_form_id
  FROM public.workflow_triggers
  WHERE source_form_id IS NOT NULL
  GROUP BY target_workflow_id
  HAVING COUNT(DISTINCT source_form_id) = 1
) t
WHERE w.id = t.target_workflow_id
  AND w.form_id IS NULL;
