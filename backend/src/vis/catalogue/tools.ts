/**
 * Tools that Integration Studio can connect to. This is the only place that knows a tool's
 * addresses, sign-in, lists and paging. Addresses are built from checked values, so a saved
 * key can only ever be sent to the tool it belongs to.
 */

export interface ToolField {
  key: string;
  label: string;
  placeholder?: string;
  help?: string;
  /** Encrypted when saved, and never sent back to the browser. */
  secret?: boolean;
  /** Used once to sign in and then discarded. */
  oneTime?: boolean;
  options?: Array<{ value: string; label: string }>;
  pattern?: RegExp;
  patternHint?: string;
}

export type Paging =
  /** The response holds the address of the next page. */
  | { kind: 'link'; at: string }
  /** The response holds a token that is sent back as `param`. */
  | { kind: 'token'; at: string; param: string }
  /** `param` counts the records already read. */
  | { kind: 'offset'; param: string }
  | { kind: 'none' };

export interface ToolList {
  key: string;
  label: string;
  /** `{size}` is replaced by the number of records to ask for. */
  path: string;
  pageSize: number;
  /** Where the records are in the response. Empty when the response is the list. */
  items: string;
  paging: Paging;
  /** Tells records apart from one run to the next. */
  idField: string;
  /** Object whose fields are lifted to the top level. */
  unwrap?: string;
  /** What the account needs before it can read this list. */
  access: string;
  note?: string;
}

export type ToolAuth =
  | { kind: 'basic'; username: string; password: string }
  | { kind: 'headers'; headers: (values: ToolValues) => Record<string, string> }
  | {
      kind: 'token';
      url: (values: ToolValues) => string;
      body: (values: ToolValues) => Record<string, string>;
      /** Swaps a one-time code for values that keep working. */
      exchange?: {
        body: (values: ToolValues) => Record<string, string>;
        keep: Record<string, string>;
      };
      scheme?: string;
    };

export type ToolValues = Record<string, string>;

export interface ToolDefinition {
  key: string;
  /** Same spelling as in the catalogue list. */
  name: string;
  signIn: string;
  steps: string[];
  docsUrl: string;
  fields: ToolField[];
  baseUrl: (values: ToolValues) => string;
  auth: ToolAuth;
  /** Fields that say nothing about the record itself, such as icon addresses. */
  omit?: string[];
  /** Read during the connection test when the lists do not reject a wrong sign-in. */
  checkPath?: string;
  lists: ToolList[];
}

const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i;

const microsoft = (resource: string): ToolAuth => ({
  kind: 'token',
  url: (v) => `https://login.microsoftonline.com/${v.tenant}/oauth2/v2.0/token`,
  body: (v) => ({
    grant_type: 'client_credentials',
    client_id: v.clientId,
    client_secret: v.clientSecret,
    scope: `${resource}/.default`,
  }),
});

