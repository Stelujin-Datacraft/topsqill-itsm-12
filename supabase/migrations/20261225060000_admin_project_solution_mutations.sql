-- Project rename/delete and adding or removing a solution are organization-admin actions.
-- Safe to run more than once.

DROP POLICY IF EXISTS "Admins and project creators can update projects" ON public.projects;
DROP POLICY IF EXISTS "Project creators and org admins can update projects" ON public.projects;
DROP POLICY IF EXISTS "Admins can update projects" ON public.projects;
CREATE POLICY "Admins can update projects"
ON public.projects
FOR UPDATE
TO authenticated
USING (public.can_user_create_project(organization_id))
WITH CHECK (public.can_user_create_project(organization_id));

DROP POLICY IF EXISTS "Admins and project creators can delete projects" ON public.projects;
DROP POLICY IF EXISTS "Project creators and org admins can delete projects" ON public.projects;
DROP POLICY IF EXISTS "Admins can delete projects" ON public.projects;
CREATE POLICY "Admins can delete projects"
ON public.projects
FOR DELETE
TO authenticated
USING (public.can_user_create_project(organization_id));

DROP POLICY IF EXISTS solutions_insert ON public.solutions;
CREATE POLICY solutions_insert ON public.solutions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_org_admin_of(organization_id)
    AND public.project_in_organization(project_id, organization_id)
  );

DROP POLICY IF EXISTS solutions_delete ON public.solutions;
CREATE POLICY solutions_delete ON public.solutions
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id = solutions.project_id
        AND public.is_org_admin_of(p.organization_id)
    )
  );
