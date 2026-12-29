import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { VisPageShell, VisSubnav } from '@/components/vis/VisPageShell';
import { catalogueApi } from '@/lib/vis/catalogueApi';

export default function VisMidServers() {
  const queryClient = useQueryClient();
  const servers = useQuery({ queryKey: ['vis-mid-servers'], queryFn: catalogueApi.midServers, retry: 1 });
  const [name, setName] = useState('');
  const [key, setKey] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const origin = window.location.origin;

  async function add() {
    setBusy(true);
    setProblem(null);
    try {
      const created = await catalogueApi.addMidServer(name);
      setKey(created.key);
      setName('');
      await queryClient.invalidateQueries({ queryKey: ['vis-mid-servers'] });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <VisPageShell title="MID servers" description="A MID server runs on your network and lets Topsqill read systems that are not open to the internet.">
      <VisSubnav active="mid" />
      <div className="space-y-4 rounded-md border border-border p-4">
        <div className="space-y-1.5">
          <Label htmlFor="mid-name">Name</Label>
          <Input id="mid-name" value={name} placeholder="Office network" onChange={(event) => setName(event.target.value)} />
        </div>
        <Button onClick={() => void add()} disabled={busy}>{busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}Add a MID server</Button>
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        {key && (
          <div className="space-y-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
            <p className="font-medium">Copy this key now. It is not shown again.</p>
            <p className="break-all font-mono text-xs">{key}</p>
            <p>On a computer that can reach the system, download the program and start it. Oracle Database also needs the Oracle client library, and SAP HANA needs the hdb package, on that computer.</p>
            <p className="break-all font-mono text-xs">node topsqill-mid-server.cjs --url {origin} --key {key}</p>
            <Button variant="outline" asChild><a href="/api/vis/mid/program">Download the MID server</a></Button>
          </div>
        )}
      </div>
      {servers.isLoading ? <p className="text-sm text-muted-foreground">Loading MID servers</p> : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {(servers.data || []).map((server) => (
            <li key={server.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{server.name}</p>
                <p className="text-xs text-muted-foreground">{server.online ? 'Connected' : 'Not connected'}</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => void catalogueApi.newMidKey(server.id).then((row) => setKey(row.key))}>New key</Button>
              <Button size="sm" variant="outline" onClick={() => void catalogueApi.removeMidServer(server.id).then(() => queryClient.invalidateQueries({ queryKey: ['vis-mid-servers'] })).catch((error) => setProblem(error.message))}>Delete</Button>
            </li>
          ))}
          {!servers.data?.length && <li className="px-4 py-6 text-sm text-muted-foreground">No MID server yet.</li>}
        </ul>
      )}
    </VisPageShell>
  );
}
