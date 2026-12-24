-- Admins can delete Record Menu items created by someone else, including the saved table.
DROP POLICY IF EXISTS "Admins can delete record menu components" ON public.report_components;
CREATE POLICY "Admins can delete record menu components"
ON public.report_components
FOR DELETE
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
);
