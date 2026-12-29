/** Short ways to describe a tool. Each ready-made file uses these, so that a tool takes only a few lines. */
import { createHmac, createSign } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import type { BodyPage, Paging, ToolAuth, ToolDefinition, ToolField, ToolList, ToolValues } from './tools';

export const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i;

export const microsoft = (resource: string): ToolAuth => ({
  kind: 'token',
  url: (v) => `https://login.microsoftonline.com/${v.tenant}/oauth2/v2.0/token`,
  body: (v) => ({
    grant_type: 'client_credentials',
    client_id: v.clientId,
    client_secret: v.clientSecret,
    scope: `${resource}/.default`,
  }),
});

export const MICROSOFT_FIELDS: ToolField[] = [
  {
    key: 'tenant', label: 'Tenant ID', placeholder: '00000000-0000-0000-0000-000000000000',
    help: 'On the app registration\'s Overview page, "Directory (tenant) ID".',
    pattern: GUID, patternHint: 'a tenant ID such as 00000000-0000-0000-0000-000000000000',
  },
  {
    key: 'clientId', label: 'Application ID', placeholder: '00000000-0000-0000-0000-000000000000',
    help: 'On the same page, "Application (client) ID".',
    pattern: GUID, patternHint: 'an application ID such as 00000000-0000-0000-0000-000000000000',
  },
  { key: 'clientSecret', label: 'Client secret', help: 'The secret\'s Value, not its Secret ID.', secret: true },
];

export const graphSteps = (permissions: string) => [
  'In the Microsoft Entra admin centre, open App registrations and create an app for Topsqill.',
  `Under API permissions, add these Microsoft Graph application permissions: ${permissions}. Then choose "Grant admin consent".`,
  'Under Certificates & secrets, create a client secret and copy its Value.',
];

export const graphList = (list: Pick<ToolList, 'key' | 'label' | 'path' | 'pageSize' | 'access'>): ToolList => ({
  ...list, items: 'value', paging: { kind: 'link', at: '@odata.nextLink' }, idField: 'id',
});

export const ZOHO_FIELDS: ToolField[] = [
  {
    key: 'region', label: 'Data centre', help: 'The ending of the address you use to open Zoho.',
    options: [
      { value: 'com', label: 'United States (zoho.com)' },
      { value: 'in', label: 'India (zoho.in)' },
      { value: 'eu', label: 'Europe (zoho.eu)' },
      { value: 'com.au', label: 'Australia (zoho.com.au)' },
      { value: 'jp', label: 'Japan (zoho.jp)' },
      { value: 'ca', label: 'Canada (zohocloud.ca)' },
      { value: 'sa', label: 'Saudi Arabia (zoho.sa)' },
    ],
  },
  { key: 'clientId', label: 'Client ID' },
  { key: 'clientSecret', label: 'Client secret', secret: true },
  { key: 'code', label: 'Generated code', secret: true, oneTime: true },
];

export const zohoSteps = (scope: string) => [
  'Open the Zoho API Console and create a Self Client. Copy its client ID and client secret.',
  `Open Generate Code, enter the scope ${scope}, choose 10 minutes and create the code.`,
  'Enter the code here before it runs out. It works once, so make a new one if you need to try again.',
];

export const zohoAuth: ToolAuth = {
  kind: 'token',
  url: (v) => `https://accounts.${v.region === 'ca' ? 'zohocloud' : 'zoho'}.${v.region}/oauth/v2/token`,
  body: (v) => ({ grant_type: 'refresh_token', client_id: v.clientId, client_secret: v.clientSecret, refresh_token: v.refreshToken }),
  exchange: {
    body: (v) => ({ grant_type: 'authorization_code', client_id: v.clientId, client_secret: v.clientSecret, code: v.code }),
    keep: { refresh_token: 'refreshToken' },
  },
  scheme: 'Zoho-oauthtoken',
};

