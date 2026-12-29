/**
 * Tools without a ready-made setup. The person enters the address and sign-in, or points a MID server
 * at a database or a folder. Each catalogue name gets its own setup so the catalogue can connect it.
 */
import { CATALOGUE_NAMES } from './catalogue-names';
import { slug } from './define';
import { DATABASES, FILES } from './ready-made/databases';
import { READY_MADE } from './ready-made';
import type { ToolAuth, ToolDefinition, ToolField, ToolList, ToolValues } from './tools';

const FIRST = new Set(['ServiceNow', 'Jira', 'Microsoft Entra ID', 'Microsoft Intune', 'Microsoft Azure', 'Amazon Web Services', 'CrowdStrike Falcon', 'Tenable', 'Salesforce', 'Zoho CRM', 'Slack', 'Microsoft Teams']);
const READY = new Set([...READY_MADE.map((tool) => tool.name), ...FIRST]);

const signIn: ToolField = {
  key: 'signIn', label: 'Sign-in',
  options: [
    { value: 'none', label: 'No sign-in' },
    { value: 'bearer', label: 'Bearer token' },
    { value: 'header', label: 'Key in a header' },
    { value: 'basic', label: 'User name and password' },
    { value: 'client', label: 'Client ID and secret' },
  ],
};

function authOf(values: ToolValues): ToolAuth {
  if (values.signIn === 'bearer') return { kind: 'headers', headers: (v) => ({ Authorization: `Bearer ${v.apiKey}` }) };
  if (values.signIn === 'header') return { kind: 'headers', headers: (v) => ({ [v.headerName || 'X-Api-Key']: v.apiKey }) };
  if (values.signIn === 'basic') return { kind: 'basic', username: 'username', password: 'password' };
  if (values.signIn === 'client') {
    return {
      kind: 'token',
      url: (v) => v.tokenUrl,
      body: (v) => ({ grant_type: 'client_credentials', client_id: v.clientId, client_secret: v.clientSecret }),
    };
  }
  return { kind: 'headers', headers: () => ({}) };
}

const ownFields: ToolField[] = [
  { key: 'server', label: 'Address', placeholder: 'https://api.example.com', pattern: /^https?:\/\/[a-z0-9.[\]:_-]+(\/[\w.~%/-]*)?$/i, patternHint: 'an address such as https://api.example.com' },
  { key: 'path', label: 'Records path', placeholder: '/v1/records', help: 'The path that returns the records. {size} is replaced by the page size.', pattern: /^\/[\w.~%/?=&{}-]*$/, patternHint: 'a path that starts with /' },
  signIn,
  { key: 'apiKey', label: 'Token or key', secret: true, when: { field: 'signIn', is: ['bearer', 'header'] } },
  { key: 'headerName', label: 'Header name', placeholder: 'X-Api-Key', when: { field: 'signIn', is: ['header'] } },
  { key: 'username', label: 'User name', when: { field: 'signIn', is: ['basic'] } },
  { key: 'password', label: 'Password', secret: true, when: { field: 'signIn', is: ['basic'] } },
  { key: 'clientId', label: 'Client ID', when: { field: 'signIn', is: ['client'] } },
  { key: 'clientSecret', label: 'Client secret', secret: true, when: { field: 'signIn', is: ['client'] } },
  { key: 'tokenUrl', label: 'Token address', placeholder: 'https://api.example.com/oauth/token', when: { field: 'signIn', is: ['client'] }, pattern: /^https:\/\/\S+$/i, patternHint: 'an https address' },
  { key: 'items', label: 'Where the records are', placeholder: 'items', help: 'Leave empty when the answer is the list itself.', optional: true },
  { key: 'paging', label: 'Paging', options: [{ value: 'none', label: 'One page' }, { value: 'page', label: 'Page number' }, { value: 'offset', label: 'Records already read' }], optional: true },
];

const records: ToolList = {
  key: 'records', label: 'Records', path: '{path}', pageSize: 100, items: '', paging: { kind: 'none' }, idField: 'id',
  sample: 'id,name,status,updated_at', access: 'A sign-in that can read the records.',
};

function ownApi(name: string, purpose: string): ToolDefinition {
  return {
    key: slug(name), name, signIn: 'Your details', reach: 'either',
    steps: [
      `There is no ready-made setup for ${name}. Enter the web address that returns its records.`,
      'Choose how it signs in, then test the connection. If the address is only open inside your network, choose a MID server.',
      `Used for: ${purpose}.`,
    ],
    docsUrl: 'https://developer.mozilla.org/en-US/docs/Web/HTTP',
    fields: ownFields,
    baseUrl: (v) => v.server.replace(/\/+$/, ''),
    auth: { kind: 'headers', headers: () => ({}) },
    lists: [records],
    resolve: (list, values) => ({
      ...list,
      path: values.path.includes('{size}') || values.paging === 'none' || !values.paging ? values.path : `${values.path}${values.path.includes('?') ? '&' : '?'}${values.paging === 'offset' ? 'offset=0&limit={size}' : 'page=1&limit={size}'}`,
      items: values.items || '',
      paging: values.paging === 'page' ? { kind: 'page', param: 'page' } : values.paging === 'offset' ? { kind: 'offset', param: 'offset' } : { kind: 'none' },
    }),
  };
}

/** Replaces the sign-in after the values are known. Called by the client through auth.headers, which cannot see the choice, so the service swaps it. */
export function withOwnAuth(tool: ToolDefinition, values: ToolValues): ToolDefinition {
  if (tool.signIn !== 'Your details') return tool;
  return { ...tool, auth: authOf(values) };
}

const databaseNames = new Set(DATABASES.map((tool) => tool.name));

export const OWN_TOOLS: ToolDefinition[] = [
  FILES,
  ...CATALOGUE_NAMES.filter((entry) => !READY.has(entry.name) && !databaseNames.has(entry.name)).map((entry) => ownApi(entry.name, entry.purpose)),
];

export const CATALOGUE_SETUPS = (): ToolDefinition[] => {
  const ready = new Map([...READY_MADE].map((tool) => [tool.name, tool]));
  return CATALOGUE_NAMES.map((entry) => ready.get(entry.name) || OWN_TOOLS.find((tool) => tool.name === entry.name) || DATABASES.find((tool) => tool.name === entry.name)!).filter(Boolean);
};
