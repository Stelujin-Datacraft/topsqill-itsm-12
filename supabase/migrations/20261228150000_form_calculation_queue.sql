-- Recalculate dependent fields after any write to form_submissions, whatever made it:
-- SQL queries, workflows, data feeds, the API, edge functions, or the app.

-- Forms that calculations belong to or read from. Keeps writes to every other form free of extra work.
CREATE TABLE IF NOT EXISTS public.form_calculation_links (
  form_id uuid NOT NULL,
  field_id uuid NOT NULL,
  PRIMARY KEY (form_id, field_id)
);
CREATE INDEX IF NOT EXISTS form_calculation_links_field_idx ON public.form_calculation_links(field_id);

-- One row per changed record, so repeated writes to a record are calculated once.
CREATE TABLE IF NOT EXISTS public.form_calculation_queue (
  submission_id uuid PRIMARY KEY,
  form_id uuid NOT NULL,
  is_new boolean NOT NULL DEFAULT false,
  is_deleted boolean NOT NULL DEFAULT false,
  changed jsonb NOT NULL DEFAULT '{}'::jsonb,   -- changed field or column -> time in ms
  previous jsonb NOT NULL DEFAULT '{}'::jsonb,  -- earlier links, to refresh records that are no longer linked
  queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL DEFAULT 1,
  claimed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS form_calculation_queue_queued_idx ON public.form_calculation_queue(queued_at);

-- One worker at a time, so two workers never overwrite each other's results.
CREATE TABLE IF NOT EXISTS public.form_calculation_worker (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  owner text,
  expires_at timestamptz
);
INSERT INTO public.form_calculation_worker(id) VALUES (1) ON CONFLICT DO NOTHING;

ALTER TABLE public.form_calculation_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_calculation_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_calculation_worker ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.form_calculation_links, public.form_calculation_queue, public.form_calculation_worker FROM anon, authenticated;
GRANT ALL ON public.form_calculation_links, public.form_calculation_queue, public.form_calculation_worker TO service_role;

CREATE OR REPLACE FUNCTION public.track_form_calculation_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    DELETE FROM public.form_calculation_links WHERE field_id = OLD.id;
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.field_type = 'query-field'
     AND NEW.custom_config ->> 'query' ~* '^\s*UPDATE\s+FORM\s' THEN
    INSERT INTO public.form_calculation_links(form_id, field_id)
    SELECT DISTINCT m[1]::uuid, NEW.id
    FROM regexp_matches(NEW.custom_config ->> 'query', '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})', 'g') AS m
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS form_calculation_links_insert ON public.form_fields;
CREATE TRIGGER form_calculation_links_insert AFTER INSERT ON public.form_fields
  FOR EACH ROW WHEN (NEW.field_type = 'query-field') EXECUTE FUNCTION public.track_form_calculation_links();
DROP TRIGGER IF EXISTS form_calculation_links_update ON public.form_fields;
CREATE TRIGGER form_calculation_links_update AFTER UPDATE ON public.form_fields
  FOR EACH ROW WHEN ((NEW.field_type = 'query-field' OR OLD.field_type = 'query-field')
    AND (NEW.field_type, NEW.custom_config) IS DISTINCT FROM (OLD.field_type, OLD.custom_config))
  EXECUTE FUNCTION public.track_form_calculation_links();
DROP TRIGGER IF EXISTS form_calculation_links_delete ON public.form_fields;
CREATE TRIGGER form_calculation_links_delete AFTER DELETE ON public.form_fields
  FOR EACH ROW WHEN (OLD.field_type = 'query-field') EXECUTE FUNCTION public.track_form_calculation_links();

INSERT INTO public.form_calculation_links(form_id, field_id)
SELECT DISTINCT m[1]::uuid, f.id
FROM public.form_fields f,
  LATERAL regexp_matches(f.custom_config ->> 'query', '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})', 'g') AS m
WHERE f.field_type = 'query-field' AND f.custom_config ->> 'query' ~* '^\s*UPDATE\s+FORM\s'
ON CONFLICT DO NOTHING;

-- Values that hold record ids, so removed links can be followed.
CREATE OR REPLACE FUNCTION public.form_calculation_link_values(p_data jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  FROM jsonb_each(CASE WHEN jsonb_typeof(p_data) = 'object' THEN p_data ELSE '{}'::jsonb END) e
  WHERE jsonb_typeof(e.value) IN ('array', 'object', 'string')
    AND e.value::text ~ '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-'
$$;

CREATE OR REPLACE FUNCTION public.queue_form_calculations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  at_ms bigint := (extract(epoch FROM clock_timestamp()) * 1000)::bigint;
BEGIN
  -- Results written by the calculation engine are followed by the engine itself.
  IF current_setting('app.form_calculations', true) = 'skip' THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.form_calculation_queue AS q (submission_id, form_id, is_new)
    SELECT n.id, n.form_id, true
    FROM new_rows n
    WHERE EXISTS (SELECT 1 FROM public.form_calculation_links l WHERE l.form_id = n.form_id)
    ORDER BY n.id
    ON CONFLICT (submission_id) DO UPDATE
      SET is_new = true, is_deleted = false, queued_at = clock_timestamp(), version = q.version + 1, attempts = 0;

  ELSIF TG_OP = 'UPDATE' THEN
    INSERT INTO public.form_calculation_queue AS q (submission_id, form_id, changed, previous)
    SELECT n.id, n.form_id, c.changed, c.previous
    FROM new_rows n
    JOIN old_rows o ON o.id = n.id
    CROSS JOIN LATERAL (
      SELECT jsonb_object_agg(d.key, at_ms) AS changed,
             public.form_calculation_link_values(COALESCE(jsonb_object_agg(d.key, d.old_value) FILTER (WHERE d.old_value IS NOT NULL), '{}'::jsonb)) AS previous
      FROM (
        SELECT k.key, o.submission_data -> k.key AS old_value
        FROM jsonb_object_keys(
          (CASE WHEN jsonb_typeof(o.submission_data) = 'object' THEN o.submission_data ELSE '{}'::jsonb END)
          || (CASE WHEN jsonb_typeof(n.submission_data) = 'object' THEN n.submission_data ELSE '{}'::jsonb END)) AS k(key)
        WHERE o.submission_data -> k.key IS DISTINCT FROM n.submission_data -> k.key
        UNION ALL SELECT 'approval_status', NULL WHERE o.approval_status IS DISTINCT FROM n.approval_status
        UNION ALL SELECT 'submitted_by', NULL WHERE o.submitted_by IS DISTINCT FROM n.submitted_by
        UNION ALL SELECT 'submitted_at', NULL WHERE o.submitted_at IS DISTINCT FROM n.submitted_at
        UNION ALL SELECT 'submission_ref_id', NULL WHERE o.submission_ref_id IS DISTINCT FROM n.submission_ref_id
      ) d
    ) c
    WHERE c.changed IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.form_calculation_links l WHERE l.form_id = n.form_id)
    ORDER BY n.id
    ON CONFLICT (submission_id) DO UPDATE
      SET changed = q.changed || EXCLUDED.changed, previous = EXCLUDED.previous || q.previous,
          queued_at = clock_timestamp(), version = q.version + 1, attempts = 0;

  ELSE
    INSERT INTO public.form_calculation_queue AS q (submission_id, form_id, is_deleted, previous)
    SELECT o.id, o.form_id, true, public.form_calculation_link_values(o.submission_data)
    FROM old_rows o
    WHERE EXISTS (SELECT 1 FROM public.form_calculation_links l WHERE l.form_id = o.form_id)
    ORDER BY o.id
    ON CONFLICT (submission_id) DO UPDATE
      SET is_deleted = true, previous = EXCLUDED.previous || q.previous,
          queued_at = clock_timestamp(), version = q.version + 1, attempts = 0;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A calculation problem must never stop a record from being saved.
  RAISE WARNING 'Calculations were not queued: %', SQLERRM;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS form_calculation_queue_insert ON public.form_submissions;
CREATE TRIGGER form_calculation_queue_insert AFTER INSERT ON public.form_submissions
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.queue_form_calculations();
DROP TRIGGER IF EXISTS form_calculation_queue_update ON public.form_submissions;
CREATE TRIGGER form_calculation_queue_update AFTER UPDATE ON public.form_submissions
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.queue_form_calculations();
DROP TRIGGER IF EXISTS form_calculation_queue_delete ON public.form_submissions;
CREATE TRIGGER form_calculation_queue_delete AFTER DELETE ON public.form_submissions
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.queue_form_calculations();

-- Take the next changed records. Returns nothing while another worker holds the lease.
CREATE OR REPLACE FUNCTION public.claim_form_calculations(p_owner text, p_limit integer DEFAULT 200)
RETURNS SETOF public.form_calculation_queue LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.form_calculation_queue WHERE claimed_at IS NULL OR claimed_at < now() - interval '2 minutes') THEN
    RETURN;
  END IF;
  UPDATE public.form_calculation_worker SET owner = p_owner, expires_at = now() + interval '2 minutes'
  WHERE id = 1 AND (owner IS NULL OR owner = p_owner OR expires_at < now());
  IF NOT FOUND THEN
    RETURN;
  END IF;
  RETURN QUERY
  UPDATE public.form_calculation_queue q SET claimed_at = now(), attempts = q.attempts + 1
  WHERE q.submission_id IN (
    SELECT x.submission_id FROM public.form_calculation_queue x
    WHERE x.claimed_at IS NULL OR x.claimed_at < now() - interval '2 minutes'
    ORDER BY x.queued_at LIMIT p_limit FOR UPDATE SKIP LOCKED
  )
  RETURNING q.*;
