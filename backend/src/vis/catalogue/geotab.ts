/**
 * MyGeotab signs in with JSON-RPC and expects the session on every later call.
 * The catalogue still reads the answer as a normal list.
 */
import type { ToolValues } from './tools';

type Session = { path: string; credentials: { database: string; userName: string; sessionId: string } };

const sessions = new Map<string, Session>();

async function call(path: string, body: unknown, signal?: AbortSignal): Promise<any> {
  const host = path === 'ThisServer' ? 'my.geotab.com' : path;
  const res = await fetch(`https://${host}/apiv1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    redirect: 'manual',
    signal,
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok || answer?.error) {
    const message = answer?.error?.message || `Geotab answered HTTP ${res.status}`;
    throw Object.assign(new Error(message), { status: res.status === 200 ? 401 : res.status });
  }
  return answer?.result;
}

async function sessionOf(values: ToolValues, signal?: AbortSignal): Promise<Session> {
  const key = `${values.database}\n${values.username}`;
  const saved = sessions.get(key);
  if (saved) return saved;
  const result = await call('ThisServer', {
    method: 'Authenticate',
    params: { database: values.database, userName: values.username, password: values.password },
  }, signal);
  const credentials = result?.credentials;
  if (!credentials?.sessionId) throw Object.assign(new Error('Geotab did not accept the sign-in.'), { status: 401 });
  const session = { path: String(result.path || 'ThisServer'), credentials };
  sessions.set(key, session);
  return session;
}

/** Takes the place of `fetch` for Geotab. */
export function geotabFetch(values: ToolValues): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const signal = init?.signal || undefined;
    try {
      const session = await sessionOf(values, signal);
      const typeName = url.pathname.includes('User') ? 'User' : 'Device';
      const result = await call(session.path, {
        method: 'Get',
        params: {
          typeName,
          credentials: session.credentials,
          resultsLimit: Number(url.searchParams.get('size') || 100),
        },
      }, signal);
      return Response.json(Array.isArray(result) ? result : []);
    } catch (error) {
      const status = Number((error as { status?: number }).status) || 502;
      return Response.json({ message: error instanceof Error ? error.message : 'Geotab could not be read.' }, { status });
    }
  };
}
