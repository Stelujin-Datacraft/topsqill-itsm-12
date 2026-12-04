import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { BadgeCheck, CreditCard } from 'lucide-react';
import DashboardLayout from '@/components/DashboardLayout';
import { LoadingScreen } from '@/components/LoadingScreen';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useEntitlements, ENTITLEMENTS_QUERY_KEY } from '@/hooks/useEntitlements';
import { request } from '@/services/api/apiClient';
import { SOURCE_LABEL } from '@/lib/entitlements/console';
import { MODULES, type AccessLevel, type ModuleKey } from '@/lib/entitlements/modules';
import { formatMoney, OFFER_LABEL, PAID_PERIOD_DAYS, TRIAL_DAYS, type BillingAction, type BillingKind, type OfferState } from '@/lib/entitlements/billing';

const OFFER_VARIANT: Record<OfferState, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  included: 'default',
  trial: 'secondary',
  pending: 'secondary',
  read_only: 'destructive',
  none: 'outline',
};

interface CatalogModule {
  key: ModuleKey;
  name: string;
  level: AccessLevel;
  source: string | null;
  endsAt: string | null;
  pendingRequestId: string | null;
  canTrial: boolean;
  canRequest: boolean;
  canPay: boolean;
  priceCents: number;
  state: OfferState;
}

interface CatalogSolution {
  id: string;
  name: string;
  description: string | null;
  level: AccessLevel;
  source: string | null;
  endsAt: string | null;
  pendingRequestId: string | null;
  canTrial: boolean;
  canRequest: boolean;
  canPay: boolean;
  priceCents: number;
  state: OfferState;
}

interface CatalogPlan {
  key: string;
  name: string;
  description: string;
  modules: string[];
  current: boolean;
  canRequest: boolean;
  canPay: boolean;
  priceCents: number;
  currency?: string;
  pendingRequestId: string | null;
}

interface BillingRequest {
  id: string;
  kind: BillingKind;
  module_key: string | null;
  catalog_solution_id: string | null;
  plan_key: string | null;
  action: BillingAction;
  status: string;
  message: string;
  created_at: string;
  review_note: string;
}

interface BillingCatalog {
  isOrgAdmin: boolean;
  organizationId: string;
  checkoutMode: 'stripe' | 'dev' | 'request';
  paidPeriodDays: number;
  subscription: { plan_key: string; status: string; current_period_end: string | null } | null;
  plan: { key: string; name: string } | null;
  plans: CatalogPlan[];
  modules: CatalogModule[];
  solutions: CatalogSolution[];
  requests: BillingRequest[];
}

async function call<T>(path: string, method: string, body?: unknown): Promise<T> {
  const { data, error } = await request<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  if (error) throw new Error(error.message);
  return data as T;
}

const showDate = (value: string | null | undefined) => (value ? format(new Date(value), 'd MMM yyyy') : '—');

type Target =
  | { kind: 'module'; action: BillingAction; module: CatalogModule }
  | { kind: 'solution'; action: BillingAction; solution: CatalogSolution }
  | { kind: 'plan'; action: 'subscribe'; plan: CatalogPlan };

function subjectName(target: Target) {
  if (target.kind === 'module') return target.module.name;
  if (target.kind === 'solution') return target.solution.name;
  return target.plan.name;
}

function targetPays(target: Target): boolean {
  if (target.action === 'trial') return false;
  if (target.kind === 'plan') return !!target.plan.canPay;
  if (target.kind === 'module') return !!target.module.canPay;
  return !!target.solution.canPay;
}

function targetPrice(target: Target): string {
  if (target.kind === 'plan') return formatMoney(target.plan.priceCents, target.plan.currency);
  if (target.kind === 'module') return formatMoney(target.module.priceCents);
  return formatMoney(target.solution.priceCents);
}

