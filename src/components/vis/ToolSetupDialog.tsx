import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, ExternalLink, FlaskConical, Loader2, Plus, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useQuery } from '@tanstack/react-query';
import { ChannelPicker } from '@/components/vis/ChannelPicker';
import { ToolLogo } from '@/components/vis/ToolLogo';
import { catalogueApi, type Connected, type ReadyTool, type ToolSample, type VisConnection } from '@/lib/vis/catalogueApi';
import type { CatalogueTool } from '@/lib/vis/catalogueTools';

type View =
  | { name: 'connections' }
  | { name: 'new' }
  | { name: 'update'; connection: VisConnection }
  /** Bring in records, or send a message. */
  | ({ name: 'use'; connection: VisConnection } & Connected);

interface ToolSetupDialogProps {
  tool: CatalogueTool;
  /** Missing while the tool cannot be connected yet. */
  setup?: ReadyTool;
  connections: VisConnection[];
  openConnectionId?: string | null;
  onChanged: () => void;
  onClose: () => void;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

function ListSelect({ setup, value, onChange }: { setup: ReadyTool; value: string; onChange: (key: string) => void }) {
  const chosen = setup.lists.find((list) => list.key === value);
  return (
    <div className="space-y-1.5">
      <Label htmlFor="tool-list">What to bring in</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="tool-list"><SelectValue /></SelectTrigger>
        <SelectContent>
          {setup.lists.map((list) => <SelectItem key={list.key} value={list.key}>{list.label}</SelectItem>)}
        </SelectContent>
      </Select>
      {chosen && <p className="text-xs text-muted-foreground">Needs: {chosen.access} {chosen.note}</p>}
    </div>
  );
}

function SignInForm({ setup, connection, connectionCount, onDone, onCancel }: {
  setup: ReadyTool;
  /** Set when the sign-in of an existing connection is replaced. */
  connection?: VisConnection;
  connectionCount: number;
  onDone: (connection: VisConnection, result: Connected) => void;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => connection?.config?.values || {});
  const [name, setName] = useState(setup.sends ? '' : connectionCount ? `${setup.name} ${connectionCount + 1}` : setup.name);
  const [list, setList] = useState(setup.lists[0]?.key);
  const [mid, setMid] = useState(connection?.config?.mid || '');
  const servers = useQuery({ queryKey: ['vis-mid-servers'], queryFn: catalogueApi.midServers, enabled: setup.reach === 'either' || setup.reach === 'mid', retry: 1 });
  const [busy, setBusy] = useState<'sign-in' | 'sample' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const insecure = window.location.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(window.location.hostname);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const asked = setup.fields.filter((field) => !field.when || field.when.is.includes(values[field.when.field]));
    const missing = asked.find((field) => !field.optional && !values[field.key]?.trim());
    if (missing) {
      setProblem(missing.options ? `Choose the ${missing.label}.` : `Enter the ${missing.label}.`);
      return;
    }
    setBusy('sign-in');
    setProblem(null);
    try {
      if (connection) {
        onDone(connection, await catalogueApi.updateSignIn(connection.id, values));
      } else {
        if (setup.reach === 'mid' && !mid) {
          setProblem('Choose a MID server.');
          setBusy(null);
          return;
        }
        const result = await catalogueApi.connect(setup.key, { name, list, values, mid: mid || undefined });
        onDone(result.connection, result);
      }
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(null);
    }
  }

