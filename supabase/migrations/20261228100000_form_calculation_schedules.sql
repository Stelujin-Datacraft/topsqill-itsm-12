-- Background recalculation of form calculations.
CREATE TABLE IF NOT EXISTS public.form_calculation_schedules (
  form_id uuid PRIMARY KEY REFERENCES public.forms(id) ON DELETE CASCADE,
  schedule_key text NOT NULL,
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_status text,
  running_since timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS form_calculation_schedules_next_idx ON public.form_calculation_schedules(next_run_at);

CREATE TABLE IF NOT EXISTS public.form_calculation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  source text NOT NULL,
  status text NOT NULL DEFAULT 'running',
  actor_id uuid,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  processed integer NOT NULL DEFAULT 0,
  updated integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX IF NOT EXISTS form_calculation_runs_form_idx ON public.form_calculation_runs(form_id, started_at DESC);

ALTER TABLE public.form_calculation_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_calculation_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.form_calculation_schedules FROM anon, authenticated;
REVOKE ALL ON public.form_calculation_runs FROM anon, authenticated;
GRANT ALL ON public.form_calculation_schedules TO service_role;
GRANT ALL ON public.form_calculation_runs TO service_role;

-- Read records of one form in id order without sorting the whole form.
CREATE INDEX IF NOT EXISTS form_submissions_form_id_id_idx ON public.form_submissions(form_id, id);
CREATE INDEX IF NOT EXISTS form_fields_query_field_idx ON public.form_fields(form_id) WHERE field_type = 'query-field';

-- Merge calculated values into many records in one statement, keeping every other field.
CREATE OR REPLACE FUNCTION public.apply_form_calculations(p_form_id uuid, p_changes jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n integer;
BEGIN
  UPDATE public.form_submissions s
  SET submission_data = COALESCE(s.submission_data, '{}'::jsonb) || c.changes
  FROM jsonb_to_recordset(p_changes) AS c(id uuid, changes jsonb)
  WHERE s.id = c.id AND s.form_id = p_form_id
    AND EXISTS (SELECT 1 FROM jsonb_each(c.changes) e WHERE s.submission_data -> e.key IS DISTINCT FROM e.value);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_form_calculations(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_form_calculations(uuid, jsonb) TO service_role;
