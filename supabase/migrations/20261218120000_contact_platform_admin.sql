-- Make contact@topsqill.com a vendor operator, and let existing operators add more.

INSERT INTO public.platform_admins (user_id, note)
SELECT id, 'Requested platform operator'
FROM public.user_profiles
WHERE lower(email) = 'contact@topsqill.com'
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.platform_add_admin(_email text, _note text DEFAULT '')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _id uuid;
  _normalized text := lower(trim(COALESCE(_email, '')));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only platform administrators can add operators';
  END IF;

  IF _normalized IS NULL OR _normalized = '' OR position('@' IN _normalized) = 0 THEN
    RAISE EXCEPTION 'A valid email is required';
  END IF;

  SELECT id INTO _id
  FROM public.user_profiles
  WHERE lower(email) = _normalized
  LIMIT 1;

  IF _id IS NULL THEN
    RAISE EXCEPTION 'No user account for %', _normalized;
  END IF;

  INSERT INTO public.platform_admins (user_id, note)
  VALUES (_id, COALESCE(NULLIF(trim(_note), ''), 'Added by platform admin'))
  ON CONFLICT (user_id) DO UPDATE
    SET note = EXCLUDED.note;

  RETURN _id;
END;
$$;

REVOKE ALL ON FUNCTION public.platform_add_admin(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_add_admin(text, text) TO authenticated, service_role;