  async function trySample() {
    setBusy('sample');
    setProblem(null);
    try {
      const result = await catalogueApi.connectSample(setup.key, list);
      onDone(result.connection, result);
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(null);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" autoComplete="off" noValidate>
      {!connection && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-primary/30 bg-primary/5 px-4 py-3">
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-sm font-medium">No account yet?</p>
            <p className="text-xs text-muted-foreground">{setup.sends ? 'Try every step and see what would be posted.' : `Try every step with made-up ${setup.name} records.`} Nothing is sent to {setup.name}.</p>
          </div>
          <Button type="button" variant="outline" onClick={() => void trySample()} disabled={Boolean(busy)}>
            {busy === 'sample' ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <FlaskConical className="mr-1.5 size-4" />}
            Try with sample data
          </Button>
        </div>
      )}
      <div className="rounded-md border border-border bg-muted/30 px-4 py-3">
        <p className="text-sm font-medium">Get your sign-in details</p>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
          {setup.steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
        <a
          href={setup.docsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex items-center gap-1 text-sm text-primary underline-offset-2 hover:underline"
        >
          Open the {setup.name} guide <ExternalLink className="size-3.5" />
        </a>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {setup.fields.filter((field) => !field.when || field.when.is.includes(values[field.when.field])).map((field) => (
          <div key={field.key} className={field.multiline ? 'space-y-1.5 sm:col-span-2' : 'space-y-1.5'}>
            <Label htmlFor={`tool-${field.key}`}>{field.label}{field.optional ? ' (optional)' : ''}</Label>
            {field.options ? (
              <Select value={values[field.key] || ''} onValueChange={(value) => setValues((v) => ({ ...v, [field.key]: value }))}>
                <SelectTrigger id={`tool-${field.key}`}><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>
                  {field.options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : field.multiline ? (
              <Textarea
                id={`tool-${field.key}`}
                spellCheck={false}
                placeholder={field.placeholder}
                value={values[field.key] || ''}
                onChange={(event) => setValues((v) => ({ ...v, [field.key]: event.target.value }))}
              />
            ) : (
              <Input
                id={`tool-${field.key}`}
                type={field.secret ? 'password' : 'text'}
                autoComplete={field.secret ? 'new-password' : 'off'}
                spellCheck={false}
                placeholder={field.placeholder}
                value={values[field.key] || ''}
                onChange={(event) => setValues((v) => ({ ...v, [field.key]: event.target.value }))}
              />
            )}
            {field.help && <p className="text-xs text-muted-foreground">{field.help}</p>}
          </div>
        ))}
        {(setup.reach === 'either' || setup.reach === 'mid') && (
          <div className="space-y-1.5">
            <Label htmlFor="tool-mid">MID server{setup.reach === 'either' ? ' (optional)' : ''}</Label>
            <Select value={mid || 'none'} onValueChange={(value) => setMid(value === 'none' ? '' : value)}>
              <SelectTrigger id="tool-mid"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>
                {setup.reach === 'either' && <SelectItem value="none">Reach it directly</SelectItem>}
                {(servers.data || []).map((server) => <SelectItem key={server.id} value={server.id}>{server.name}{server.online ? '' : ' (not connected)'}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Use a MID server when the address is only open inside your network. <Link to="/vis/mid-servers" className="text-primary underline-offset-2 hover:underline">Manage MID servers</Link></p>
          </div>
        )}
        {!connection && (
          <>
            {list && <ListSelect setup={setup} value={list} onChange={setList} />}
            <div className="space-y-1.5">
              <Label htmlFor="tool-name">Connection name</Label>
              <Input id="tool-name" value={name} placeholder={!setup.sends ? undefined : values.channel ? `${setup.name}: ${values.channel}` : setup.name} onChange={(event) => setName(event.target.value)} />
              <p className="text-xs text-muted-foreground">How it appears under Connections{setup.sends ? ' and in workflows' : ''}.</p>
            </div>
          </>
        )}
      </div>

      {insecure && (
        <p className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
          This site is open over http, so what you enter here is not encrypted on its way to the server. Use a test account until https is set up.
        </p>
      )}
      {setup.key === 'teams' && <p className="text-sm text-muted-foreground">To check the link, Topsqill posts one test message in the channel.</p>}
      {problem && <Problem>{problem}</Problem>}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <p className="mr-auto text-xs text-muted-foreground">Passwords, keys and secret links are encrypted when saved and never shown again.</p>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel} disabled={Boolean(busy)}>Back</Button>}
        <Button type="submit" disabled={Boolean(busy)}>
          {busy === 'sign-in' && <Loader2 className="mr-1.5 size-4 animate-spin" />}
          {busy === 'sign-in' ? 'Checking the sign-in' : connection ? 'Test and save' : 'Test and connect'}
        </Button>
      </div>
    </form>
  );
}

function BringIn({ setup, connection, sample, onBack }: {
  setup: ReadyTool;
  connection: VisConnection;
  sample?: ToolSample;
  onBack: () => void;
}) {
  const navigate = useNavigate();
  const [list, setList] = useState(sample?.list || connection.config?.list || setup.lists[0].key);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = setup.lists.find((entry) => entry.key === sample?.list)?.label.toLowerCase();
  const shown = Object.entries(sample?.record || {}).filter(([, value]) => value !== null && value !== '').slice(0, 6);

  async function start() {
    setBusy(true);
    setProblem(null);
    try {
      const { integrationId } = await catalogueApi.startIntegration(connection.id, list);
      navigate(`/vis/integrations/${integrationId}?step=0`);
    } catch (error) {
      setProblem(messageOf(error));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {sample && (
        <div className="rounded-md border border-emerald-600/30 bg-emerald-600/5 px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
            {connection.config?.sample ? `Sample data. ${setup.name} gives ${label} like this:` : sample.count ? `Connected. ${setup.name} answered with ${label}, for example:` : `Connected, but this sign-in cannot see any ${label} yet.`}
          </p>
          {shown.length > 0 && (
            <dl className="mt-2 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
              {shown.map(([field, value]) => (
                <div key={field} className="contents">
                  <dt className="truncate text-muted-foreground">{field}</dt>
                  <dd className="truncate">{String(value)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
      <ListSelect setup={setup} value={list} onChange={setList} />
      <p className="text-sm text-muted-foreground">Next, you choose the form to fill, check which field goes where, and try it before anything is written.</p>
      {problem && <Problem>{problem}</Problem>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onBack} disabled={busy}>{sample ? 'Later' : 'Back'}</Button>
        <Button onClick={() => void start()} disabled={busy}>
          {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
          Choose a form
          {busy ? null : <ArrowRight className="ml-1.5 size-4" />}
        </Button>
      </div>
    </div>
  );
}

function SendMessage({ setup, connection, note, onBack }: {
  setup: ReadyTool;
  connection: VisConnection;
  note?: string;
  onBack: () => void;
}) {
  const [channel, setChannel] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const picksChannel = setup.key === 'slack';
  const place = channel ? `#${channel.name}` : connection.config?.values?.channel || 'the channel';

  async function send() {
    if (picksChannel && !channel) {
      setProblem('Choose a channel.');
      return;
    }
    setBusy(true);
    setProblem(null);
    setResult(null);
    try {
      const { sent } = await catalogueApi.sendTestMessage(connection.id, channel?.id);
      setResult(sent ? `${setup.name} took the message. Check that it appears in ${place}.` : `This worked with sample data. With a real account, the message would now be in ${place}.`);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {note && (
        <p className="flex items-center gap-2 rounded-md border border-emerald-600/30 bg-emerald-600/5 px-4 py-3 text-sm font-medium">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-600" /> {note}
        </p>
      )}
      {picksChannel && <ChannelPicker connectionId={connection.id} value={channel?.id} valueName={channel?.name} onChange={setChannel} />}
      <div className="rounded-md border border-border bg-muted/30 px-4 py-3 text-sm">
        <p className="font-medium">Send messages from a workflow</p>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-muted-foreground">
          <li>Open a workflow and add an action.</li>
          <li>Choose "Send Email, Chat Message or Notification", then "{setup.name} message".</li>
          <li>Choose this connection and write the message. It can include fields and a link to the record.</li>
        </ol>
      </div>
      {result && <p role="status" className="text-sm text-emerald-700">{result}</p>}
      {problem && <Problem>{problem}</Problem>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onBack} disabled={busy}>{note ? 'Done' : 'Back'}</Button>
        <Button variant="outline" asChild><Link to="/workflows">Open workflows</Link></Button>
        <Button onClick={() => void send()} disabled={busy}>
          {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Send className="mr-1.5 size-4" />}
          Send a test message
        </Button>
      </div>
    </div>
  );
}

export function ToolSetupDialog({ tool, setup, connections, openConnectionId, onChanged, onClose }: ToolSetupDialogProps) {
  const navigate = useNavigate();
  const [view, setView] = useState<View>(() => {
    const opened = connections.find((connection) => connection.id === openConnectionId);
    if (opened) return { name: 'use', connection: opened };
    return { name: connections.length ? 'connections' : 'new' };
  });

  // Deleting the last connection elsewhere leaves nothing to list here.
  useEffect(() => {
    if (view.name === 'connections' && !connections.length) setView({ name: 'new' });
  }, [connections.length, view.name]);

  function done(connection: VisConnection, result: Connected) {
    onChanged();
    setView({ name: 'use', connection, sample: result.sample, note: result.note });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <ToolLogo name={tool.name} className="size-12" />
            <div className="min-w-0 space-y-1 text-left">
              <DialogTitle>
                {view.name === 'update' ? `${view.connection.config?.sample ? 'Use a real account' : 'Update sign-in'}: ${view.connection.name}` : tool.name}
              </DialogTitle>
              <DialogDescription>
                {tool.purpose}{setup ? `. Signs in with: ${setup.signIn.toLowerCase()}.` : `. ${tool.industry}.`}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {!setup ? (
          <div className="space-y-4">
            <p className="text-sm">The setup for {tool.name} could not be loaded.</p>
            <div className="flex justify-end">
              <Button variant="outline" onClick={onClose}>Close</Button>
            </div>
          </div>
        ) : view.name === 'new' || view.name === 'update' ? (
          <SignInForm
            key={view.name}
            setup={setup}
            connection={view.name === 'update' ? view.connection : undefined}
            connectionCount={connections.length}
            onDone={done}
            onCancel={connections.length ? () => setView({ name: 'connections' }) : undefined}
          />
        ) : view.name === 'use' && setup.sends ? (
          <SendMessage
            setup={setup}
            connection={view.connection}
            note={view.note}
            onBack={() => (view.note ? onClose() : setView({ name: 'connections' }))}
          />
        ) : view.name === 'use' ? (
          <BringIn
            setup={setup}
            connection={view.connection}
            sample={view.sample}
            onBack={() => (view.sample ? onClose() : setView({ name: 'connections' }))}
          />
        ) : (
          <div className="space-y-4">
            <ul className="divide-y divide-border rounded-md border border-border">
              {connections.map((connection) => (
                <li key={connection.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{connection.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{connection.config?.sample ? (setup.sends ? 'Sample data, nothing is sent' : 'Made-up records, no account') : connection.config?.values?.channel || connection.baseUrl}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setView({ name: 'update', connection })}>
                    {connection.config?.sample ? 'Use a real account' : 'Update sign-in'}
                  </Button>
                  <Button size="sm" onClick={() => setView({ name: 'use', connection })}>{setup.sends ? 'Send a message' : 'Bring in records'}</Button>
                </li>
              ))}
            </ul>
            <div className="flex justify-end">
              <Button variant="outline" onClick={() => setView({ name: 'new' })}>
                <Plus className="mr-1.5 size-4" /> Connect another {setup.key === 'teams' ? 'channel' : 'account'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
