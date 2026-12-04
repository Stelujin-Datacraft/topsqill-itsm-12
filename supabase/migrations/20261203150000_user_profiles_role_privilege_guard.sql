-- Stop privilege escalation via user_profiles.role / organization_id.
-- Authenticated users may still update their own name/contact fields.
-- Organization admins may update member profiles (including org role).

CREATE OR REPLACE FUNCTION public.guard_user_profile_privilege()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    -- service_role and other non-user contexts have auth.uid() IS NULL
    IF auth.uid() IS NULL THEN
      RETURN NEW;
    END IF;
    IF NOT public.is_org_admin_of(OLD.organization_id) THEN
      RAISE EXCEPTION 'Only organization administrators can change user role or organization'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_user_profile_privilege ON public.user_profiles;
CREATE TRIGGER trg_guard_user_profile_privilege
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_user_profile_privilege();

DROP POLICY IF EXISTS "Org admins can update member profiles" ON public.user_profiles;
CREATE POLICY "Org admins can update member profiles"
ON public.user_profiles
FOR UPDATE
TO authenticated
USING (public.is_org_admin_of(organization_id))
WITH CHECK (public.is_org_admin_of(organization_id));
