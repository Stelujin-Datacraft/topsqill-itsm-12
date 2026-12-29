import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { PageSearch } from '@/components/shared/PageSearch';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToolLogo } from '@/components/vis/ToolLogo';
import { ToolSetupDialog } from '@/components/vis/ToolSetupDialog';
import { VisPageShell, VisSubnav } from '@/components/vis/VisPageShell';
import { catalogueApi } from '@/lib/vis/catalogueApi';
import { CATALOGUE_INDUSTRIES, CATALOGUE_TOOLS, EVERY_INDUSTRY, type CatalogueTool } from '@/lib/vis/catalogueTools';
import { cn } from '@/lib/utils';

const ALL = 'all';
const PAGE_SIZE = 60;

type Status = 'connected' | 'ready' | 'details';
const STATUS_ORDER: Status[] = ['connected', 'ready', 'details'];
const STATUS_LABEL: Record<Status, string> = { connected: 'Connected', ready: 'Ready to connect', details: 'Needs your details' };

function StatusBadge({ status }: { status: Status }) {
  return (
    <Badge
      variant={status === 'details' ? 'outline' : 'secondary'}
      className={cn(
        'font-normal',
        status === 'connected' && 'bg-emerald-600/10 text-emerald-700 dark:text-emerald-400',
        status === 'ready' && 'bg-primary/10 text-primary',
        status === 'details' && 'text-muted-foreground',
      )}
    >
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export default function VisCatalogue() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [industry, setIndustry] = useState(ALL);
  const [purpose, setPurpose] = useState(ALL);
  const [status, setStatus] = useState<Status | typeof ALL>(ALL);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [opened, setOpened] = useState<CatalogueTool | null>(null);
  const term = useDeferredValue(search.trim().toLowerCase());

  const tools = useQuery({ queryKey: ['vis-catalogue'], queryFn: catalogueApi.tools, retry: 1 });
  const connections = useQuery({ queryKey: ['vis-catalogue-connections'], queryFn: catalogueApi.connections, retry: 1, staleTime: 0, refetchOnMount: 'always' });
  const loading = tools.isLoading || connections.isLoading;
  const error = tools.error || connections.error;

  const setupByName = useMemo(() => new Map((tools.data || []).map((tool) => [tool.name, tool])), [tools.data]);
  const [connected, sampled] = useMemo(() => {
    const toolsOf = (sample: boolean) => new Set(
      (connections.data || []).filter((connection) => Boolean(connection.config?.sample) === sample).map((connection) => connection.config?.tool).filter(Boolean),
    );
    return [toolsOf(false), toolsOf(true)];
  }, [connections.data]);
  const listed = useMemo(
    () => CATALOGUE_TOOLS
      .map((tool) => {
        const setup = setupByName.get(tool.name);
        const toolStatus: Status = connected.has(setup?.key || '') ? 'connected' : !setup || setup.own ? 'details' : 'ready';
        return { ...tool, status: toolStatus, sampled: Boolean(setup && sampled.has(setup.key)) };
      })
      .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)),
    [setupByName, connected, sampled],
  );

  const matching = useMemo(
    () => listed.filter((tool) => (industry === ALL || tool.industry === industry)
      && (purpose === ALL || tool.purpose === purpose)
      && (!term || `${tool.name} ${tool.purpose} ${tool.industry}`.toLowerCase().includes(term))),
    [listed, industry, purpose, term],
  );
  const counts = useMemo(() => {
    const totals = { all: matching.length, connected: 0, ready: 0, details: 0 };
    for (const tool of matching) totals[tool.status] += 1;
    return totals;
  }, [matching]);
  const results = useMemo(() => {
    const kept = status === ALL ? matching : matching.filter((tool) => tool.status === status);
    if (!term) return kept;
    const named = (tool: CatalogueTool) => (tool.name.toLowerCase().includes(term) ? 0 : 1);
    return [...kept].sort((a, b) => named(a) - named(b));
  }, [matching, status, term]);

  useEffect(() => setVisible(PAGE_SIZE), [term, industry, purpose, status]);

  // Connections links here with the connection to use, and a workflow with the tool to connect.
  const linkedId = params.get('connection');
  const linkedTool = params.get('tool');
  useEffect(() => {
    if (!(linkedId || linkedTool) || opened || loading) return;
    const key = linkedTool || connections.data?.find((connection) => connection.id === linkedId)?.config?.tool;
    const setup = tools.data?.find((tool) => tool.key === key);
    const tool = setup && CATALOGUE_TOOLS.find((entry) => entry.name === setup.name);
    if (tool) setOpened(tool);
  }, [linkedId, linkedTool, opened, loading, connections.data, tools.data]);

  function close() {
    setOpened(null);
    if (linkedId || linkedTool) setParams({}, { replace: true });
  }

  const purposes = industry === ALL ? [] : CATALOGUE_INDUSTRIES.find((entry) => entry.name === industry)?.purposes || [];
  const openedSetup = opened ? setupByName.get(opened.name) : undefined;

  return (
    <VisPageShell
      title="Catalogue"
      description="Choose a tool, sign in, and bring its records into your forms or send messages to it."
    >
      <VisSubnav active="catalogue" />

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-24 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" /> Loading the catalogue
        </div>
      ) : error ? (
        <div className="space-y-3 py-12 text-center">
          <p className="font-medium">The catalogue could not be loaded.</p>
          <p className="text-sm text-muted-foreground">{error.message}</p>
          <Button variant="outline" onClick={() => { void tools.refetch(); void connections.refetch(); }}>Try again</Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <PageSearch value={search} onChange={setSearch} placeholder="Search tools" />
            <Select value={industry} onValueChange={(value) => { setIndustry(value); setPurpose(ALL); }}>
              <SelectTrigger className="h-10 w-full sm:w-64" aria-label="Industry"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All industries</SelectItem>
                {CATALOGUE_INDUSTRIES.map(({ name }) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
              </SelectContent>
            </Select>
            {purposes.length > 1 && (
              <Select value={purpose} onValueChange={setPurpose}>
                <SelectTrigger className="h-10 w-full sm:w-64" aria-label="Used for"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All uses</SelectItem>
                  {purposes.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Status">
            {([ALL, ...STATUS_ORDER] as const).map((value) => (
              <Button
                key={value}
                size="sm"
                variant={status === value ? 'default' : 'outline'}
                aria-pressed={status === value}
                onClick={() => setStatus(value)}
              >
                {value === ALL ? 'All' : STATUS_LABEL[value]} ({counts[value].toLocaleString()})
              </Button>
            ))}
          </div>

          {results.length === 0 ? (
            <div className="space-y-3 rounded-md border border-dashed border-border py-12 text-center">
              <p className="text-sm text-muted-foreground">No tools match.</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setSearch(''); setIndustry(ALL); setPurpose(ALL); setStatus(ALL); }}
              >
                Clear search and filters
              </Button>
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {results.slice(0, visible).map((tool) => (
                <li key={tool.name}>
                  <button
                    type="button"
                    onClick={() => setOpened(tool)}
                    className="flex h-full w-full items-start gap-3 rounded-md border border-border/70 bg-card p-4 text-left transition-colors hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ToolLogo name={tool.name} />
                    <span className="min-w-0 flex-1 space-y-1.5">
                      <span className="block text-sm font-medium leading-snug">{tool.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {tool.purpose}{tool.industry === EVERY_INDUSTRY ? '' : ` · ${tool.industry}`}
                      </span>
                      <span className="flex flex-wrap gap-1.5">
                        <StatusBadge status={tool.status} />
                        {tool.sampled && <Badge variant="outline" className="font-normal text-muted-foreground">Sample data</Badge>}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {results.length > visible && (
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs text-muted-foreground">Showing {visible} of {results.length.toLocaleString()}</p>
              <Button variant="outline" onClick={() => setVisible((count) => count + PAGE_SIZE)}>Show more</Button>
            </div>
          )}
          {industry !== ALL && industry !== EVERY_INDUSTRY && (
            <p className="text-center text-sm text-muted-foreground">
              These are the tools made for this industry.{' '}
              <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => { setIndustry(EVERY_INDUSTRY); setPurpose(ALL); }}>
                See tools used in every industry
              </button>
            </p>
          )}
          <p className="text-center text-xs text-muted-foreground">Names and logos belong to their owners.</p>
        </>
      )}

      {opened && (
        <ToolSetupDialog
          key={opened.name}
          tool={opened}
          setup={openedSetup}
          connections={(connections.data || []).filter((connection) => openedSetup && connection.config?.tool === openedSetup.key)}
          openConnectionId={linkedId}
          onChanged={() => { void queryClient.invalidateQueries({ queryKey: ['vis-catalogue-connections'] }); }}
          onClose={close}
        />
      )}
    </VisPageShell>
  );
}
