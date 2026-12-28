-- Paid checkout: org admins pay for a plan, module, or catalog solution and
-- Nest grants it automatically. Stripe Checkout is used when STRIPE_SECRET_KEY
-- is set; otherwise Dev confirms the same payment row in-app.
-- Safe to run more than once.

ALTER TABLE public.platform_modules
  ADD COLUMN IF NOT EXISTS price_cents int NOT NULL DEFAULT 0 CHECK (price_cents >= 0);

ALTER TABLE public.platform_plans
  ADD COLUMN IF NOT EXISTS price_cents int NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'INR';

ALTER TABLE public.solutions
  ADD COLUMN IF NOT EXISTS catalog_price_cents int CHECK (catalog_price_cents IS NULL OR catalog_price_cents >= 0);

UPDATE public.platform_modules SET price_cents = CASE key
  WHEN 'ai-builder' THEN 299900
  WHEN 'asset-discovery' THEN 499900
  WHEN 'integration-studio' THEN 399900
  WHEN 'promotional-transfer' THEN 249900
  WHEN 'real-estate' THEN 399900
  ELSE price_cents
END
WHERE price_cents = 0;

INSERT INTO public.platform_plans (key, name, description, modules, limits, is_default, active, sort_order, price_cents, currency)
VALUES
  ('all-modules', 'All modules', 'Every module, no limits.',
   ARRAY['ai-builder', 'asset-discovery', 'integration-studio', 'promotional-transfer', 'real-estate'],
   '{}', false, true, 0, 9999900, 'INR'),
  ('starter', 'Starter', 'Forms, workflows, reports and solutions.',
   ARRAY[]::text[], '{}', false, true, 10, 499900, 'INR'),
  ('professional', 'Professional', 'Starter plus AI Builder and Integration Studio.',
   ARRAY['ai-builder', 'integration-studio'], '{"ai-builder": {"ai_requests": 2000}}', false, true, 20, 1499900, 'INR'),
  ('enterprise', 'Enterprise', 'Professional plus Promotional Transfer.',
   ARRAY['ai-builder', 'integration-studio', 'promotional-transfer'], '{"ai-builder": {"ai_requests": 10000}}', false, true, 30, 4999900, 'INR')
ON CONFLICT (key) DO UPDATE
  SET price_cents = EXCLUDED.price_cents,
      currency = EXCLUDED.currency,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      modules = EXCLUDED.modules,
      limits = EXCLUDED.limits,
      active = true,
      updated_at = now();

UPDATE public.platform_plans
SET is_default = true
WHERE key = 'starter'
  AND NOT EXISTS (SELECT 1 FROM public.platform_plans p WHERE p.is_default);

UPDATE public.solutions
SET catalog_price_cents = 999900
WHERE is_catalog = true AND catalog_price_cents IS NULL;

CREATE TABLE IF NOT EXISTS public.org_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('module', 'solution', 'plan')),
  module_key text,
  catalog_solution_id uuid REFERENCES public.solutions(id) ON DELETE SET NULL,
  plan_key text,
  amount_cents int NOT NULL CHECK (amount_cents > 0),
  currency text NOT NULL DEFAULT 'INR',
  interval text NOT NULL DEFAULT 'month',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled')),
  provider text NOT NULL CHECK (provider IN ('stripe', 'dev')),
  provider_ref text,
  access_request_id uuid REFERENCES public.org_access_requests(id) ON DELETE SET NULL,
  paid_at timestamptz,
  period_end timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT org_payments_subject CHECK (
    (kind = 'module' AND module_key IS NOT NULL AND catalog_solution_id IS NULL AND plan_key IS NULL)
    OR (kind = 'solution' AND catalog_solution_id IS NOT NULL AND module_key IS NULL AND plan_key IS NULL)
    OR (kind = 'plan' AND plan_key IS NOT NULL AND module_key IS NULL AND catalog_solution_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS org_payments_org_idx
  ON public.org_payments (organization_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS org_payments_provider_ref
  ON public.org_payments (provider, provider_ref)
  WHERE provider_ref IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS org_payments_pending_module
  ON public.org_payments (organization_id, module_key)
  WHERE status = 'pending' AND kind = 'module';

CREATE UNIQUE INDEX IF NOT EXISTS org_payments_pending_solution
  ON public.org_payments (organization_id, catalog_solution_id)
  WHERE status = 'pending' AND kind = 'solution';

CREATE UNIQUE INDEX IF NOT EXISTS org_payments_pending_plan
  ON public.org_payments (organization_id, plan_key)
  WHERE status = 'pending' AND kind = 'plan';

CREATE OR REPLACE FUNCTION public.touch_org_payments_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS org_payments_touch_updated_at ON public.org_payments;
CREATE TRIGGER org_payments_touch_updated_at
BEFORE UPDATE ON public.org_payments
FOR EACH ROW EXECUTE FUNCTION public.touch_org_payments_updated_at();

ALTER TABLE public.org_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_payments_read ON public.org_payments;
CREATE POLICY org_payments_read ON public.org_payments FOR SELECT TO authenticated
  USING (organization_id = public.get_current_user_org_id() OR public.is_platform_admin());

REVOKE ALL ON public.org_payments FROM anon, authenticated;
GRANT SELECT ON public.org_payments TO authenticated;
GRANT ALL ON public.org_payments TO service_role;
