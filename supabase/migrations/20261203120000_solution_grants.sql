-- Grant a catalog solution (inbuilt forms bundle) to an organisation, Archer-style.
-- Platform admins publish a solution as catalog, then grant it from Subscriptions.
-- Grant copies the forms into the org's project; revoke keeps the records but
-- hides the solution until it is granted again.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Catalog flags on solutions
-- ---------------------------------------------------------------------------

ALTER TABLE public.solutions
  ADD COLUMN IF NOT EXISTS is_catalog boolean NOT NULL DEFAULT false;

ALTER TABLE public.solutions
  ADD COLUMN IF NOT EXISTS catalog_solution_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'solutions_catalog_solution_id_fkey'
  ) THEN
    ALTER TABLE public.solutions
      ADD CONSTRAINT solutions_catalog_solution_id_fkey
      FOREIGN KEY (catalog_solution_id) REFERENCES public.solutions(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS solutions_is_catalog_idx
  ON public.solutions (id) WHERE is_catalog;

CREATE INDEX IF NOT EXISTS solutions_catalog_solution_id_idx
  ON public.solutions (catalog_solution_id) WHERE catalog_solution_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS solutions_project_catalog_uidx
  ON public.solutions (project_id, catalog_solution_id)
  WHERE catalog_solution_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.org_solution_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  catalog_solution_id uuid NOT NULL REFERENCES public.solutions(id) ON DELETE RESTRICT,
  catalog_name text NOT NULL,
  installed_solution_id uuid REFERENCES public.solutions(id) ON DELETE SET NULL,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('plan', 'add_on', 'trial', 'manual')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  grace_days int NOT NULL DEFAULT 14 CHECK (grace_days >= 0 AND grace_days <= 365),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, catalog_solution_id)
);

CREATE INDEX IF NOT EXISTS org_solution_grants_org_idx
  ON public.org_solution_grants (organization_id);

CREATE INDEX IF NOT EXISTS org_solution_grants_catalog_idx
  ON public.org_solution_grants (catalog_solution_id);

CREATE OR REPLACE FUNCTION public.touch_org_solution_grants_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS org_solution_grants_touch_updated_at ON public.org_solution_grants;
CREATE TRIGGER org_solution_grants_touch_updated_at
BEFORE UPDATE ON public.org_solution_grants
FOR EACH ROW EXECUTE FUNCTION public.touch_org_solution_grants_updated_at();

DROP TRIGGER IF EXISTS org_solution_grants_audit ON public.org_solution_grants;
CREATE TRIGGER org_solution_grants_audit
AFTER INSERT OR UPDATE OR DELETE ON public.org_solution_grants
FOR EACH ROW EXECUTE FUNCTION public.audit_entitlement_change();

