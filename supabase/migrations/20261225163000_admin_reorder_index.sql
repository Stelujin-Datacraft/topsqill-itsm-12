-- Saved display order for projects, solutions, and forms, plus organization
-- sidebar index labels and order. Writes are limited to organization admins.

ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS sort_order integer;
ALTER TABLE public.solutions ADD COLUMN IF NOT EXISTS sort_order integer;
ALTER TABLE public.forms ADD COLUMN IF NOT EXISTS sort_order integer;

CREATE TABLE IF NOT EXISTS public.sidebar_nav_items (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  item_key text NOT NULL,
  label text,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, item_key)
);

ALTER TABLE public.sidebar_nav_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sidebar_nav_items_select ON public.sidebar_nav_items;
CREATE POLICY sidebar_nav_items_select
ON public.sidebar_nav_items
FOR SELECT
TO authenticated
USING (organization_id = public.get_current_user_org_id() OR public.is_org_admin_of(organization_id));

GRANT SELECT ON public.sidebar_nav_items TO authenticated;

CREATE OR REPLACE FUNCTION public.reorder_workspace_items(p_kind text, p_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org uuid := public.get_current_user_org_id();
  v_id uuid;
  v_index integer := 0;
BEGIN
  IF v_org IS NULL OR NOT public.is_org_admin_of(v_org) THEN
    RAISE EXCEPTION 'Only administrators can reorder this list';
  END IF;

  IF p_kind NOT IN ('projects', 'solutions', 'forms') THEN
    RAISE EXCEPTION 'Unknown list';
  END IF;

  FOREACH v_id IN ARRAY p_ids LOOP
    IF p_kind = 'projects' THEN
      UPDATE public.projects
      SET sort_order = v_index
      WHERE id = v_id AND organization_id = v_org;
    ELSIF p_kind = 'solutions' THEN
      UPDATE public.solutions
      SET sort_order = v_index
      WHERE id = v_id AND organization_id = v_org;
    ELSE
      UPDATE public.forms
      SET sort_order = v_index
      WHERE id = v_id AND organization_id = v_org;
    END IF;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Item is not in this organization';
    END IF;

    v_index := v_index + 1;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_sidebar_nav_items(p_items jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_org uuid := public.get_current_user_org_id();
  v_item jsonb;
  v_index integer := 0;
BEGIN
  IF v_org IS NULL OR NOT public.is_org_admin_of(v_org) THEN
    RAISE EXCEPTION 'Only administrators can change the sidebar index';
  END IF;

  DELETE FROM public.sidebar_nav_items WHERE organization_id = v_org;

  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) LOOP
    IF NULLIF(btrim(COALESCE(v_item->>'item_key', '')), '') IS NULL THEN
      RAISE EXCEPTION 'Each sidebar item needs a key';
    END IF;

    INSERT INTO public.sidebar_nav_items (organization_id, item_key, label, sort_order, updated_at)
    VALUES (
      v_org,
      btrim(v_item->>'item_key'),
      NULLIF(btrim(COALESCE(v_item->>'label', '')), ''),
      v_index,
      now()
    );
    v_index := v_index + 1;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.reorder_workspace_items(text, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_sidebar_nav_items(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reorder_workspace_items(text, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_sidebar_nav_items(jsonb) TO authenticated;