const MICROSOFT_FIELDS: ToolField[] = [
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

const graphSteps = (permissions: string) => [
  'In the Microsoft Entra admin centre, open App registrations and create an app for Topsqill.',
  `Under API permissions, add these Microsoft Graph application permissions: ${permissions}. Then choose "Grant admin consent".`,
  'Under Certificates & secrets, create a client secret and copy its Value.',
];

const graphList = (list: Pick<ToolList, 'key' | 'label' | 'path' | 'pageSize' | 'access'>): ToolList => ({
  ...list, items: 'value', paging: { kind: 'link', at: '@odata.nextLink' }, idField: 'id',
});

const serviceNowList = (key: string, label: string, table: string, idField = 'number'): ToolList => ({
  key,
  label,
  path: `/api/now/table/${table}?sysparm_query=ORDERBYsys_id&sysparm_display_value=true&sysparm_exclude_reference_link=true&sysparm_limit={size}`,
  pageSize: 200,
  items: 'result',
  paging: { kind: 'offset', param: 'sysparm_offset' },
  idField,
  access: `Read access to the ${table} table.`,
});

const salesforceList = (label: string, object: string, fields: string): ToolList => ({
  key: object.toLowerCase(),
  label,
  path: `/services/data/v62.0/query?q=${encodeURIComponent(`SELECT ${fields} FROM ${object} ORDER BY Id`)}`,
  pageSize: 2000,
  items: 'records',
  paging: { kind: 'link', at: 'nextRecordsUrl' },
  idField: 'Id',
  access: `Read access to ${label} for the user the app runs as.`,
});

const zohoList = (module: string, fields: string): ToolList => ({
  key: module.toLowerCase(),
  label: module,
  path: `/crm/v8/${module}?fields=${fields}&per_page={size}`,
  pageSize: 200,
  items: 'data',
  paging: { kind: 'token', at: 'info.next_page_token', param: 'page_token' },
  idField: 'id',
  access: 'The scope ZohoCRM.modules.READ.',
  note: 'Zoho gives up to 100,000 records.',
});

const azureList = (key: string, label: string, path: string): ToolList => ({
  key, label, path, pageSize: 1000, items: 'value', paging: { kind: 'link', at: 'nextLink' }, idField: 'id',
  access: 'The Reader role on the subscription.',
});

export const TOOLS: ToolDefinition[] = [
  {
    key: 'servicenow',
    name: 'ServiceNow',
    signIn: 'User name and password',
    steps: [
      'In ServiceNow, create a user for Topsqill that is only used by integrations.',
      'Give it a role that can read the tables you need, for example itil.',
      'Enter its user name and password here.',
    ],
    docsUrl: 'https://www.servicenow.com/docs/',
    fields: [
      {
        key: 'instance', label: 'Instance name', placeholder: 'acme', pattern: NAME,
        help: 'The part before .service-now.com in your ServiceNow address.',
        patternHint: 'only the part before .service-now.com, such as acme',
      },
      { key: 'username', label: 'User name', pattern: /^[^:]+$/, patternHint: 'a user name without a colon' },
      { key: 'password', label: 'Password', secret: true },
    ],
    baseUrl: (v) => `https://${v.instance}.service-now.com`,
    auth: { kind: 'basic', username: 'username', password: 'password' },
    lists: [
      serviceNowList('incidents', 'Incidents', 'incident'),
      serviceNowList('requests', 'Requested items', 'sc_req_item'),
      serviceNowList('changes', 'Changes', 'change_request'),
      serviceNowList('problems', 'Problems', 'problem'),
      serviceNowList('configuration-items', 'Configuration items', 'cmdb_ci', 'sys_id'),
      serviceNowList('users', 'Users', 'sys_user', 'sys_id'),
    ],
  },
  {
    key: 'jira',
    name: 'Jira',
    signIn: 'Email and API token',
    steps: [
      'Sign in to Atlassian as the account Topsqill should read as.',
      'Open id.atlassian.com, then Security, then API tokens, and create an API token.',
      'Enter that account\'s email and the token here.',
    ],
    docsUrl: 'https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/',
    fields: [
      {
        key: 'site', label: 'Site name', placeholder: 'acme', pattern: NAME,
        help: 'The part before .atlassian.net in your Jira address.',
        patternHint: 'only the part before .atlassian.net, such as acme',
      },
      { key: 'email', label: 'Account email', placeholder: 'name@company.com', pattern: /^[^\s:@]+@[^\s:@]+$/, patternHint: 'an email address' },
      { key: 'apiToken', label: 'API token', secret: true },
    ],
    baseUrl: (v) => `https://${v.site}.atlassian.net`,
    auth: { kind: 'basic', username: 'email', password: 'apiToken' },
    // Jira answers a wrong token as an anonymous visitor instead of refusing it.
    checkPath: '/rest/api/3/myself',
    omit: ['self', 'expand', 'avatarUrls', 'avatarId', 'iconUrl'],
    lists: [
      {
        key: 'issues',
        label: 'Issues',
        path: `/rest/api/2/search/jql?jql=${encodeURIComponent('created >= "2000-01-01" ORDER BY created ASC')}&fields=summary,description,status,priority,issuetype,project,assignee,reporter,labels,created,updated,duedate&maxResults={size}`,
        pageSize: 100,
        items: 'issues',
        paging: { kind: 'token', at: 'nextPageToken', param: 'nextPageToken' },
        idField: 'key',
        unwrap: 'fields',
        access: '"Browse projects" permission in each project you need.',
      },
      {
        key: 'projects',
        label: 'Projects',
        path: '/rest/api/3/project/search?maxResults={size}',
        pageSize: 50,
        items: 'values',
        paging: { kind: 'offset', param: 'startAt' },
        idField: 'key',
        access: '"Browse projects" permission in each project you need.',
      },
      {
        key: 'users',
        label: 'Users',
        path: '/rest/api/3/users/search?maxResults={size}',
        pageSize: 100,
        items: '',
        paging: { kind: 'offset', param: 'startAt' },
        idField: 'accountId',
        access: 'The global "Browse users and groups" permission.',
      },
    ],
  },
  {
    key: 'entra-id',
    name: 'Microsoft Entra ID',
    signIn: 'App registration',
    steps: graphSteps('User.Read.All, Group.Read.All and Device.Read.All'),
    docsUrl: 'https://learn.microsoft.com/en-us/graph/auth-v2-service',
    fields: MICROSOFT_FIELDS,
    baseUrl: () => 'https://graph.microsoft.com',
    auth: microsoft('https://graph.microsoft.com'),
    lists: [
      graphList({
        key: 'users', label: 'Users', pageSize: 999, access: 'The application permission User.Read.All, with admin consent.',
        path: '/v1.0/users?$select=id,displayName,givenName,surname,mail,userPrincipalName,jobTitle,department,officeLocation,mobilePhone,employeeId,accountEnabled,createdDateTime&$top={size}',
      }),
      graphList({
        key: 'groups', label: 'Groups', pageSize: 999, access: 'The application permission Group.Read.All, with admin consent.',
        path: '/v1.0/groups?$select=id,displayName,description,mail,securityEnabled,visibility,createdDateTime&$top={size}',
      }),
      graphList({
        key: 'devices', label: 'Devices', pageSize: 999, access: 'The application permission Device.Read.All, with admin consent.',
        path: '/v1.0/devices?$select=id,deviceId,displayName,operatingSystem,operatingSystemVersion,manufacturer,model,accountEnabled,isCompliant,isManaged,approximateLastSignInDateTime&$top={size}',
      }),
    ],
  },
  {
    key: 'intune',
    name: 'Microsoft Intune',
    signIn: 'App registration',
    steps: graphSteps('DeviceManagementManagedDevices.Read.All'),
    docsUrl: 'https://learn.microsoft.com/en-us/graph/auth-v2-service',
    fields: MICROSOFT_FIELDS,
    baseUrl: () => 'https://graph.microsoft.com',
    auth: microsoft('https://graph.microsoft.com'),
    lists: [
      graphList({
        key: 'devices', label: 'Managed devices', pageSize: 500,
        access: 'The application permission DeviceManagementManagedDevices.Read.All, with admin consent.',
        path: '/v1.0/deviceManagement/managedDevices?$top={size}',
      }),
      graphList({
        key: 'apps', label: 'Apps found on devices', pageSize: 50,
        access: 'The application permission DeviceManagementManagedDevices.Read.All, with admin consent.',
        path: '/v1.0/deviceManagement/detectedApps?$top={size}',
      }),
    ],
  },
  {
    key: 'azure',
    name: 'Microsoft Azure',
    signIn: 'App registration',
    steps: [
      'In the Azure portal, open App registrations and create an app for Topsqill.',
      'Open your subscription, then Access control (IAM), and give that app the Reader role.',
      'On the app, open Certificates & secrets, create a client secret and copy its Value.',
    ],
    docsUrl: 'https://learn.microsoft.com/en-us/entra/identity-platform/howto-create-service-principal-portal',
    fields: [
      ...MICROSOFT_FIELDS,
      {
        key: 'subscription', label: 'Subscription ID', placeholder: '00000000-0000-0000-0000-000000000000',
        pattern: GUID, patternHint: 'a subscription ID such as 00000000-0000-0000-0000-000000000000',
      },
    ],
    baseUrl: (v) => `https://management.azure.com/subscriptions/${v.subscription}`,
    auth: microsoft('https://management.azure.com'),
    lists: [
      azureList('resources', 'All resources', '/resources?api-version=2021-04-01'),
      azureList('virtual-machines', 'Virtual machines', '/providers/Microsoft.Compute/virtualMachines?api-version=2024-07-01'),
      azureList('resource-groups', 'Resource groups', '/resourcegroups?api-version=2021-04-01'),
    ],
  },
  {
    key: 'crowdstrike',
    name: 'CrowdStrike Falcon',
    signIn: 'API client',
    steps: [
      'In the Falcon console, open Support and resources, then API clients and keys.',
      'Create an API client with Read access to Hosts and Vulnerabilities.',
      'Copy its client ID and secret. The secret is shown only once.',
    ],
    docsUrl: 'https://developer.crowdstrike.com/',
    fields: [
      {
        key: 'cloud', label: 'Falcon cloud',
        help: 'It is part of the address you use to open the Falcon console.',
        options: [
          { value: 'api.crowdstrike.com', label: 'US-1' },
          { value: 'api.us-2.crowdstrike.com', label: 'US-2' },
          { value: 'api.eu-1.crowdstrike.com', label: 'EU-1' },
          { value: 'api.laggar.gcw.crowdstrike.com', label: 'US-GOV-1' },
        ],
      },
      { key: 'clientId', label: 'Client ID' },
      { key: 'clientSecret', label: 'Client secret', secret: true },
    ],
    baseUrl: (v) => `https://${v.cloud}`,
    auth: {
      kind: 'token',
      url: (v) => `https://${v.cloud}/oauth2/token`,
      body: (v) => ({ client_id: v.clientId, client_secret: v.clientSecret }),
    },
    lists: [
      {
        key: 'hosts', label: 'Hosts', path: '/devices/combined/devices/v1?limit={size}', pageSize: 1000,
        items: 'resources', paging: { kind: 'token', at: 'meta.pagination.next', param: 'offset' }, idField: 'device_id',
        access: 'Read access to Hosts on the API client.',
      },
      {
        key: 'vulnerabilities', label: 'Open vulnerabilities',
        path: `/spotlight/combined/vulnerabilities/v1?filter=${encodeURIComponent("status:'open'")}&facet=cve&facet=host_info&limit={size}`,
        pageSize: 400, items: 'resources', paging: { kind: 'token', at: 'meta.pagination.after', param: 'after' }, idField: 'id',
        access: 'Read access to Vulnerabilities on the API client, and a Falcon Spotlight licence.',
      },
    ],
  },
  {
    key: 'tenable',
    name: 'Tenable',
    signIn: 'Access key and secret key',
    steps: [
      'In Tenable Vulnerability Management, open My Account, then API Keys.',
      'Generate keys. This replaces any keys that user already had.',
      'Copy the access key and the secret key.',
    ],
    docsUrl: 'https://developer.tenable.com/docs/authorization',
    fields: [
      { key: 'accessKey', label: 'Access key', secret: true, pattern: /^[\w-]+$/, patternHint: 'letters and numbers only' },
      { key: 'secretKey', label: 'Secret key', secret: true, pattern: /^[\w-]+$/, patternHint: 'letters and numbers only' },
    ],
    baseUrl: () => 'https://cloud.tenable.com',
    auth: { kind: 'headers', headers: (v) => ({ 'X-ApiKeys': `accessKey=${v.accessKey};secretKey=${v.secretKey}` }) },
    lists: [
      {
        key: 'assets', label: 'Assets', path: '/assets', pageSize: 5000, items: 'assets', paging: { kind: 'none' }, idField: 'id',
        access: 'A user role that can view assets.', note: 'Tenable gives the first 5,000 assets only.',
      },
      {
        key: 'vulnerabilities', label: 'Vulnerabilities', path: '/workbenches/vulnerabilities', pageSize: 5000,
        items: 'vulnerabilities', paging: { kind: 'none' }, idField: 'plugin_id',
        access: 'A user role that can view vulnerabilities.', note: 'Tenable gives the first 5,000 vulnerabilities only.',
      },
    ],
  },
  {
    key: 'salesforce',
    name: 'Salesforce',
    signIn: 'External client app',
    steps: [
      'In Salesforce Setup, open External Client App Manager and create an app with OAuth turned on and the "api" scope.',
      'Turn on Client Credentials Flow, and in the app\'s policies choose the user it runs as. Topsqill sees what that user can see.',
      'Copy the consumer key and the consumer secret. A new app can take a few minutes to start working.',
    ],
    docsUrl: 'https://help.salesforce.com/s/articleView?id=sf.configure_external_client_app_oauth_settings.htm&language=en_US',
    fields: [
      {
        key: 'domain', label: 'My Domain name', placeholder: 'acme',
        help: 'The part before .my.salesforce.com in your Salesforce address. For a sandbox, such as acme--test.sandbox.',
        pattern: /^[a-z0-9][a-z0-9-]*(\.(sandbox|develop|scratch|demo|patch|trailblaze))?$/i,
        patternHint: 'only the part before .my.salesforce.com, such as acme',
      },
      { key: 'clientId', label: 'Consumer key' },
      { key: 'clientSecret', label: 'Consumer secret', secret: true },
    ],
    baseUrl: (v) => `https://${v.domain}.my.salesforce.com`,
    auth: {
      kind: 'token',
      url: (v) => `https://${v.domain}.my.salesforce.com/services/oauth2/token`,
      body: (v) => ({ grant_type: 'client_credentials', client_id: v.clientId, client_secret: v.clientSecret }),
    },
    omit: ['attributes'],
    lists: [
      salesforceList('Accounts', 'Account', 'Id,Name,Type,Industry,Phone,Website,BillingCity,BillingCountry,Owner.Name,CreatedDate,LastModifiedDate'),
      salesforceList('Contacts', 'Contact', 'Id,Name,FirstName,LastName,Email,Phone,Title,Account.Name,Owner.Name,CreatedDate,LastModifiedDate'),
      salesforceList('Leads', 'Lead', 'Id,Name,Company,Email,Phone,Title,Status,LeadSource,CreatedDate,LastModifiedDate'),
      salesforceList('Opportunities', 'Opportunity', 'Id,Name,StageName,Amount,CloseDate,Probability,Account.Name,Owner.Name,CreatedDate,LastModifiedDate'),
      salesforceList('Cases', 'Case', 'Id,CaseNumber,Subject,Description,Status,Priority,Origin,Account.Name,Contact.Name,CreatedDate,LastModifiedDate'),
    ],
  },
  {
    key: 'zoho-crm',
    name: 'Zoho CRM',
    signIn: 'Self Client',
    steps: [
      'Open the Zoho API Console and create a Self Client. Copy its client ID and client secret.',
      'Open Generate Code, enter the scope ZohoCRM.modules.READ, choose 10 minutes and create the code.',
      'Enter the code here before it runs out. It works once, so make a new one if you need to try again.',
    ],
    docsUrl: 'https://www.zoho.com/developer/oauth/self-client/authorization-code-flow.html',
    fields: [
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
    ],
    baseUrl: (v) => `https://www.zohoapis.${v.region}`,
    auth: {
      kind: 'token',
      url: (v) => `https://accounts.${v.region === 'ca' ? 'zohocloud' : 'zoho'}.${v.region}/oauth/v2/token`,
      body: (v) => ({ grant_type: 'refresh_token', client_id: v.clientId, client_secret: v.clientSecret, refresh_token: v.refreshToken }),
      exchange: {
        body: (v) => ({ grant_type: 'authorization_code', client_id: v.clientId, client_secret: v.clientSecret, code: v.code }),
        keep: { refresh_token: 'refreshToken' },
      },
      scheme: 'Zoho-oauthtoken',
    },
    lists: [
      zohoList('Leads', 'First_Name,Last_Name,Company,Email,Phone,Mobile,Lead_Status,Lead_Source,Owner,Created_Time,Modified_Time'),
      zohoList('Contacts', 'First_Name,Last_Name,Account_Name,Email,Phone,Mobile,Title,Owner,Created_Time,Modified_Time'),
      zohoList('Accounts', 'Account_Name,Industry,Phone,Website,Billing_City,Billing_Country,Owner,Created_Time,Modified_Time'),
      zohoList('Deals', 'Deal_Name,Stage,Amount,Closing_Date,Account_Name,Contact_Name,Owner,Created_Time,Modified_Time'),
    ],
  },
];

export function findTool(key: unknown): ToolDefinition | undefined {
  return TOOLS.find((tool) => tool.key === key);
}
