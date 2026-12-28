-- Admins select an existing solution into a project. The solution keeps its forms.
-- Safe to run more than once.

CREATE OR REPLACE FUNCTION public.assign_solution_to_project(_solution_id uuid, _project_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _org uuid;
  _source_project uuid;
  _name text;
  _form_ids uuid[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;

  SELECT organization_id, project_id, name
    INTO _org, _source_project, _name
  FROM public.solutions
  WHERE id = _solution_id;

  IF _org IS NULL THEN
    RAISE EXCEPTION 'Solution not found';
  END IF;

  IF NOT public.is_org_admin_of(_org) THEN
    RAISE EXCEPTION 'Only administrators can select solutions';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.projects p
    WHERE p.id = _project_id
      AND p.organization_id = _org
  ) THEN
    RAISE EXCEPTION 'Project not found';
  END IF;

  IF _source_project = _project_id THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.solutions s
    WHERE s.project_id = _project_id
      AND lower(btrim(s.name)) = lower(btrim(_name))
  ) THEN
    RAISE EXCEPTION 'A solution with this name already exists in this project.';
  END IF;

  SELECT coalesce(array_agg(sf.form_id), ARRAY[]::uuid[])
    INTO _form_ids
  FROM public.solution_forms sf
  WHERE sf.solution_id = _solution_id;

  UPDATE public.solutions
    SET project_id = _project_id
    WHERE id = _solution_id;

  IF coalesce(array_length(_form_ids, 1), 0) > 0 THEN
    UPDATE public.forms
      SET project_id = _project_id
      WHERE id = ANY(_form_ids);

    UPDATE public.workflows
      SET project_id = _project_id
      WHERE form_id = ANY(_form_ids);

    UPDATE public.dashboards
      SET project_id = _project_id
      WHERE form_id = ANY(_form_ids);

    UPDATE public.reports r
      SET project_id = _project_id
      WHERE r.dashboard_id IN (
        SELECT d.id FROM public.dashboards d WHERE d.form_id = ANY(_form_ids)
      )
      OR r.id IN (
        SELECT c.report_id
        FROM public.report_components c
        WHERE c.config->>'formId' = ANY(_form_ids::text[])
           OR c.config->>'form_id' = ANY(_form_ids::text[])
      );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_solution_to_project(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.assign_solution_to_project(uuid, uuid) TO authenticated;