function OfferCard({
  name,
  summary,
  state,
  source,
  endsAt,
  canAct,
  canTrial,
  canPay,
  canRequest,
  priceLabel,
  onTrial,
  onPay,
  onRequest,
}: {
  name: string;
  summary?: string | null;
  state: OfferState;
  source: string | null;
  endsAt: string | null;
  canAct: boolean;
  canTrial: boolean;
  canPay: boolean;
  canRequest: boolean;
  priceLabel?: string | null;
  onTrial?: () => void;
  onPay?: () => void;
  onRequest?: () => void;
}) {
  const meta = [
    state === 'trial' || state === 'included' ? (source ? SOURCE_LABEL[source] || source : null) : null,
    endsAt ? `ends ${showDate(endsAt)}` : null,
    priceLabel && state !== 'included' ? `${priceLabel} / month` : null,
  ].filter(Boolean);

  return (
    <Card>
      <div className="flex flex-col gap-1.5 p-3">
        <div className="flex items-start justify-between gap-2">
          <span className="font-medium leading-tight">{name}</span>
          <Badge variant={OFFER_VARIANT[state]} className="shrink-0">
            {OFFER_LABEL[state]}
          </Badge>
        </div>
        {summary && <p className="text-sm leading-snug text-muted-foreground">{summary}</p>}
        {meta.length > 0 && <p className="text-xs text-muted-foreground">{meta.join(' · ')}</p>}
        {canAct && (canTrial || canPay || canRequest) && (
          <div className="flex flex-wrap gap-1.5">
            {canTrial && onTrial && (
              <Button size="sm" variant="outline" onClick={onTrial}>
                Start {TRIAL_DAYS}-day trial
              </Button>
            )}
            {canPay && onPay && (
              <Button size="sm" onClick={onPay}>
                Pay {priceLabel}
              </Button>
            )}
            {!canPay && canRequest && onRequest && (
              <Button size="sm" variant="outline" onClick={onRequest}>
                Request
              </Button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

const OrgBilling = () => {
  const queryClient = useQueryClient();
  const { loading: entitlementsLoading, isPlatformAdmin } = useEntitlements();
  const [target, setTarget] = useState<Target | null>(null);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const catalog = useQuery({
    queryKey: ['billing', 'catalog'],
    queryFn: () => call<BillingCatalog>('/billing/catalog', 'GET'),
  });

  const refresh = () => {
    setTarget(null);
    setMessage('');
    void queryClient.invalidateQueries({ queryKey: ['billing'] });
    void queryClient.invalidateQueries({ queryKey: ENTITLEMENTS_QUERY_KEY });
  };

  const submit = async () => {
    if (!target) return;
    setSaving(true);
    setSaveError(null);
    try {
      const body =
        target.kind === 'module'
          ? { kind: 'module', action: target.action, moduleKey: target.module.key, message }
          : target.kind === 'solution'
            ? { kind: 'solution', action: target.action, catalogSolutionId: target.solution.id, message }
            : { kind: 'plan', action: 'subscribe', planKey: target.plan.key, message };
      if (targetPays(target)) {
        const checkout = await call<{
          provider: 'stripe' | 'dev';
          paymentId: string;
          checkoutUrl: string | null;
          periodDays: number;
        }>('/billing/checkout', 'POST', body);
        if (checkout.checkoutUrl) {
          window.location.assign(checkout.checkoutUrl);
          return;
        }
        await call(`/billing/checkout/${checkout.paymentId}/confirm`, 'POST');
        toast.success(`${subjectName(target)} is active for ${checkout.periodDays || PAID_PERIOD_DAYS} days`);
        refresh();
        return;
      }
      const result = await call<{ granted: boolean }>('/billing/requests', 'POST', body);
      toast.success(
        result.granted
          ? `${subjectName(target)} is on a ${TRIAL_DAYS}-day trial`
          : `Request for ${subjectName(target)} sent to the Topsqill team`,
      );
      refresh();
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      setSaveError(text);
      toast.error(text);
    } finally {
      setSaving(false);
    }
  };

  const cancelRequest = async (id: string) => {
    try {
      await call(`/billing/requests/${id}`, 'DELETE');
      toast.success('Request cancelled');
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const data = catalog.data;
  const canAct = !!data?.isOrgAdmin;
  const plans = data?.plans || [];
  const modules = data?.modules || [];
  const solutions = data?.solutions || [];
  const requests = data?.requests || [];
  const pending = useMemo(() => requests.filter((row) => row.status === 'pending'), [requests]);

  if (entitlementsLoading || catalog.isLoading) return <LoadingScreen message="Loading billing…" />;

  return (
    <DashboardLayout
      title="Billing"
      description="Your plan, paid modules and inbuilt solutions. Pay to turn them on immediately, or start a trial."
    >
      <div className="space-y-4">
        {catalog.error && (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {(catalog.error as Error).message}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-3 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <CreditCard className="h-4 w-4" />
          </span>
          <div>
            <div className="text-xs text-muted-foreground">Current plan</div>
            <div className="font-semibold leading-tight">{data?.plan?.name || 'No plan'}</div>
          </div>
          {data?.subscription && (
            <div className="text-sm text-muted-foreground sm:ms-auto">
              {data.subscription.status} · paid until {showDate(data.subscription.current_period_end)}
            </div>
          )}
        </div>

        {isPlatformAdmin && (
          <p className="rounded-md border bg-primary/5 px-3 py-2 text-sm">
            You are a Topsqill operator.{' '}
            <Link to="/platform/subscriptions" className="font-medium text-primary underline-offset-2 hover:underline">
              Open Subscriptions
            </Link>{' '}
            to grant plans, modules and catalog solutions for any organisation.
          </p>
        )}

        {!canAct && (
          <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
            Only organisation administrators can start a trial or pay for paid access.
          </p>
        )}

        {plans.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Plans</h2>
            <div className="grid items-start gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {plans.map((plan) => (
                <Card key={plan.key}>
                  <div className="flex flex-col gap-1.5 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-medium leading-tight">{plan.name}</div>
                      {plan.current ? <Badge>Current</Badge> : plan.pendingRequestId ? <Badge variant="secondary">Requested</Badge> : null}
                    </div>
                    <p className="text-sm leading-snug text-muted-foreground">{plan.description || 'Core features'}</p>
                    <p className="text-xs text-muted-foreground">
                      {plan.modules.length ? plan.modules.map((key) => MODULES[key as ModuleKey]?.name || key).join(', ') : 'Core features only'}
                      {plan.priceCents > 0 ? ` · ${formatMoney(plan.priceCents, plan.currency)} / month` : ''}
                    </p>
                    {canAct && plan.canPay && (
                      <Button size="sm" className="w-fit" onClick={() => setTarget({ kind: 'plan', action: 'subscribe', plan })}>
                        Pay {formatMoney(plan.priceCents, plan.currency)}
                      </Button>
                    )}
                    {canAct && !plan.canPay && plan.canRequest && (
                      <Button size="sm" variant="outline" className="w-fit" onClick={() => setTarget({ kind: 'plan', action: 'subscribe', plan })}>
                        Request this plan
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Capabilities</h2>
          <div className="grid items-start gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {modules.map((row) => (
              <OfferCard
                key={row.key}
                name={row.name}
                summary={MODULES[row.key]?.summary}
                state={row.state}
                source={row.source}
                endsAt={row.endsAt}
                canAct={canAct}
                canTrial={row.canTrial}
                canPay={row.canPay}
                canRequest={row.canRequest}
                priceLabel={row.priceCents > 0 ? formatMoney(row.priceCents) : null}
                onTrial={() => setTarget({ kind: 'module', action: 'trial', module: row })}
                onPay={() => setTarget({ kind: 'module', action: 'subscribe', module: row })}
                onRequest={() => setTarget({ kind: 'module', action: 'subscribe', module: row })}
              />
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Inbuilt solutions</h2>
          {solutions.length === 0 ? (
            <p className="rounded-md border border-dashed px-3 py-2.5 text-sm text-muted-foreground">
              No catalog solutions have been published yet. The Topsqill team publishes GRC and other inbuilt form packs from Subscriptions.
            </p>
          ) : (
            <div className="grid items-start gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {solutions.map((row) => (
                <OfferCard
                  key={row.id}
                  name={row.name}
                  summary={row.description}
                  state={row.state}
                  source={row.source}
                  endsAt={row.endsAt}
                  canAct={canAct}
                  canTrial={row.canTrial}
                  canPay={row.canPay}
                  canRequest={row.canRequest}
                  priceLabel={row.priceCents > 0 ? formatMoney(row.priceCents) : null}
                  onTrial={() => setTarget({ kind: 'solution', action: 'trial', solution: row })}
                  onPay={() => setTarget({ kind: 'solution', action: 'subscribe', solution: row })}
                  onRequest={() => setTarget({ kind: 'solution', action: 'subscribe', solution: row })}
                />
              ))}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Requests</h2>
          <Card>
            {requests.length === 0 ? (
              <CardContent className="px-3 py-2.5 text-sm text-muted-foreground">No trials or access requests yet.</CardContent>
            ) : (
              <div className="divide-y">
                {requests.map((row) => (
                  <div key={row.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium leading-tight">
                        {row.kind === 'module'
                          ? MODULES[row.module_key as ModuleKey]?.name || row.module_key
                          : row.kind === 'plan'
                            ? plans.find((plan) => plan.key === row.plan_key)?.name || row.plan_key
                            : solutions.find((item) => item.id === row.catalog_solution_id)?.name || 'Solution'}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {row.action} · {format(new Date(row.created_at), 'd MMM yyyy')}
                        {row.message ? ` · ${row.message}` : ''}
                      </div>
                    </div>
                    <Badge variant={row.status === 'approved' ? 'default' : row.status === 'pending' ? 'secondary' : 'outline'}>
                      {row.status}
                    </Badge>
                    {canAct && row.status === 'pending' && (
                      <Button size="sm" variant="ghost" onClick={() => cancelRequest(row.id)}>
                        Cancel
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
          {pending.length > 0 && (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <BadgeCheck className="h-4 w-4" /> {pending.length} request(s) waiting for the Topsqill team.
            </p>
          )}
        </section>
      </div>

      {target && (
        <Dialog open onOpenChange={(open) => !open && !saving && setTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {target.action === 'trial'
                  ? `Start a ${TRIAL_DAYS}-day trial of ${subjectName(target)}?`
                  : targetPays(target)
                    ? `Pay ${targetPrice(target)} for ${subjectName(target)}?`
                    : `Request ${subjectName(target)}?`}
              </DialogTitle>
              <DialogDescription>
                {target.action === 'trial'
                  ? 'The organisation can use it immediately. When the trial ends it becomes read-only until you pay.'
                  : targetPays(target)
                    ? `Payment turns it on immediately for ${data?.paidPeriodDays || PAID_PERIOD_DAYS} days. No waiting for a manual grant.`
                    : 'The Topsqill team will see this in Subscriptions and can grant it.'}
              </DialogDescription>
            </DialogHeader>
            {target.action === 'subscribe' && !targetPays(target) && (
              <div className="space-y-1.5">
                <Label>Note for the Topsqill team (optional)</Label>
                <Textarea rows={3} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="e.g. We need GRC for the ISO audit in March" />
              </div>
            )}
            {saveError && <p className="text-sm text-destructive">{saveError}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setTarget(null)} disabled={saving}>
                Cancel
              </Button>
              <Button onClick={submit} disabled={saving}>
                {target.action === 'trial' ? 'Start trial' : targetPays(target) ? `Pay ${targetPrice(target)}` : 'Send request'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </DashboardLayout>
  );
};

export default OrgBilling;