-- Installed copies cannot be deleted from the solutions board; revoke from Subscriptions.
-- Catalog flags are only changed by platform admins (or service_role, where auth.uid() is null).
CREATE OR REPLACE FUNCTION public.protect_solution_catalog()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.catalog_solution_id IS NOT NULL THEN
      RAISE EXCEPTION 'This solution was granted from Subscriptions. Revoke it there instead of deleting it.';
    END IF;
    IF OLD.is_catalog AND EXISTS (
      SELECT 1 FROM public.org_solution_grants g WHERE g.catalog_solution_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'Unpublish this catalog solution and revoke every grant before deleting it.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE'
     AND auth.uid() IS NOT NULL
     AND NOT public.is_platform_admin()
     AND (
       NEW.is_catalog IS DISTINCT FROM OLD.is_catalog
       OR NEW.catalog_solution_id IS DISTINCT FROM OLD.catalog_solution_id
     ) THEN
    RAISE EXCEPTION 'Only platform administrators can change catalog solution settings';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS solutions_protect_catalog ON public.solutions;
CREATE TRIGGER solutions_protect_catalog
BEFORE UPDATE OR DELETE ON public.solutions
FOR EACH ROW EXECUTE FUNCTION public.protect_solution_catalog();

-- ---------------------------------------------------------------------------
-- Access helpers (same levels as paid modules: full / grace / read_only / none)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.solution_access_level(_org_id uuid, _catalog_solution_id uuid, _at timestamptz DEFAULT now())
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT public.entitlement_level(g.status, g.starts_at, g.ends_at, g.grace_days, _at)
      FROM public.org_solution_grants g
      WHERE g.organization_id = _org_id AND g.catalog_solution_id = _catalog_solution_id
    ),
    'none'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_solution(_org_id uuid, _catalog_solution_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.solution_access_level(_org_id, _catalog_solution_id) IN ('full', 'grace');
$$;

-- ---------------------------------------------------------------------------
-- Platform RPCs (service role only)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.platform_set_solution_catalog(
  _solution_id uuid,
  _is_catalog boolean,
  _actor uuid DEFAULT NULL,
  _actor_source text DEFAULT 'console',
  _reason text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _row public.solutions%ROWTYPE;
BEGIN
  SELECT * INTO _row FROM public.solutions WHERE id = _solution_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Solution % not found', _solution_id;
  END IF;
  IF _row.catalog_solution_id IS NOT NULL THEN
    RAISE EXCEPTION 'An installed copy cannot be published as a catalog solution';
  END IF;

  PERFORM public.set_entitlement_actor(_actor, _actor_source, _reason);
  UPDATE public.solutions SET is_catalog = COALESCE(_is_catalog, false) WHERE id = _solution_id;

  INSERT INTO public.entitlement_audit_log (
    organization_id, actor_id, actor_source, action, module_key, reason, before_state, after_state
  ) VALUES (
    _row.organization_id,
    _actor,
    COALESCE(_actor_source, 'console'),
    'solutions.catalog',
    'solution',
    COALESCE(_reason, ''),
    jsonb_build_object('id', _row.id, 'name', _row.name, 'is_catalog', _row.is_catalog),
    jsonb_build_object('id', _row.id, 'name', _row.name, 'is_catalog', COALESCE(_is_catalog, false))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.platform_set_solution_grant(
  _org_id uuid,
  _catalog_solution_id uuid,
  _catalog_name text,
  _installed_solution_id uuid,
  _project_id uuid,
  _source text DEFAULT 'manual',
  _status text DEFAULT 'active',
  _ends_at timestamptz DEFAULT NULL,
  _grace_days int DEFAULT 14,
  _actor uuid DEFAULT NULL,
  _actor_source text DEFAULT 'console',
  _reason text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _catalog public.solutions%ROWTYPE;
BEGIN
  IF _source NOT IN ('plan', 'add_on', 'trial', 'manual') THEN
    RAISE EXCEPTION 'Unknown solution grant source %', _source;
  END IF;
  IF _status NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'Unknown solution grant status %', _status;
  END IF;

  SELECT * INTO _catalog FROM public.solutions WHERE id = _catalog_solution_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catalog solution % not found', _catalog_solution_id;
  END IF;
  IF NOT _catalog.is_catalog OR _catalog.catalog_solution_id IS NOT NULL THEN
    RAISE EXCEPTION 'Solution % is not published as a catalog solution', _catalog_solution_id;
  END IF;

  PERFORM public.set_entitlement_actor(_actor, _actor_source, _reason);
  INSERT INTO public.org_solution_grants (
    organization_id, catalog_solution_id, catalog_name, installed_solution_id, project_id,
    source, status, ends_at, grace_days
  )
  VALUES (
    _org_id, _catalog_solution_id, COALESCE(NULLIF(btrim(_catalog_name), ''), _catalog.name),
    _installed_solution_id, _project_id, _source, _status, _ends_at, COALESCE(_grace_days, 14)
  )
  ON CONFLICT (organization_id, catalog_solution_id) DO UPDATE
    SET catalog_name = EXCLUDED.catalog_name,
        installed_solution_id = EXCLUDED.installed_solution_id,
        project_id = COALESCE(EXCLUDED.project_id, org_solution_grants.project_id),
        source = EXCLUDED.source,
        status = EXCLUDED.status,
        ends_at = EXCLUDED.ends_at,
        grace_days = EXCLUDED.grace_days;
END;
$$;

CREATE OR REPLACE FUNCTION public.platform_remove_solution_grant(
  _org_id uuid,
  _catalog_solution_id uuid,
  _actor uuid DEFAULT NULL,
  _actor_source text DEFAULT 'console',
  _reason text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.set_entitlement_actor(_actor, _actor_source, _reason);
  DELETE FROM public.org_solution_grants
   WHERE organization_id = _org_id AND catalog_solution_id = _catalog_solution_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- RLS: members read their org, platform admins read all, only service_role writes.
-- ---------------------------------------------------------------------------

ALTER TABLE public.org_solution_grants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_solution_grants_read ON public.org_solution_grants;
CREATE POLICY org_solution_grants_read ON public.org_solution_grants FOR SELECT TO authenticated
  USING (organization_id = public.get_current_user_org_id() OR public.is_platform_admin());

REVOKE ALL ON public.org_solution_grants FROM anon, authenticated;
GRANT SELECT ON public.org_solution_grants TO authenticated;
GRANT ALL ON public.org_solution_grants TO service_role;

REVOKE ALL ON FUNCTION public.platform_set_solution_catalog(uuid, boolean, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.platform_set_solution_grant(uuid, uuid, text, uuid, uuid, text, text, timestamptz, int, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.platform_remove_solution_grant(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.platform_set_solution_catalog(uuid, boolean, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.platform_set_solution_grant(uuid, uuid, text, uuid, uuid, text, text, timestamptz, int, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.platform_remove_solution_grant(uuid, uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.solution_access_level(uuid, uuid, timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_solution(uuid, uuid) TO authenticated, service_role;
