/** Catalogue calls always go to the backend: the browser-only engine cannot keep a sign-in safe. */
import { request } from '@/services/api/apiClient';
import { ensureFormApiTarget } from './formApiTarget';

export interface ToolField {
  key: string;
  label: string;
  placeholder?: string;
  secret?: boolean;
  options?: Array<{ value: string; label: string }>;
  optional?: boolean;
  when?: { field: string; is: string[] };
  multiline?: boolean;
  help?: string;
}

export interface ReadyTool {
  key: string;
  name: string;
  signIn: string;
  steps: string[];
  docsUrl: string;
  fields: ToolField[];
  /** Empty for a tool that only takes messages. */
  lists: Array<{ key: string; label: string; access: string; note?: string }>;
  sends?: boolean;
  reach?: 'internet' | 'either' | 'mid';
  own?: boolean;
}

export interface VisConnection {
  id: string;
  name: string;
  kind: string;
  baseUrl?: string | null;
  config?: { tool?: string; list?: string; values?: Record<string, string>; sample?: boolean; mid?: string };
}

export interface ToolSample {
  list: string;
  count: number;
  record: Record<string, unknown> | null;
}

/** A tool that gives records answers with a sample of them, and one that takes messages with a note. */
export interface Connected {
  sample?: ToolSample;
  note?: string;
}

export interface ChatChannel {
  id: string;
  name: string;
  private: boolean;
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
  connect: (tool: string, body: { name: string; list?: string; values: Record<string, string>; mid?: string }) =>
    call<{ connection: VisConnection } & Connected>(`/catalogue/${tool}/connect`, body),
  midServers: () => call<Array<{ id: string; name: string; online: boolean }>>('/mid-servers'),
  addMidServer: (name: string) => call<{ id: string; name: string; key: string }>('/mid-servers', { name }),
  newMidKey: (id: string) => call<{ id: string; name: string; key: string }>(`/mid-servers/${id}/key`, {}),
  removeMidServer: async (id: string) => {
    const { error } = await request(`/vis/mid-servers/${id}`, { method: 'DELETE' }, true);
    if (error) throw new Error(error.message);
  },
  /** Made-up records, for trying a tool without an account. */
  connectSample: (tool: string, list?: string) =>
    call<{ connection: VisConnection } & Connected>(`/catalogue/${tool}/sample`, { list }),
  updateSignIn: (connectionId: string, values: Record<string, string>) =>
    call<Connected>(`/connections/${connectionId}/sign-in`, { values }),
  channels: (connectionId: string) => call<ChatChannel[]>(`/connections/${connectionId}/channels`),
  /** `sent` is false for sample data, where nothing leaves Topsqill. */
  sendTestMessage: (connectionId: string, channel?: string) => call<{ sent: boolean }>(`/connections/${connectionId}/test-message`, { channel }),
  /** Creates the integration, and the Form API connection first when there is none yet. */
  startIntegration: async (connectionId: string, list: string) => {
    const target = await ensureFormApiTarget(await catalogueApi.connections(), (body) => call<VisConnection>('/connections', body));
    return call<{ integrationId: string }>(`/connections/${connectionId}/integrations`, { list, targetConnectionId: target.id });
  },
};
