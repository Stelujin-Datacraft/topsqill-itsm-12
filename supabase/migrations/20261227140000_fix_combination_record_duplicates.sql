-- Read cross-reference values stored as arrays, objects, or reference strings.
-- Return one row per scanned submission so callers can paginate through every record.
CREATE OR REPLACE FUNCTION public.get_form_combination_keys(
  p_form_id uuid,
  p_field_ids text[],
  p_limit integer DEFAULT 1000,
  p_offset integer DEFAULT 0
)
RETURNS TABLE(combo_key text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
    SELECT string_agg(ref_id, '|' ORDER BY ref_id COLLATE "C")
    FROM (
      SELECT NULLIF(
        CASE jsonb_typeof(link.value)
          WHEN 'object' THEN COALESCE(
            NULLIF(link.value ->> 'submission_ref_id', ''),
            NULLIF(link.value ->> 'submissionRefId', ''),
            NULLIF(link.value ->> 'ref_id', ''),
            NULLIF(link.value ->> 'refId', ''),
            NULLIF(link.value ->> 'id', '')
          )
          WHEN 'string' THEN link.value #>> '{}'
          WHEN 'number' THEN link.value #>> '{}'
          ELSE NULL
        END,
        ''
      ) AS ref_id
      FROM unnest(p_field_ids) AS fields(field_id)
      CROSS JOIN LATERAL (
        SELECT CASE
          WHEN jsonb_typeof(page.submission_data -> fields.field_id) = 'array'
            THEN page.submission_data -> fields.field_id -> 0
          ELSE page.submission_data -> fields.field_id
        END AS value
      ) link
    ) parts
    WHERE ref_id IS NOT NULL
  ) AS combo_key
  FROM (
    SELECT fs.id, fs.submission_data
    FROM public.form_submissions fs
    WHERE fs.form_id = p_form_id
    ORDER BY fs.id
    LIMIT GREATEST(1, LEAST(p_limit, 1000))
    OFFSET GREATEST(0, p_offset)
  ) page
  ORDER BY page.id;
$$;