END;
$$;

-- Remove finished records. A record that changed again while it was calculated goes back in the queue.
CREATE OR REPLACE FUNCTION public.finish_form_calculations(p_owner text, p_done jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.form_calculation_queue q
  USING jsonb_to_recordset(p_done) AS d(id uuid, version integer)
  WHERE q.submission_id = d.id AND q.version = d.version;
  UPDATE public.form_calculation_queue q SET claimed_at = NULL
  FROM jsonb_to_recordset(p_done) AS d(id uuid, version integer)
  WHERE q.submission_id = d.id;
  UPDATE public.form_calculation_worker SET owner = NULL, expires_at = NULL WHERE id = 1 AND owner = p_owner;
END;
$$;

-- Save results without queueing them again. `was` holds the values the results replace, so a newer result is never overwritten.
CREATE OR REPLACE FUNCTION public.apply_form_calculations(p_form_id uuid, p_changes jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n integer;
BEGIN
  PERFORM set_config('app.form_calculations', 'skip', true);
  UPDATE public.form_submissions s
  SET submission_data = COALESCE(s.submission_data, '{}'::jsonb) || c.changes
  FROM jsonb_to_recordset(p_changes) AS c(id uuid, changes jsonb, was jsonb)
  WHERE s.id = c.id AND s.form_id = p_form_id
    AND EXISTS (SELECT 1 FROM jsonb_each(c.changes) e WHERE s.submission_data -> e.key IS DISTINCT FROM e.value)
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_each(COALESCE(c.was, '{}'::jsonb)) w
      WHERE CASE WHEN jsonb_typeof(s.submission_data -> w.key) = 'number' AND jsonb_typeof(w.value) = 'number'
        THEN (s.submission_data ->> w.key)::float8 <> (w.value #>> '{}')::float8
        ELSE COALESCE(s.submission_data -> w.key, 'null'::jsonb) <> w.value END);
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('app.form_calculations', '', true);
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.track_form_calculation_links() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.queue_form_calculations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.form_calculation_link_values(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_form_calculations(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_form_calculations(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_form_calculations(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_form_calculations(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_form_calculations(text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_form_calculations(uuid, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
