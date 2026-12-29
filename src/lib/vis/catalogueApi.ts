/** Catalogue calls always go to the backend: the browser-only engine cannot keep a sign-in safe. */
import { request } from '@/services/api/apiClient';
import { ensureFormApiTarget } from './formApiTarget';

export interface ToolField {
  key: string;
  label: string;
  placeholder?: string;
  help?: string;
  secret?: boolean;
  options?: Array<{ value: string; label: string }>;
}

export interface ReadyTool {
  key: string;
  name: string;
  signIn: string;
  steps: string[];
  docsUrl: string;
  fields: ToolField[];
  lists: Array<{ key: string; label: string; access: string; note?: string }>;
}

export interface VisConnection {
  id: string;
  name: string;
  kind: string;
  baseUrl?: string | null;
  config?: { tool?: string; list?: string; values?: Record<string, string>; sample?: boolean };
}

export interface ToolSample {
  list: string;
  count: number;
  record: Record<string, unknown> | null;
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const { data, error } = await request<T>(
    `/vis${path}`,
    body === undefined ? { method: 'GET' } : { method: 'POST', body: JSON.stringify(body) },
    true,
  );
  if (error) throw new Error(error.message);
  return data as T;
}

export const catalogueApi = {
  tools: () => call<ReadyTool[]>('/catalogue'),
  connections: () => call<VisConnection[]>('/connections'),
  connect: (tool: string, body: { name: string; list: string; values: Record<string, string> }) =>
    call<{ connection: VisConnection; sample: ToolSample }>(`/catalogue/${tool}/connect`, body),
  /** Made-up records, for trying a tool without an account. */
  connectSample: (tool: string, list: string) =>
    call<{ connection: VisConnection; sample: ToolSample }>(`/catalogue/${tool}/sample`, { list }),
  updateSignIn: (connectionId: string, values: Record<string, string>) =>
    call<{ sample: ToolSample }>(`/connections/${connectionId}/sign-in`, { values }),
  /** Creates the integration, and the Form API connection first when there is none yet. */
  startIntegration: async (connectionId: string, list: string) => {
    const target = await ensureFormApiTarget(await catalogueApi.connections(), (body) => call<VisConnection>('/connections', body));
    return call<{ integrationId: string }>(`/connections/${connectionId}/integrations`, { list, targetConnectionId: target.id });
  },
};