/** Same key as the browser makes from a catalogue name. */
export const slug = (name: string) => name.toLowerCase().replace(/&/g, 'and').replace(/\+/g, 'plus').normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------------------------------------------------------------------------------------- Fields

export const text = (key: string, label: string, placeholder?: string, help?: string, more: Partial<ToolField> = {}): ToolField => ({ key, label, placeholder, help, ...more });
export const hidden = (key: string, label: string, help?: string, more: Partial<ToolField> = {}): ToolField => ({ key, label, help, secret: true, ...more });
export const choice = (key: string, label: string, options: Record<string, string>, help?: string): ToolField => ({
  key, label, help, options: Object.entries(options).map(([value, name]) => ({ value, label: name })),
});
export const apiKey = (label = 'API key', help?: string) => hidden('apiKey', label, help);
/** The part of an address in front of `ending`. */
export const site = (ending: string, label = 'Site name', placeholder = 'acme'): ToolField => ({
  key: 'site', label, placeholder, pattern: NAME, help: `The part before ${ending} in your address.`, patternHint: `only the part before ${ending}, such as ${placeholder}`,
});
/** An ID or name that becomes part of a path or a host name. */
export const part = (key: string, label: string, placeholder?: string, help?: string): ToolField => ({
  key, label, placeholder, help, pattern: /^[\w.@~-]+$/, patternHint: 'letters, numbers, dots, dashes and underscores only',
});
export const address = (placeholder: string, help?: string, label = 'Address'): ToolField => ({
  key: 'server', label, placeholder, help,
  pattern: /^https?:\/\/[a-z0-9.[\]:_-]+(\/[\w.~%/-]*)?$/i, patternHint: `an address such as ${placeholder}, without a question mark or a sign-in in it`,
});
export const email: ToolField = { key: 'email', label: 'Account email', placeholder: 'name@company.com', pattern: /^[^\s:@]+@[^\s:@]+$/, patternHint: 'an email address' };
export const login: ToolField[] = [
  { key: 'username', label: 'User name', pattern: /^[^:]+$/, patternHint: 'a user name without a colon' },
  { key: 'password', label: 'Password', secret: true },
];
export const client: ToolField[] = [text('clientId', 'Client ID'), hidden('clientSecret', 'Client secret')];

// --------------------------------------------------------------------------------------- Sign-in

export const base64 = (value: string) => Buffer.from(value).toString('base64');
export const signedWith = (headers: (values: ToolValues, url: URL) => Record<string, string>): ToolAuth => ({ kind: 'headers', headers });
export const header = (name: string, key = 'apiKey', before = '', more: Record<string, string> = {}): ToolAuth => signedWith((v) => ({ [name]: `${before}${v[key]}`, ...more }));
export const bearer = (key = 'apiKey', more?: Record<string, string>) => header('Authorization', key, 'Bearer ', more);
export const basic = (username = 'username', password = 'password'): ToolAuth => ({ kind: 'basic', username, password });
/** Basic sign-in where the key is the user name. */
export const keyAsUser = (password = '', key = 'apiKey') => signedWith((v) => ({ Authorization: `Basic ${base64(`${v[key]}:${password}`)}` }));
export const inAddress = (name: string, key = 'apiKey'): ToolAuth => ({ kind: 'query', query: (v) => ({ [name]: v[key] }) });
export const noSignIn: ToolAuth = signedWith(() => ({}));

type Token = Extract<ToolAuth, { kind: 'token' }>;
/** A client ID and secret that are swapped for a short-lived token. */
export const clientToken = (url: string | ((values: ToolValues) => string), body: Record<string, string> | ((values: ToolValues) => Record<string, unknown>) = {}, more: Partial<Token> = {}): ToolAuth => ({
  kind: 'token',
  url: typeof url === 'string' ? () => url : url,
  body: (v) => (typeof body === 'function' ? body(v) : { grant_type: 'client_credentials', client_id: v.clientId, client_secret: v.clientSecret, ...body }),
  ...more,
});
/** The same, for tools that want the client in a header. */
export const clientHeaderToken = (url: string | ((values: ToolValues) => string), body: Record<string, string> = {}, more: Partial<Token> = {}) => clientToken(
  url, () => ({ grant_type: 'client_credentials', ...body }), { headers: (v) => ({ Authorization: `Basic ${base64(`${v.clientId}:${v.clientSecret}`)}` }), ...more },
);

