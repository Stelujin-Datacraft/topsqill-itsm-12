/** Sends a catalogue request through a MID server, or straight out when the address is public. */
import { getVisStore } from '../store/vis.store';
import { openSecret } from '../security/secret-provider';
import { ask, online } from './broker';
import { publicFetch, toResponse } from './http-request';
import { open, seal, type Sealed } from './seal';
import type { MidAsk } from './local';

export function midRecord(id: string, organizationId: string) {
  const row = getVisStore().get('midServers', id);
  if (!row || row.organizationId !== organizationId) return null;
  return row;
}

export function midFetch(serverId: string, organizationId: string, values: Record<string, string> = {}): typeof fetch {
  return (async (input: string | URL | Request, init: RequestInit = {}) => {
    const row = midRecord(serverId, organizationId);
    if (!row) throw Object.assign(new Error('The MID server for this connection is no longer there. Choose another one.'), { status: 503 });
    if (!online(serverId)) throw Object.assign(new Error(`MID server "${row.name}" is not connected. Start it and try again.`), { status: 503 });
    const secret = openSecret(String(row.secret));
    const askBody: MidAsk = {
      url: String(input),
      method: init.method,
      headers: Object.fromEntries(new Headers(init.headers)),
      body: init.body === undefined || init.body === null ? undefined : String(init.body),
      timeoutMs: 30_000,
      values,
    };
    const sealed = seal(secret, serverId, 'ask', askBody);
    const reply = await ask(serverId, sealed, 50_000);
    const answer = open<{ status: number; headers: Record<string, string>; body: string; iv: string }>(secret, serverId, 'answer', reply, sealed.iv);
    return toResponse(answer);
  }) as typeof fetch;
}

/** Typed-in public addresses use the guarded fetch. Fixed vendor addresses keep the normal one, so tests can stand in. */
export function directFetch(guarded: boolean): typeof fetch | undefined {
  if (!guarded || process.env.VIS_STORE_MEMORY === '1') return undefined;
  return publicFetch;
}
