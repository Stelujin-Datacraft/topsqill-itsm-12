-- Entity Management stores form field config as a JSON string.
-- The calculation link trigger must read the query from that string,
-- otherwise answer changes never recalculate the questionnaire score.

CREATE OR REPLACE FUNCTION public.track_form_calculation_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cfg jsonb;
  query text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    DELETE FROM public.form_calculation_links WHERE field_id = OLD.id;
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.field_type = 'query-field' THEN
    cfg := CASE
      WHEN jsonb_typeof(NEW.custom_config) = 'string' THEN (NEW.custom_config #>> '{}')::jsonb
      ELSE NEW.custom_config
    END;
    query := cfg ->> 'query';
    IF query ~* '^\s*UPDATE\s+FORM\s' THEN
      INSERT INTO public.form_calculation_links(form_id, field_id)
      SELECT DISTINCT m[1]::uuid, NEW.id
      FROM regexp_matches(query, '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})', 'g') AS m
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Calculation links were not updated: %', SQLERRM;
  RETURN NULL;
END;
$$;

INSERT INTO public.form_calculation_links(form_id, field_id)
SELECT DISTINCT m[1]::uuid, f.id
FROM public.form_fields f
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN jsonb_typeof(f.custom_config) = 'string' THEN (f.custom_config #>> '{}')::jsonb
    ELSE f.custom_config
  END AS cfg
) parsed
CROSS JOIN LATERAL regexp_matches(parsed.cfg ->> 'query', '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})', 'g') AS m
WHERE f.field_type = 'query-field'
  AND parsed.cfg ->> 'query' ~* '^\s*UPDATE\s+FORM\s'
ON CONFLICT DO NOTHING;