const encoded = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
export function signedToken(claims: object, key: string, algorithm: 'RS256' | 'HS256' = 'RS256', extra: object = {}): string {
  const content = `${encoded({ alg: algorithm, typ: 'JWT', ...extra })}.${encoded(claims)}`;
  try {
    const signature = algorithm === 'HS256' ? createHmac('sha256', key).update(content).digest('base64url') : createSign('RSA-SHA256').update(content).sign(key, 'base64url');
    return `${content}.${signature}`;
  } catch {
    throw new BadRequestException('The private key could not be used. Paste the whole key, from BEGIN to END.');
  }
}

export const googleKey: ToolField = {
  key: 'keyFile', label: 'Service account key', secret: true, multiline: true, placeholder: '{ "type": "service_account", ... }',
  help: 'Open the downloaded JSON file and paste everything in it.',
};
export const googleUser = text('user', 'Read as', 'admin@company.com', 'The person whose data is read.', { pattern: email.pattern, patternHint: email.patternHint });

export const google = (...scopes: string[]): ToolAuth => clientToken('https://oauth2.googleapis.com/token', (v) => {
  let key: { client_email?: string; private_key?: string; private_key_id?: string } | null = null;
  try { key = JSON.parse(v.keyFile); } catch { /* told below */ }
  if (!key?.client_email || !key.private_key) throw new BadRequestException('That is not a service account key. Paste everything in the JSON file that Google gave you.');
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: key.client_email, scope: scopes.map((scope) => `https://www.googleapis.com/auth/${scope}`).join(' '), aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600, ...(v.user ? { sub: v.user } : {}) };
  return { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedToken(claims, key.private_key, 'RS256', { kid: key.private_key_id }) };
});
export const googleSteps = (api: string, share: string) => [
  `In the Google Cloud console, choose a project and turn on the ${api}.`,
  'Open IAM & Admin, then Service Accounts, create an account for Topsqill and add a JSON key to it.',
  share,
];
export const delegation = (...scopes: string[]) => `In the Google Admin console, open Security, API controls, Domain-wide delegation. Add the service account's client ID with ${scopes.length > 1 ? 'these scopes' : 'this scope'}: ${scopes.map((scope) => `https://www.googleapis.com/auth/${scope}`).join(', ')}`;

// ----------------------------------------------------------------------------------------- Lists

export const none: Paging = { kind: 'none' };
export const nextHeader: Paging = { kind: 'header' };
export const page = (param = 'page', first?: number): Paging => ({ kind: 'page', param, first });
export const offset = (param = 'offset'): Paging => ({ kind: 'offset', param });
export const link = (at: string, carry?: string): Paging => ({ kind: 'link', at, carry });
export const token = (at: string, param: string): Paging => ({ kind: 'token', at, param });
export const last = (param: string, field = 'id'): Paging => ({ kind: 'last', param, field });
export const inBody = (at?: string, path?: string): Paging => ({ kind: 'body', at, path });

/** One list. `sample` names the fields of a record, and the first one tells records apart. */
export const list = (label: string, path: string, items: string, paging: Paging, sample: string, more: Partial<ToolList> = {}): ToolList => ({
  key: slug(label), label, path, items, paging, sample, pageSize: 100, idField: sample.split(',')[0], access: `Permission to read ${label.toLowerCase()}.`, ...more,
});

