-- Core ITAM inventory writes were named "Admins can ..." but only checked org
-- membership, so any authenticated org member could insert/update/delete
-- it_assets (and related agent/hardware/software/history/category rows).
-- Align write policies with discovery tables: org match AND is_org_admin_of.
-- SELECT stays org-scoped so viewers can still read the register.
-- Service-role agent ingest is unchanged (RLS does not apply to service_role).

-- ── it_assets ──────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Admins can insert org assets" ON public.it_assets;
DROP POLICY IF EXISTS "Admins can update org assets" ON public.it_assets;
DROP POLICY IF EXISTS "Admins can delete org assets" ON public.it_assets;

CREATE POLICY "Admins can insert org assets" ON public.it_assets
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  );

CREATE POLICY "Admins can update org assets" ON public.it_assets
  FOR UPDATE TO authenticated
  USING (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  )
  WITH CHECK (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  );

CREATE POLICY "Admins can delete org assets" ON public.it_assets
  FOR DELETE TO authenticated
  USING (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  );

-- ── asset_agents ───────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Admins can manage org agents" ON public.asset_agents;
DROP POLICY IF EXISTS "Admins insert org agents" ON public.asset_agents;
DROP POLICY IF EXISTS "Admins update org agents" ON public.asset_agents;
DROP POLICY IF EXISTS "Admins delete org agents" ON public.asset_agents;

CREATE POLICY "Admins insert org agents" ON public.asset_agents
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  );

CREATE POLICY "Admins update org agents" ON public.asset_agents
  FOR UPDATE TO authenticated
  USING (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  )
  WITH CHECK (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  );

CREATE POLICY "Admins delete org agents" ON public.asset_agents
  FOR DELETE TO authenticated
  USING (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  );

-- ── asset_hardware_info ────────────────────────────────────────────────────
DROP POLICY IF EXISTS "System can manage asset hardware" ON public.asset_hardware_info;
DROP POLICY IF EXISTS "Admins insert asset hardware" ON public.asset_hardware_info;
DROP POLICY IF EXISTS "Admins update asset hardware" ON public.asset_hardware_info;
DROP POLICY IF EXISTS "Admins delete asset hardware" ON public.asset_hardware_info;

CREATE POLICY "Admins insert asset hardware" ON public.asset_hardware_info
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.it_assets a
    WHERE a.id = asset_id
      AND a.organization_id = public.get_current_user_org_id()
      AND public.is_org_admin_of(a.organization_id)
  ));

CREATE POLICY "Admins update asset hardware" ON public.asset_hardware_info
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.it_assets a
    WHERE a.id = asset_id
      AND a.organization_id = public.get_current_user_org_id()
      AND public.is_org_admin_of(a.organization_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.it_assets a
    WHERE a.id = asset_id
      AND a.organization_id = public.get_current_user_org_id()
      AND public.is_org_admin_of(a.organization_id)
  ));

CREATE POLICY "Admins delete asset hardware" ON public.asset_hardware_info
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.it_assets a
    WHERE a.id = asset_id
      AND a.organization_id = public.get_current_user_org_id()
      AND public.is_org_admin_of(a.organization_id)
  ));

-- ── asset_software ─────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "System can manage asset software" ON public.asset_software;
DROP POLICY IF EXISTS "Admins insert asset software" ON public.asset_software;
DROP POLICY IF EXISTS "Admins update asset software" ON public.asset_software;
DROP POLICY IF EXISTS "Admins delete asset software" ON public.asset_software;

CREATE POLICY "Admins insert asset software" ON public.asset_software
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.it_assets a
    WHERE a.id = asset_id
      AND a.organization_id = public.get_current_user_org_id()
      AND public.is_org_admin_of(a.organization_id)
  ));

CREATE POLICY "Admins update asset software" ON public.asset_software
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.it_assets a
    WHERE a.id = asset_id
      AND a.organization_id = public.get_current_user_org_id()
      AND public.is_org_admin_of(a.organization_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.it_assets a
    WHERE a.id = asset_id
      AND a.organization_id = public.get_current_user_org_id()
      AND public.is_org_admin_of(a.organization_id)
  ));

CREATE POLICY "Admins delete asset software" ON public.asset_software
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.it_assets a
    WHERE a.id = asset_id
      AND a.organization_id = public.get_current_user_org_id()
      AND public.is_org_admin_of(a.organization_id)
  ));

-- ── asset_history ──────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "System can insert asset history" ON public.asset_history;
DROP POLICY IF EXISTS "Admins insert asset history" ON public.asset_history;

CREATE POLICY "Admins insert asset history" ON public.asset_history
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.it_assets a
    WHERE a.id = asset_id
      AND a.organization_id = public.get_current_user_org_id()
      AND public.is_org_admin_of(a.organization_id)
  ));

-- ── asset_categories ───────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Admins can manage org categories" ON public.asset_categories;
DROP POLICY IF EXISTS "Admins insert org categories" ON public.asset_categories;
DROP POLICY IF EXISTS "Admins update org categories" ON public.asset_categories;
DROP POLICY IF EXISTS "Admins delete org categories" ON public.asset_categories;

CREATE POLICY "Admins insert org categories" ON public.asset_categories
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  );

CREATE POLICY "Admins update org categories" ON public.asset_categories
  FOR UPDATE TO authenticated
  USING (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  )
  WITH CHECK (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  );

CREATE POLICY "Admins delete org categories" ON public.asset_categories
  FOR DELETE TO authenticated
  USING (
    organization_id = public.get_current_user_org_id()
    AND public.is_org_admin_of(organization_id)
  );
