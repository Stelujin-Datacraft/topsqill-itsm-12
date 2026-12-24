-- Users can open the form’s default Record Menu even when someone else created it.
-- Admins can mark any Record Menu on the form as that default.

CREATE OR REPLACE FUNCTION public.is_default_record_menu_report(_report_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.forms f
    WHERE (
      CASE
        WHEN jsonb_typeof(f.share_settings) = 'object' THEN f.share_settings->>'submissionsDefaultReportId'
        WHEN jsonb_typeof(f.share_settings) = 'string' THEN ((f.share_settings #>> '{}')::jsonb)->>'submissionsDefaultReportId'
        ELSE NULL
      END
    ) = _report_id::text
      AND EXISTS (
        SELECT 1
        FROM public.user_profiles up
        WHERE up.id = auth.uid()
          AND up.organization_id = f.organization_id
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_default_record_menu_report(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_default_record_menu_report(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users can view the default record menu report" ON public.reports;
CREATE POLICY "Users can view the default record menu report"
ON public.reports
FOR SELECT
TO authenticated
USING (public.is_default_record_menu_report(id));

DROP POLICY IF EXISTS "Users can view the default record menu components" ON public.report_components;
CREATE POLICY "Users can view the default record menu components"
ON public.report_components
FOR SELECT
TO authenticated
USING (public.is_default_record_menu_report(report_id));

DROP POLICY IF EXISTS "Admins can update record menu components" ON public.report_components;
CREATE POLICY "Admins can update record menu components"
ON public.report_components
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.reports r
    WHERE r.id = report_components.report_id
      AND (
        EXISTS (
          SELECT 1
          FROM public.user_profiles up
          WHERE up.id = auth.uid()
            AND up.role = 'admin'
            AND up.organization_id = r.organization_id
        )
        OR EXISTS (
          SELECT 1
          FROM public.project_users pu
          WHERE pu.project_id = r.project_id
            AND pu.user_id = auth.uid()
            AND pu.role = 'admin'
        )
      )
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.reports r
    WHERE r.id = report_components.report_id
      AND (
        EXISTS (
          SELECT 1
          FROM public.user_profiles up
          WHERE up.id = auth.uid()
            AND up.role = 'admin'
            AND up.organization_id = r.organization_id
        )
        OR EXISTS (
          SELECT 1
          FROM public.project_users pu
          WHERE pu.project_id = r.project_id
            AND pu.user_id = auth.uid()
            AND pu.role = 'admin'
        )
      )
  )
);