/** One GraphQL list. `query` has `$size` and `$after` as variables, or its own through `variables`. */
export const graph = (label: string, path: string, query: string, items: string, cursor: string, sample: string, more: Partial<ToolList> & { variables?: (page: BodyPage) => object } = {}): ToolList => {
  const { variables, ...rest } = more;
  return list(label, path, items, cursor ? inBody(cursor) : none, sample, {
    body: (_v, p) => ({ query, variables: variables ? variables(p) : { size: p.size, after: p.cursor || null } }), ...rest,
  });
};

export interface ToolSpec extends Partial<Omit<ToolDefinition, 'name' | 'fields' | 'auth' | 'lists' | 'steps' | 'docsUrl' | 'baseUrl'>> {
  signIn?: string;
  how: string | string[];
  docs: string;
  fields: ToolField[];
  base: string | ((values: ToolValues) => string);
  auth: ToolAuth;
  lists: ToolList[];
}

export const server = (values: ToolValues) => values.server.replace(/\/+$/, '');

/** A tool with a typed-in address can also be reached through a MID server. */
export function tool(name: string, { how, docs, base, signIn, ...spec }: ToolSpec): ToolDefinition {
  return {
    key: slug(name), name, signIn: signIn || spec.fields.filter((field) => field.secret).map((field) => field.label).join(' and ') || 'No sign-in',
    steps: Array.isArray(how) ? how : [how], docsUrl: docs, baseUrl: typeof base === 'string' ? () => base : base,
    ...(spec.fields.some((field) => field.key === 'server') ? { reach: 'either' as const } : {}), ...spec,
  };
}

export const graphTool = (name: string, permissions: string, lists: ToolList[], more: Partial<ToolSpec> = {}) => tool(name, {
  signIn: 'App registration', how: graphSteps(permissions), docs: 'https://learn.microsoft.com/en-us/graph/auth-v2-service',
  fields: MICROSOFT_FIELDS, base: 'https://graph.microsoft.com', auth: microsoft('https://graph.microsoft.com'), lists, ...more,
});
export const zohoTool = (name: string, scope: string, base: (values: ToolValues) => string, lists: ToolList[], more: Partial<ToolSpec> = {}) => tool(name, {
  signIn: 'Self Client', how: zohoSteps(scope), docs: 'https://www.zoho.com/developer/oauth/self-client/authorization-code-flow.html',
  fields: ZOHO_FIELDS, base, auth: zohoAuth, lists, ...more,
});

/** Microsoft Dataverse, which holds the Dynamics 365 apps. */
export const dynamicsSteps = [
  'In the Microsoft Entra admin centre, open App registrations and create an app for Topsqill with a client secret.',
  'In the Power Platform admin centre, open your environment, then Settings, Users, Application users. Add that app and give it a security role that can read the records.',
];
export const dataverse = (label: string, set: string, fields: string, more: Partial<ToolList> = {}) => list(
  label, `/api/data/v9.2/${set}?$select=${fields}`, 'value', link('@odata.nextLink'), fields,
  { headers: () => ({ Prefer: 'odata.maxpagesize=1000,odata.include-annotations="OData.Community.Display.V1.FormattedValue"' }), access: `A security role that can read ${label.toLowerCase()}.`, ...more },
);
export const dynamicsTool = (name: string, lists: ToolList[]) => tool(name, {
  signIn: 'App registration', how: dynamicsSteps, docs: 'https://learn.microsoft.com/en-us/power-apps/developer/data-platform/use-single-tenant-server-server-authentication',
  fields: [
    text('host', 'Environment address', 'acme.crm8.dynamics.com', 'As in your browser, without https://.', { pattern: /^[a-z0-9-]+\.crm\d*\.dynamics\.com$/i, patternHint: 'an address such as acme.crm8.dynamics.com' }),
    ...MICROSOFT_FIELDS,
  ],
  base: (v) => `https://${v.host}`,
  auth: { ...microsoft(''), body: (v) => ({ grant_type: 'client_credentials', client_id: v.clientId, client_secret: v.clientSecret, scope: `https://${v.host}/.default` }) } as ToolAuth,
  omit: ['@odata.etag'], lists,
});
