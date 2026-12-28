-- Solutions, projects, and forms can be marked inactive without deleting them.
-- Safe to run more than once.

ALTER TABLE public.solutions
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

UPDATE public.solutions
SET status = 'active'
WHERE status IS NULL OR btrim(status) = '';

ALTER TABLE public.solutions
  DROP CONSTRAINT IF EXISTS solutions_status_check;

ALTER TABLE public.solutions
  ADD CONSTRAINT solutions_status_check
  CHECK (status IN ('active', 'inactive'));

ALTER TABLE public.forms
  DROP CONSTRAINT IF EXISTS forms_status_check;

ALTER TABLE public.forms
  ADD CONSTRAINT forms_status_check
  CHECK (status IN ('draft', 'active', 'inactive', 'completed', 'approved', 'rejected', 'pending_review', 'in_progress', 'archived'));

ALTER TABLE public.projects
  DROP CONSTRAINT IF EXISTS projects_status_check;

ALTER TABLE public.projects
  ADD CONSTRAINT projects_status_check
  CHECK (status IN ('active', 'inactive', 'archived'));
