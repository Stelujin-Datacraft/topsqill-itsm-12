-- Organisation admins can start a 14-day trial or request paid access to a
-- module, catalog solution, or plan. Payment is not wired yet: a trial grants
-- immediately, a request waits for the platform team to approve it in
-- Subscriptions. Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.org_access_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('module', 'solution', 'plan')),
  module_key text,
  catalog_solution_id uuid REFERENCES public.solutions(id) ON DELETE CASCADE,
  plan_key text,
  action text NOT NULL CHECK (action IN ('trial', 'subscribe')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  message text NOT NULL DEFAULT '',
  requested_by uuid,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT org_access_requests_subject CHECK (
    (kind = 'module' AND module_key IS NOT NULL AND catalog_solution_id IS NULL AND plan_key IS NULL)
    OR (kind = 'solution' AND catalog_solution_id IS NOT NULL AND module_key IS NULL AND plan_key IS NULL)
    OR (kind = 'plan' AND plan_key IS NOT NULL AND module_key IS NULL AND catalog_solution_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS org_access_requests_org_idx
  ON public.org_access_requests (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS org_access_requests_status_idx
  ON public.org_access_requests (status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS org_access_requests_pending_module
  ON public.org_access_requests (organization_id, module_key)
  WHERE status = 'pending' AND kind = 'module';

CREATE UNIQUE INDEX IF NOT EXISTS org_access_requests_pending_solution
  ON public.org_access_requests (organization_id, catalog_solution_id)
  WHERE status = 'pending' AND kind = 'solution';

CREATE UNIQUE INDEX IF NOT EXISTS org_access_requests_pending_plan
  ON public.org_access_requests (organization_id, plan_key)
  WHERE status = 'pending' AND kind = 'plan';

CREATE OR REPLACE FUNCTION public.touch_org_access_requests_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS org_access_requests_touch_updated_at ON public.org_access_requests;
CREATE TRIGGER org_access_requests_touch_updated_at
BEFORE UPDATE ON public.org_access_requests
FOR EACH ROW EXECUTE FUNCTION public.touch_org_access_requests_updated_at();

DROP TRIGGER IF EXISTS org_access_requests_audit ON public.org_access_requests;
CREATE TRIGGER org_access_requests_audit
AFTER INSERT OR UPDATE OR DELETE ON public.org_access_requests
FOR EACH ROW EXECUTE FUNCTION public.audit_entitlement_change();

ALTER TABLE public.org_access_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_access_requests_read ON public.org_access_requests;
CREATE POLICY org_access_requests_read ON public.org_access_requests FOR SELECT TO authenticated
  USING (organization_id = public.get_current_user_org_id() OR public.is_platform_admin());

REVOKE ALL ON public.org_access_requests FROM anon, authenticated;
GRANT SELECT ON public.org_access_requests TO authenticated;
GRANT ALL ON public.org_access_requests TO service_role;
