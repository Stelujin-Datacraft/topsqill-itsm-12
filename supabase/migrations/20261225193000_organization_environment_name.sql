-- Organization branding can include a short environment label such as Dev, QA, or Prod.

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS environment_name text;

ALTER TABLE public.organizations
  DROP CONSTRAINT IF EXISTS organizations_environment_name_length;

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_environment_name_length
  CHECK (environment_name IS NULL OR char_length(btrim(environment_name)) BETWEEN 1 AND 24);

-- The previous organization update policy reads auth.users, which the signed-in
-- role cannot select. That error blocks every organization save, including logo
-- and environment name. Compare against the caller's profile instead.
CREATE OR REPLACE FUNCTION public.is_current_user_org_admin_email(org_admin_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles
    WHERE id = auth.uid()
      AND lower(email) = lower(org_admin_email)
  );
$$;

DROP POLICY IF EXISTS "Organization admins can update their organization" ON public.organizations;
CREATE POLICY "Organization admins can update their organization"
ON public.organizations
FOR UPDATE
USING (public.is_current_user_org_admin_email(admin_email))
WITH CHECK (public.is_current_user_org_admin_email(admin_email));

-- Sidebar logos use the public object URL, so the logo bucket must be readable.
UPDATE storage.buckets
SET public = true
WHERE id = 'organization-logos';

DROP POLICY IF EXISTS "Public can view organization logos" ON storage.objects;
CREATE POLICY "Public can view organization logos"
ON storage.objects FOR SELECT
USING (bucket_id = 'organization-logos');

NOTIFY pgrst, 'reload schema';
