import { useMemo, useState } from 'react';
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
import { LEVEL_LABEL, SOURCE_LABEL } from '@/lib/entitlements/console';
import { MODULES, type AccessLevel, type ModuleKey } from '@/lib/entitlements/modules';
import { OFFER_LABEL, TRIAL_DAYS, type BillingAction, type BillingKind, type OfferState } from '@/lib/entitlements/billing';

const LEVEL_VARIANT: Record<AccessLevel, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  full: 'default',
  grace: 'secondary',
  read_only: 'destructive',
  none: 'outline',
};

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
  state: OfferState;
}

interface CatalogPlan {
  key: string;
  name: string;
  description: string;
  modules: string[];
  current: boolean;
  canRequest: boolean;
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

const OrgBilling = () => {
  const queryClient = useQueryClient();
  const { loading: entitlementsLoading } = useEntitlements();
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
  const pending = useMemo(() => (data?.requests || []).filter((row) => row.status === 'pending'), [data?.requests]);

  if (entitlementsLoading || catalog.isLoading) return <LoadingScreen message="Loading billing…" />;

  return (
    <DashboardLayout
      title="Billing"
      description="Your plan, paid modules and inbuilt solutions. Start a trial or ask Topsqill to enable paid access."
    >
      {catalog.error && (
        <Card className="mb-4">
          <CardContent className="p-4 text-sm text-destructive">{(catalog.error as Error).message}</CardContent>
        </Card>
      )}

      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-center gap-4 p-4">
          <span className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
            <CreditCard className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm text-muted-foreground">Current plan</div>
            <div className="text-lg font-semibold">{data?.plan?.name || 'No plan'}</div>
          </div>
          {data?.subscription && (
            <div className="text-sm text-muted-foreground">
              {data.subscription.status} · paid until {showDate(data.subscription.current_period_end)}
            </div>
          )}
        </CardContent>
      </Card>

      {!canAct && (
        <p className="mb-4 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
          Only organisation administrators can start a trial or request paid access.
        </p>
      )}

      <h2 className="mb-2 text-sm font-semibold">Plan</h2>
      <div className="mb-6 grid gap-3 md:grid-cols-2">
        {(data?.plans || []).map((plan) => (
          <Card key={plan.key}>
            <CardContent className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-medium">{plan.name}</div>
                  <p className="text-sm text-muted-foreground">{plan.description || 'Core features'}</p>
                </div>
                {plan.current ? <Badge>Current</Badge> : plan.pendingRequestId ? <Badge variant="secondary">Requested</Badge> : null}
              </div>
              <p className="text-xs text-muted-foreground">
                {plan.modules.length ? plan.modules.map((key) => MODULES[key as ModuleKey]?.name || key).join(', ') : 'Core features only'}
              </p>
              {canAct && plan.canRequest && (
                <Button size="sm" variant="outline" onClick={() => setTarget({ kind: 'plan', action: 'subscribe', plan })}>
                  Request this plan
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <h2 className="mb-2 text-sm font-semibold">Capabilities</h2>
      <div className="mb-6 space-y-2">
        {(data?.modules || []).map((row) => (
          <Card key={row.key}>
            <CardContent className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{row.name}</span>
                  <Badge variant={OFFER_VARIANT[row.state]}>{OFFER_LABEL[row.state]}</Badge>
                  {row.level !== 'none' && <Badge variant={LEVEL_VARIANT[row.level]}>{LEVEL_LABEL[row.level]}</Badge>}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{MODULES[row.key]?.summary}</p>
                <div className="mt-1 text-xs text-muted-foreground">
                  {row.source ? SOURCE_LABEL[row.source] || row.source : 'Not granted'}
                  {row.endsAt ? ` · ends ${showDate(row.endsAt)}` : ''}
                </div>
              </div>
              {canAct && (
                <div className="flex gap-1">
                  {row.canTrial && (
                    <Button size="sm" onClick={() => setTarget({ kind: 'module', action: 'trial', module: row })}>
                      Start {TRIAL_DAYS}-day trial
                    </Button>
                  )}
                  {row.canRequest && (
                    <Button size="sm" variant="outline" onClick={() => setTarget({ kind: 'module', action: 'subscribe', module: row })}>
                      Request
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <h2 className="mb-2 text-sm font-semibold">Inbuilt solutions</h2>
      {(data?.solutions || []).length === 0 ? (
        <p className="mb-6 rounded-md border border-dashed p-3 text-sm text-muted-foreground">
          No catalog solutions have been published yet. The Topsqill team publishes GRC and other inbuilt form packs from Subscriptions.
        </p>
      ) : (
        <div className="mb-6 space-y-2">
          {(data?.solutions || []).map((row) => (
            <Card key={row.id}>
              <CardContent className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{row.name}</span>
                    <Badge variant={OFFER_VARIANT[row.state]}>{OFFER_LABEL[row.state]}</Badge>
                  </div>
                  {row.description && <p className="mt-1 text-sm text-muted-foreground">{row.description}</p>}
                  <div className="mt-1 text-xs text-muted-foreground">
                    {row.source ? SOURCE_LABEL[row.source] || row.source : 'Not granted'}
                    {row.endsAt ? ` · ends ${showDate(row.endsAt)}` : ''}
                  </div>
                </div>
                {canAct && (
                  <div className="flex gap-1">
                    {row.canTrial && (
                      <Button size="sm" onClick={() => setTarget({ kind: 'solution', action: 'trial', solution: row })}>
                        Start {TRIAL_DAYS}-day trial
                      </Button>
                    )}
                    {row.canRequest && (
                      <Button size="sm" variant="outline" onClick={() => setTarget({ kind: 'solution', action: 'subscribe', solution: row })}>
                        Request
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <h2 className="mb-2 text-sm font-semibold">Requests</h2>
      <Card>
        {(data?.requests || []).length === 0 ? (
          <CardContent className="p-4 text-sm text-muted-foreground">No trials or access requests yet.</CardContent>
        ) : (
          <CardContent className="divide-y p-0">
            {(data?.requests || []).map((row) => (
              <div key={row.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {row.kind === 'module'
                      ? MODULES[row.module_key as ModuleKey]?.name || row.module_key
                      : row.kind === 'plan'
                        ? data?.plans.find((plan) => plan.key === row.plan_key)?.name || row.plan_key
                        : data?.solutions.find((item) => item.id === row.catalog_solution_id)?.name || 'Solution'}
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
          </CardContent>
        )}
      </Card>

      {pending.length > 0 && (
        <p className="mt-3 flex items-center gap-1.5 text-sm text-muted-foreground">
          <BadgeCheck className="h-4 w-4" /> {pending.length} request(s) waiting for the Topsqill team.
        </p>
      )}

      {target && (
        <Dialog open onOpenChange={(open) => !open && !saving && setTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {target.action === 'trial' ? `Start a ${TRIAL_DAYS}-day trial of ${subjectName(target)}?` : `Request ${subjectName(target)}?`}
              </DialogTitle>
              <DialogDescription>
                {target.action === 'trial'
                  ? 'The organisation can use it immediately. When the trial ends it becomes read-only until you request paid access.'
                  : 'The Topsqill team will see this in Subscriptions and can grant it. Card payment is not connected yet.'}
              </DialogDescription>
            </DialogHeader>
            {target.action === 'subscribe' && (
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
                {target.action === 'trial' ? 'Start trial' : 'Send request'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </DashboardLayout>
  );
};

export default OrgBilling;
