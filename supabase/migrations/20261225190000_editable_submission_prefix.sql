-- Record IDs use an editable form prefix instead of the first three characters
-- of forms.reference_id. Asset Register IDs become ASSRE1102002, and the prefix
-- can be changed later. forms.reference_id stays the stable library identity.

ALTER TABLE public.forms
  ADD COLUMN IF NOT EXISTS submission_prefix text;

CREATE OR REPLACE FUNCTION public.normalize_submission_prefix(raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT NULLIF(left(regexp_replace(upper(coalesce(raw, '')), '[^A-Z0-9]', '', 'g'), 12), '');
$$;

CREATE OR REPLACE FUNCTION public.derive_submission_prefix(form_name text, form_reference_id text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  clean_name text;
  words text[];
  word_count integer;
  prefix text := '';
  i integer;
  fallback text;
BEGIN
  clean_name := regexp_replace(upper(btrim(coalesce(form_name, ''))), '[^A-Z0-9[:space:]]', '', 'g');
  words := regexp_split_to_array(clean_name, '\s+');
  words := ARRAY(SELECT word FROM unnest(words) AS word WHERE word <> '');
  word_count := coalesce(array_length(words, 1), 0);

  IF word_count = 0 THEN
    fallback := regexp_replace(upper(coalesce(form_reference_id, 'FORM')), '[^A-Z0-9]', '', 'g');
    RETURN rpad(left(coalesce(NULLIF(fallback, ''), 'FORMX'), 5), 5, 'X');
  END IF;

  IF word_count = 1 THEN
    RETURN rpad(left(words[1], 5), 5, 'X');
  END IF;

  IF word_count = 2 THEN
    RETURN left(rpad(left(words[1], 3) || left(words[2], 2), 5, 'X'), 5);
  END IF;

  prefix := left(words[1], 2);
  FOR i IN 2..least(word_count, 4) LOOP
    prefix := prefix || left(words[i], 1);
  END LOOP;
  RETURN left(rpad(prefix, 5, 'X'), 5);
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_submission_prefix(saved_prefix text, form_name text, form_reference_id text DEFAULT NULL)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN length(coalesce(public.normalize_submission_prefix(saved_prefix), '')) >= 2
      THEN public.normalize_submission_prefix(saved_prefix)
    ELSE public.derive_submission_prefix(form_name, form_reference_id)
  END;
$$;

CREATE OR REPLACE FUNCTION public.replace_submission_ref_everywhere(old_id text, new_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  col record;
BEGIN
  IF old_id IS NULL OR new_id IS NULL OR old_id = new_id THEN
    RETURN;
  END IF;

  FOR col IN
    SELECT c.table_name, c.column_name, c.data_type, c.udt_name
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema
     AND t.table_name = c.table_name
    WHERE c.table_schema = 'public'
      AND t.table_type = 'BASE TABLE'
      AND NOT (c.table_name = 'form_submissions' AND c.column_name = 'submission_ref_id')
      AND c.data_type IN ('text', 'character varying', 'json', 'jsonb')
  LOOP
    IF col.data_type IN ('json', 'jsonb') THEN
      EXECUTE format(
        'UPDATE public.%I SET %I = replace(%I::text, $1, $2)::%s WHERE %I::text LIKE %L',
        col.table_name,
        col.column_name,
        col.column_name,
        col.udt_name,
        col.column_name,
        '%' || old_id || '%'
      ) USING old_id, new_id;
    ELSE
      EXECUTE format(
        'UPDATE public.%I SET %I = replace(%I, $1, $2) WHERE %I LIKE %L',
        col.table_name,
        col.column_name,
        col.column_name,
        col.column_name,
        '%' || old_id || '%'
      ) USING old_id, new_id;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.rewrite_form_submission_ids(p_form_id uuid, p_old_prefix text, p_new_prefix text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  rec record;
  new_id text;
  old_prefix text := public.normalize_submission_prefix(p_old_prefix);
  new_prefix text := public.normalize_submission_prefix(p_new_prefix);
  reference_prefix text;
BEGIN
  IF p_form_id IS NULL OR new_prefix IS NULL OR length(new_prefix) < 2 THEN
    RETURN;
  END IF;

  SELECT upper(left(coalesce(reference_id, ''), 3))
    INTO reference_prefix
  FROM public.forms
  WHERE id = p_form_id;

  FOR rec IN
    SELECT id, submission_ref_id
    FROM public.form_submissions
    WHERE form_id = p_form_id
      AND submission_ref_id IS NOT NULL
    ORDER BY submitted_at, id
  LOOP
    new_id := NULL;

    IF old_prefix IS NOT NULL
       AND upper(rec.submission_ref_id) LIKE old_prefix || '%'
       AND substr(rec.submission_ref_id, length(old_prefix) + 1) ~ '^[0-9]{7,}$' THEN
      new_id := new_prefix || substr(rec.submission_ref_id, length(old_prefix) + 1);
    ELSIF rec.submission_ref_id ~ '^[A-Za-z0-9]{3}[0-9]{7,}$'
       AND (
         reference_prefix IS NULL
         OR reference_prefix = ''
         OR upper(left(rec.submission_ref_id, 3)) = reference_prefix
       ) THEN
      new_id := new_prefix || substr(rec.submission_ref_id, 4);
    END IF;

    IF new_id IS NULL OR upper(new_id) = upper(rec.submission_ref_id) THEN
      CONTINUE;
    END IF;

    UPDATE public.form_submissions
    SET submission_ref_id = new_id
    WHERE id = rec.id
    RETURNING submission_ref_id INTO new_id;

    PERFORM public.replace_submission_ref_everywhere(rec.submission_ref_id, new_id);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.forms_assign_submission_prefix()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.submission_prefix := public.resolve_submission_prefix(NEW.submission_prefix, NEW.name, NEW.reference_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS forms_assign_submission_prefix ON public.forms;
CREATE TRIGGER forms_assign_submission_prefix
  BEFORE INSERT ON public.forms
  FOR EACH ROW
  EXECUTE FUNCTION public.forms_assign_submission_prefix();

CREATE OR REPLACE FUNCTION public.forms_rewrite_submission_prefix()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  next_prefix text;
BEGIN
  next_prefix := public.resolve_submission_prefix(NEW.submission_prefix, NEW.name, NEW.reference_id);
  NEW.submission_prefix := next_prefix;

  IF TG_OP = 'UPDATE'
     AND next_prefix IS DISTINCT FROM public.normalize_submission_prefix(OLD.submission_prefix) THEN
    PERFORM public.rewrite_form_submission_ids(NEW.id, OLD.submission_prefix, next_prefix);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS forms_rewrite_submission_prefix ON public.forms;
CREATE TRIGGER forms_rewrite_submission_prefix
  BEFORE UPDATE OF submission_prefix ON public.forms
  FOR EACH ROW
  EXECUTE FUNCTION public.forms_rewrite_submission_prefix();

CREATE OR REPLACE FUNCTION public.generate_submission_ref_id(form_ref_id text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  target_form_id uuid;
BEGIN
  SELECT f.id
    INTO target_form_id
  FROM public.forms f
  WHERE f.reference_id = form_ref_id
  ORDER BY f.created_at
  LIMIT 1;

  IF target_form_id IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN public.generate_submission_ref_id_for_form(target_form_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_submission_ref_id_for_form(p_form_id uuid)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  form_prefix text;
  date_part text;
  serial_number integer;
  legacy_prefix text;
BEGIN
  SELECT
    public.resolve_submission_prefix(f.submission_prefix, f.name, f.reference_id),
    upper(left(coalesce(f.reference_id, ''), 3))
  INTO form_prefix, legacy_prefix
  FROM public.forms f
  WHERE f.id = p_form_id;

  IF form_prefix IS NULL THEN
    RETURN NULL;
  END IF;

  date_part := to_char(CURRENT_DATE, 'MMDD');

  SELECT COALESCE(MAX(serial), 0) + 1
  INTO serial_number
  FROM (
    SELECT CASE
      WHEN upper(fs.submission_ref_id) ~ ('^' || form_prefix || date_part || '[0-9]+$')
        THEN substr(fs.submission_ref_id, length(form_prefix || date_part) + 1)::integer
      WHEN fs.form_id = p_form_id
        AND legacy_prefix <> ''
        AND upper(fs.submission_ref_id) ~ ('^' || legacy_prefix || date_part || '[0-9]+$')
        THEN right(fs.submission_ref_id, 3)::integer
      ELSE NULL
    END AS serial
    FROM public.form_submissions fs
  ) numbered;

  RETURN form_prefix || date_part || lpad(serial_number::text, 3, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_generate_submission_ref_id()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.submission_ref_id IS NULL THEN
    NEW.submission_ref_id := public.generate_submission_ref_id_for_form(NEW.form_id);
  END IF;
  RETURN NEW;
END;
$$;

UPDATE public.forms
SET submission_prefix = public.derive_submission_prefix(name, reference_id)
WHERE submission_prefix IS NULL OR btrim(submission_prefix) = '';

DO $$
DECLARE
  form_row record;
BEGIN
  FOR form_row IN
    SELECT id, submission_prefix, reference_id
    FROM public.forms
  LOOP
    PERFORM public.rewrite_form_submission_ids(
      form_row.id,
      upper(left(coalesce(form_row.reference_id, ''), 3)),
      form_row.submission_prefix
    );
  END LOOP;
END $$;

ALTER TABLE public.forms
  ALTER COLUMN submission_prefix SET NOT NULL;

NOTIFY pgrst, 'reload schema';
