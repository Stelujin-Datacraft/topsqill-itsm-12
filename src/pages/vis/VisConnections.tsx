// @ts-nocheck
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { visApi } from '@/lib/vis/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ArrowRight, Loader2, Plus, Trash2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { VisPageHeader, VisPageShell, VisSubnav } from '@/components/vis/VisPageShell';
import { ToolLogo } from '@/components/vis/ToolLogo';
import { catalogueApi } from '@/lib/vis/catalogueApi';
import { ensureFormApiTarget, FORM_API_CONFIG, resolveFormApiBaseUrl } from '@/lib/vis/formApiTarget';

const KINDS = [
  { value: 'REST_API', label: 'REST API (external source — e.g. CrowdStrike)' },
  { value: 'INTERNAL_APPLICATION_API', label: 'Form API (TopSqill target — where records are written)' },
] as const;

const AUTH_TYPES = [
  { value: 'NONE', label: 'None' },
  { value: 'API_KEY', label: 'API Key / Bearer' },
  { value: 'BASIC', label: 'Basic' },
] as const;

type FormState = {
  name: string;
  kind: string;
  environment: string;
  baseUrl: string;
  authType: string;
  secret: string;
  allowPrivateNetwork: boolean;
  listPath: string;
};

type PresetId = 'crowdstrike' | 'form-api' | null;

const EMPTY_FORM: FormState = {
  name: '',
  kind: 'REST_API',
  environment: 'DEV',
  baseUrl: '',
  authType: 'NONE',
  secret: '',
  allowPrivateNetwork: true,
  listPath: '',
};

export default function VisConnections() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [activePreset, setActivePreset] = useState<PresetId>(null);
  const [toolNames, setToolNames] = useState<Record<string, string>>({});
  const [params, setParams] = useSearchParams();

  async function reload() {
    setRows(await visApi.listConnections());
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Drop leftover built-in mock stubs from earlier lab testing
        await visApi.purgeLabConnections();
      } catch {
        /* Nest may be offline — client purge still runs via fallback */
      }
      if (!cancelled) {
        try {
          await reload();
        } finally {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    catalogueApi.tools()
      .then((tools) => setToolNames(Object.fromEntries(tools.map((tool) => [tool.key, tool.name]))))
      .catch(() => undefined);
  }, []);

  // The catalogue links here for a tool without a ready-made setup.
  const newName = params.get('new');
  useEffect(() => {
    if (!newName) return;
    setForm({ ...EMPTY_FORM, name: newName, authType: 'API_KEY', allowPrivateNetwork: false });
    setActivePreset(null);
    setOpen(true);
    setParams({}, { replace: true });
  }, [newName, setParams]);

  async function test(id: string) {
    try {
      const res = await visApi.testConnection(id);
      toast({
        title: res.ok ? 'Connection OK' : 'Connection failed',
        description:
          res.error
          || res.data?.note
          || (res.data?.probed ? `Probed ${res.data.probed}` : null)
          || `HTTP ${res.status ?? 'n/a'}`,
        variant: res.ok ? 'default' : 'destructive',
      });
    } catch (e: any) {
      toast({ title: 'Test failed', description: e.message, variant: 'destructive' });
    }
  }

  /**
   * Connections alone do not map/execute. Start (or reopen) an integration wizard
   * with this REST connection bound as source + Internal App as target.
   */
  async function useAsSource(connectionId: string) {
    setStartingId(connectionId);
    try {
      const list = await visApi.listConnections();
      const source = list.find((c: any) => c.id === connectionId);
      if (!source) throw new Error('Connection not found');
      if (source.kind !== 'REST_API' && source.kind !== 'DATABASE') {
        throw new Error('Only REST/Database connections can be used as source');
      }

      const target = await ensureFormApiTarget(list, (body) => visApi.createConnection(body));

      const isCrowd =
        /crowdstrike|falcon|mockoon|device/i.test(String(source.name || ''))
        || /crowdstrike|falcon/i.test(String(source.baseUrl || ''))
        || /crowdstrike/i.test(String(source.config?.listPath || ''));
      const prompt = isCrowd
        ? `Sync CrowdStrike devices from ${source.name} at ${source.baseUrl || 'REST'} every 15 minutes into our internal form. Create or update by id / external_id. Map hostname into description and keep status.`
        : `Sync records from ${source.name} (${source.baseUrl || 'REST API'}) into our internal form. Create or update by external id every 15 minutes.`;

      const created = await visApi.createIntegration({
        name: `${source.name} → Internal Form`,
        promptText: prompt,
      });
      const analyzed: any = await visApi.analyze(created.id, prompt, {
        q_source: 'REST API',
        q_frequency: '15_MINUTES',
      });
      const integrationId = analyzed?.id || analyzed?.integration?.id || created.id;
      // Bind connections only — do not hardcode a form id; user must Discover Forms
      await visApi.bindConnections(integrationId, {
        sourceConnectionId: source.id,
        targetConnectionId: target.id,
      });
      if (isCrowd) {
        // Mockoon CrowdStrike sample uses "id" (CS-1001), not Falcon device_id
        await visApi.setMatchingStrategy(integrationId, {
          mode: 'SINGLE',
          sourceFields: ['id'],
          targetFields: ['external_id'],
          ifFound: 'UPDATE',
          ifNotFound: 'CREATE',
        });
      }
      toast({
        title: 'Integration ready',
        description: 'Next: Discover Forms → select form (schema loads) → Mapping → Dry Run → Run',
      });
      navigate(`/vis/integrations/${integrationId}?step=0`);
    } catch (e: any) {
      toast({
        title: 'Could not start integration',
        description: e?.message || String(e),
        variant: 'destructive',
      });
    } finally {
      setStartingId(null);
    }
  }

  function applyMockoonCrowdStrikePreset() {
    setActivePreset('crowdstrike');
    setForm({
      name: 'CrowdStrike Mockoon',
      kind: 'REST_API',
      environment: 'DEV',
      baseUrl: 'http://127.0.0.1:3000',
      authType: 'NONE',
      secret: '',
      allowPrivateNetwork: true,
      // Matches Mockoon CrowdStrike env: GET /crowdstrike/devices (not Falcon /devices/queries/…)
      listPath: '/crowdstrike/devices',
    });
  }

  function applyInternalFormApiPreset() {
    setActivePreset('form-api');
    const baseUrl = resolveFormApiBaseUrl();
    setForm({
      name: 'TopSqill Form API',
      kind: 'INTERNAL_APPLICATION_API',
      environment: 'DEV',
      baseUrl,
      authType: 'NONE',
      secret: '',
      // Form API is usually same-origin / public HTTPS — only allow private if URL is localhost
      allowPrivateNetwork: /localhost|127\.0\.0\.1/.test(baseUrl),
      listPath: '',
    });
  }

  function openNewConnection(preset?: PresetId) {
    setOpen(true);
    if (preset === 'crowdstrike') {
      applyMockoonCrowdStrikePreset();
      return;
    }
    if (preset === 'form-api') {
      applyInternalFormApiPreset();
      return;
    }
    setForm(EMPTY_FORM);
    setActivePreset(null);
  }

  async function removeConnection(id: string) {
    setDeletingId(id);
    try {
      await visApi.deleteConnection(id);
      toast({ title: 'Connection deleted' });
      await reload();
    } catch (e: any) {
      toast({ title: 'Delete failed', description: e?.message || String(e), variant: 'destructive' });
    } finally {
      setDeletingId(null);
    }
  }

  async function resetStudio() {
    if (!window.confirm('Reset local Integration Studio cache (connections, integrations, executions)? You will need to re-create your CrowdStrike and Form API connections.')) return;
    setClearing(true);
    try {
      await visApi.resetStudio();
      toast({ title: 'Studio reset', description: 'Add your external connections to continue.' });
      await reload();
    } catch (e: any) {
      toast({ title: 'Reset failed', description: e?.message || String(e), variant: 'destructive' });
    } finally {
      setClearing(false);
    }
  }

  async function create() {
    if (!form.name.trim() || !form.baseUrl.trim()) {
      toast({
        title: 'Name and Base URL required',
        description:
          form.kind === 'INTERNAL_APPLICATION_API'
            ? 'Use Form API preset — Base URL should be your TopSqill Form API (…/api/form-api), not the CrowdStrike Mockoon port.'
            : 'Use CrowdStrike Mockoon preset or enter the Mockoon base URL (e.g. http://127.0.0.1:3000).',
        variant: 'destructive',
      });
      return;
    }
    // Guard: Form API target must not point at the CrowdStrike Mockoon host by mistake
    if (
      form.kind === 'INTERNAL_APPLICATION_API'
      && /:3000\b|:3002\b/.test(form.baseUrl)
      && !/form-api/i.test(form.baseUrl)
    ) {
      toast({
        title: 'Wrong Base URL for Form API',
        description:
          'That looks like CrowdStrike Mockoon. Click “Form API preset” again — it fills …/api/form-api automatically.',
        variant: 'destructive',
      });
      return;
    }
    setSaving(true);
    try {
      const config: Record<string, unknown> = {};
      if (form.kind === 'REST_API' && form.listPath.trim()) {
        config.listPath = form.listPath.trim();
      }
      if (form.kind === 'INTERNAL_APPLICATION_API') {
        Object.assign(config, FORM_API_CONFIG);
      }
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        kind: form.kind,
        environment: form.environment,
        baseUrl: form.baseUrl.trim().replace(/\/$/, ''),
        authType: form.authType,
        allowPrivateNetwork: form.allowPrivateNetwork,
        config,
      };
      if (form.authType !== 'NONE' && form.secret.trim()) {
        body.secret = form.secret.trim();
      }
      await visApi.createConnection(body);
      toast({
        title: 'Connection saved',
        description:
          form.kind === 'REST_API'
            ? 'Source ready. Next: add Form API target (if missing), then Map & execute.'
            : 'Form API target ready. On your CrowdStrike row, click Map & execute.',
      });
      setOpen(false);
      setForm(EMPTY_FORM);
      setActivePreset(null);
      await reload();
    } catch (e: any) {
      toast({
        title: 'Create failed',
        description: e?.message || String(e),
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <VisPageShell title="Connections">
        <div className="flex items-center justify-center py-24 gap-2 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading…
        </div>
      </VisPageShell>
    );
  }

  return (
    <VisPageShell
      title="Connections"
      description="A Connection is the endpoint/login to a system. An Integration is the job that reads from one connection and writes to another."
      actions={
          <>
            <Button variant="ghost" onClick={() => void resetStudio()} disabled={clearing}>
              {clearing ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4 mr-1.5 text-module-compliance" />
              )}
              Reset studio
            </Button>
            <Button variant="outline" asChild>
              <Link to="/vis/catalogue">Browse catalogue</Link>
            </Button>
            <Button onClick={() => openNewConnection()}>
              <Plus className="h-4 w-4 mr-1.5" />
              New Connection
            </Button>
          </>
      }
    >
      <VisSubnav active="connections" />

      <div className="rounded-md border border-border bg-muted/30 px-3.5 py-3 text-sm space-y-2">
        <p className="text-foreground">
          Connecting a known tool? <Link to="/vis/catalogue" className="underline underline-offset-2">Use the catalogue</Link>, which sets up both connections for you.
        </p>
        <p className="font-medium text-foreground">Setting one up by hand takes 2 connections (source + target)</p>
        <ol className="list-decimal pl-5 text-muted-foreground space-y-1 text-xs sm:text-sm">
          <li>
            <button type="button" className="underline underline-offset-2 text-foreground" onClick={() => openNewConnection('crowdstrike')}>
              CrowdStrike Mockoon
            </button>{' '}
            — source. Base <code className="font-mono text-[11px]">http://127.0.0.1:3000</code>, list path{' '}
            <code className="font-mono text-[11px]">/crowdstrike/devices</code>, Auth <span className="text-foreground">None</span>.
            Must match your Mockoon routes (not Falcon /devices/queries/…).
          </li>
          <li>
            <button type="button" className="underline underline-offset-2 text-foreground" onClick={() => openNewConnection('form-api')}>
              TopSqill Form API
            </button>{' '}
            — target. Preset fills <code className="font-mono text-[11px]">…/api/form-api</code> (this app — not port 3000).
            Do <span className="text-foreground font-medium">not</span> enter a form id here — that comes after Map &amp; execute → Discover Forms.
          </li>
          <li>
            On the CrowdStrike (source) row click <span className="text-foreground font-medium">Map &amp; execute</span>,
            then Discover Forms and pick your real form.
          </li>
        </ol>
        <p className="text-xs text-muted-foreground">
          If Test fails: delete the CrowdStrike row and recreate with the preset so list path is{' '}
          <code className="font-mono">/crowdstrike/devices</code>. Confirm Mockoon is green on port 3000.
        </p>
      </div>

      <Card className="border-border/70 shadow-none">
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <div className="px-5 py-12 text-center space-y-4">
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                No connections yet. Add your CrowdStrike Mockoon source and TopSqill Form API target to begin.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => openNewConnection('crowdstrike')}>
                  <Plus className="h-4 w-4 mr-1.5" />
                  CrowdStrike source
                </Button>
                <Button variant="outline" onClick={() => openNewConnection('form-api')}>
                  Form API target
                </Button>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-border/60">
              {rows.map((c) => {
                const isSource = c.kind === 'REST_API' || c.kind === 'DATABASE';
                const isTarget = c.kind === 'INTERNAL_APPLICATION_API';
                const isMessaging = c.kind === 'MESSAGING';
                const listPath = c.config?.listPath;
                const toolName = c.config?.tool ? toolNames[c.config.tool] || c.name : null;
                return (
                <li
                  key={c.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {toolName && <ToolLogo name={toolName} />}
                    <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm">{c.name}</span>
                      {isSource && (
                        <Badge variant="secondary" className="font-normal text-[10px]">Source</Badge>
                      )}
                      {isMessaging && (
                        <Badge variant="secondary" className="font-normal text-[10px]">Messages</Badge>
                      )}
                      {isTarget && (
                        <Badge variant="secondary" className="font-normal text-[10px]">Target</Badge>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground break-all">
                      {toolName || `${c.kind} · ${c.authType}`}
                      {c.config?.sample ? ' · sample data' : c.baseUrl ? ` · ${c.baseUrl}` : ''}
                      {listPath ? ` · list ${listPath}` : ''}
                    </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Badge variant="outline" className="font-normal text-[10px]">
                      {c.environment}
                    </Badge>
                    {c.hasCredential && !c.config?.sample && (
                      <Badge variant="secondary" className="font-normal text-[10px]">
                        credential
                      </Badge>
                    )}
                    {!isMessaging && (
                      <Button size="sm" variant="outline" onClick={() => test(c.id)}>
                        Test
                      </Button>
                    )}
                    {toolName && (
                      <Button size="sm" asChild>
                        <Link to={`/vis/catalogue?connection=${c.id}`}>{isMessaging ? 'Send a test message' : 'Bring in records'}</Link>
                      </Button>
                    )}
                    {isSource && !toolName && (
                      <Button
                        size="sm"
                        onClick={() => void useAsSource(c.id)}
                        disabled={startingId === c.id}
                      >
                        {startingId === c.id ? (
                          <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                        ) : (
                          <ArrowRight className="h-3.5 w-3.5 mr-1" />
                        )}
                        Map &amp; execute
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void removeConnection(c.id)}
                      disabled={deletingId === c.id}
                      title="Delete connection"
                    >
                      {deletingId === c.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5 text-module-compliance" />
                      )}
                    </Button>
                  </div>
                </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setActivePreset(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New Connection</DialogTitle>
            <DialogDescription>
              Use the presets. CrowdStrike = Mockoon on your PC. Form API = this TopSqill app
              (…/api/form-api). Secrets are stored as opaque handles and never shown again.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={activePreset === 'crowdstrike' ? 'default' : 'outline'}
              onClick={applyMockoonCrowdStrikePreset}
            >
              1. CrowdStrike Mockoon
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activePreset === 'form-api' ? 'default' : 'outline'}
              onClick={applyInternalFormApiPreset}
            >
              2. Form API target
            </Button>
          </div>

          {activePreset === 'form-api' && (
            <p className="text-xs text-muted-foreground rounded-md border border-border bg-muted/40 px-3 py-2 space-y-1">
              <span className="block">
                Base URL auto-fills to{' '}
                <code className="font-mono">{resolveFormApiBaseUrl()}</code> — not Mockoon port 3000.
              </span>
              <span className="block">
                Auth: leave as None to run as you. For runs started by a workflow, schedule or webhook,
                choose API Key and paste a key with forms and submissions access from{' '}
                <Link to="/integrations?tab=api-keys" className="underline text-foreground">
                  API keys &amp; connectors
                </Link>
                .
              </span>
            </p>
          )}
          {activePreset === 'crowdstrike' && (
            <p className="text-xs text-muted-foreground rounded-md border border-border bg-muted/40 px-3 py-2 space-y-1">
              <span className="block">
                Start Mockoon first. Base URL ={' '}
                <code className="font-mono">http://127.0.0.1:3000</code>. Kind = REST API. Auth = None.
              </span>
              <span className="block">
                List path must match your Mockoon route:{' '}
                <code className="font-mono">/crowdstrike/devices</code> (verify in Mockoon — not{' '}
                <code className="font-mono">/devices/queries/devices/v1</code>).
              </span>
            </p>
          )}

          <div className="grid gap-3 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="conn-name">Name</Label>
              <Input
                id="conn-name"
                value={form.name}
                onChange={(e) => {
                  setActivePreset(null);
                  setForm((f) => ({ ...f, name: e.target.value }));
                }}
                placeholder="CrowdStrike Mockoon"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Kind</Label>
                <Select
                  value={form.kind}
                  onValueChange={(v) => {
                    setActivePreset(null);
                    setForm((f) => ({ ...f, kind: v }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {KINDS.map((k) => (
                      <SelectItem key={k.value} value={k.value}>
                        {k.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Environment</Label>
                <Select
                  value={form.environment}
                  onValueChange={(v) => setForm((f) => ({ ...f, environment: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DEV">DEV</SelectItem>
                    <SelectItem value="UAT">UAT</SelectItem>
                    <SelectItem value="PROD">PROD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="conn-base">Base URL</Label>
              <Input
                id="conn-base"
                value={form.baseUrl}
                onChange={(e) => {
                  setActivePreset(null);
                  setForm((f) => ({ ...f, baseUrl: e.target.value }));
                }}
                placeholder={
                  form.kind === 'INTERNAL_APPLICATION_API'
                    ? resolveFormApiBaseUrl()
                    : 'http://127.0.0.1:3000'
                }
              />
              <p className="text-[11px] text-muted-foreground">
                {form.kind === 'INTERNAL_APPLICATION_API'
                  ? 'Must end with /form-api (or your Form API gateway). Not the same as Mockoon.'
                  : 'Mockoon / external REST root only — no /form-api path.'}
              </p>
            </div>
            {form.kind === 'REST_API' && (
              <div className="space-y-1.5">
                <Label htmlFor="conn-list">List path (optional)</Label>
                <Input
                  id="conn-list"
                  value={form.listPath}
                  onChange={(e) => setForm((f) => ({ ...f, listPath: e.target.value }))}
                  placeholder="/crowdstrike/devices"
                />
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Auth</Label>
                <Select
                  value={form.authType}
                  onValueChange={(v) => setForm((f) => ({ ...f, authType: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AUTH_TYPES.map((a) => (
                      <SelectItem key={a.value} value={a.value}>
                        {a.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="conn-secret">Secret (optional)</Label>
                <Input
                  id="conn-secret"
                  type="password"
                  value={form.secret}
                  onChange={(e) => setForm((f) => ({ ...f, secret: e.target.value }))}
                  placeholder="API key or token"
                  disabled={form.authType === 'NONE'}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                className="rounded border-border"
                checked={form.allowPrivateNetwork}
                onChange={(e) =>
                  setForm((f) => ({ ...f, allowPrivateNetwork: e.target.checked }))
                }
              />
              Allow private / localhost URLs (required for Mockoon on your PC)
            </label>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={create} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : null}
              Create connection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </VisPageShell>
  );
}
