/**
 * Tools that Integration Studio can connect to. This is the only place that knows a tool's
 * addresses, sign-in, lists and paging. Addresses are built from checked values, so a saved
 * key can only ever be sent to the tool it belongs to.
 */
import { awsFetch } from './aws';
import { graphList, graphSteps, GUID, MICROSOFT_FIELDS, microsoft, NAME, ZOHO_FIELDS, zohoAuth, zohoSteps } from './define';
import { OWN_TOOLS } from './own-details';
import { READY_MADE } from './ready-made';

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
  optional?: boolean;
  /** Only asked when another field has one of these values. */
  when?: { field: string; is: string[] };
  /** Pasted from a file, so it may have several lines. */
  multiline?: boolean;
}

/** Where a list that is asked for with a POST has got to. */
export interface BodyPage {
  /** Counts from 1. */
  page: number;
  /** Records already read. */
  read: number;
  size: number;
  cursor: string;
  token: string;
}

export type Paging =
  /** The response holds the address of the next page. */
  | { kind: 'link'; at: string; /** Copy only this parameter, for tools that name another server in the address. */ carry?: string }
  /** The next address is in the `Link` response header. */
  | { kind: 'header' }
  /** The response holds a token that is sent back as `param`. */
  | { kind: 'token'; at: string; param: string }
  /** `param` counts the records already read. */
  | { kind: 'offset'; param: string }
  /** `param` counts pages. */
  | { kind: 'page'; param: string; first?: number }
  /** `param` is the `field` of the last record read. */
  | { kind: 'last'; param: string; field: string }
  /** For a list with a `body`, which places the position itself. Without `at`, reading stops at an empty page. */
  | { kind: 'body'; at?: string; path?: string }
  | { kind: 'custom'; next: (url: URL, body: unknown, read: number, count: number) => string | null }
  | { kind: 'none' };

export interface ToolList {
  key: string;
  label: string;
  /**
   * `{size}` is replaced by the number of records to ask for, `{now}` and `{ago30}` by a time, and
   * `{field}` by what was entered. A full address is used as it is.
   */
  path: string;
  pageSize: number;
  /** Where the records are in the response. Empty when the response is the list. */
  items: string;
  paging: Paging;
  /** Tells records apart from one run to the next. */
  idField: string;
  /** Object whose fields are lifted to the top level. */
  unwrap?: string;
  /** Asks with a POST. Text is sent as it is, and an object as JSON or as a form. */
  body?: (values: ToolValues, page: BodyPage) => string | Record<string, unknown>;
  form?: boolean;
  headers?: (values: ToolValues) => Record<string, string>;
  /** Finds the records when they are not simply a list at `items`. */
  rows?: (body: unknown, values: ToolValues) => Array<Record<string, unknown>>;
  /** Reshapes one record before its fields are lifted. */
  shape?: (record: Record<string, unknown>) => Record<string, unknown>;
  /** The tool refuses to go further than this many records. */
  max?: number;
  /** Where the response says whether there is more. */
  more?: string;
  /** The tool leaves the list out when it is empty. */
  omitsEmpty?: boolean;
  /** Field names of a record, separated by commas. Used to make sample records. */
  sample?: string;
  /** What the account needs before it can read this list. */
  access: string;
  note?: string;
}

export type ToolAuth =
  | { kind: 'basic'; username: string; password: string }
  | { kind: 'headers'; headers: (values: ToolValues, url: URL) => Record<string, string> }
  /** The key can only be sent in the address. */
  | { kind: 'query'; query: (values: ToolValues) => Record<string, string> }
  | {
      kind: 'token';
      url: (values: ToolValues) => string;
      body: (values: ToolValues) => Record<string, unknown>;
      json?: boolean;
      method?: 'GET';
      headers?: (values: ToolValues) => Record<string, string>;
      /** Where the token is in the answer. Empty when the answer is the token. */
      at?: string;
      /** How the token is sent, when it is not `Authorization: Bearer`. */
      send?: (token: string, values: ToolValues) => Record<string, string>;
      /** Values that change with every sign-in and have to be saved again. */
      rotates?: Record<string, string>;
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
  /** Reads the tool in another way than a plain web request. */
  fetcher?: (values: ToolValues) => typeof fetch;
  /** What can be read. Empty for a tool that only sends messages. */
  lists: ToolList[];
  /** Workflows can post messages to this tool. */
  sends?: boolean;
  /**
   * `either`: the address was typed in, so it may be public or only open inside a company network.
   * `mid`: only a MID server can reach it. Otherwise the tool is reached over the internet.
   */
  reach?: 'either' | 'mid';
  /** Adjusts a list to what was entered. */
  resolve?: (list: ToolList, values: ToolValues) => ToolList;
}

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

const awsList = (key: string, label: string, pageSize: number, idField: string, permission: string, note?: string): ToolList => ({
  key, label, path: `/${key}?size={size}`, pageSize, items: 'items', paging: { kind: 'token', at: 'next', param: 'next' }, idField,
  access: `The permission ${permission}.`, note,
});

const FIRST_TOOLS: ToolDefinition[] = [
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
    key: 'aws',
    name: 'Amazon Web Services',
    signIn: 'Access key',
    steps: [
      'In the AWS console, open IAM, then Users, and create a user for Topsqill without console access.',
      'Attach the AWS policy ViewOnlyAccess. To read tagged resources too, also attach ResourceGroupsandTagEditorReadOnlyAccess.',
      'Open that user, then Security credentials, and create an access key. The secret is shown only once.',
    ],
    docsUrl: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html',
    fields: [
      {
        key: 'region', label: 'Region', placeholder: 'ap-south-1', help: 'Such as ap-south-1 for Mumbai. Connect again for each other region you use.',
        pattern: /^[a-z]{2}(-[a-z]+)+-\d$/, patternHint: 'a region code such as ap-south-1',
      },
      { key: 'accessKeyId', label: 'Access key ID', placeholder: 'AKIA...', pattern: /^AKIA[A-Z0-9]{12,28}$/, patternHint: 'the ID of a long-term access key, which starts with AKIA' },
      { key: 'secretAccessKey', label: 'Secret access key', secret: true },
    ],
    baseUrl: (v) => `https://${v.region}.console.aws.amazon.com`,
    // Amazon's SDK signs each request instead.
    auth: { kind: 'headers', headers: () => ({}) },
    fetcher: awsFetch,
    lists: [
      awsList('servers', 'Servers', 200, 'InstanceId', 'ec2:DescribeInstances'),
      awsList('databases', 'Databases', 100, 'DBInstanceArn', 'rds:DescribeDBInstances'),
      awsList('buckets', 'Storage buckets', 200, 'Name', 's3:ListAllMyBuckets', 'Buckets from every region are listed.'),
      awsList('functions', 'Functions', 50, 'FunctionArn', 'lambda:ListFunctions'),
      awsList('users', 'Users', 100, 'Arn', 'iam:ListUsers', 'Users belong to the whole account, not to one region.'),
      awsList('resources', 'All tagged resources', 100, 'ResourceARN', 'tag:GetResources', 'AWS leaves out resources that never had a tag.'),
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
    steps: zohoSteps('ZohoCRM.modules.READ'),
    docsUrl: 'https://www.zoho.com/developer/oauth/self-client/authorization-code-flow.html',
    fields: ZOHO_FIELDS,
    baseUrl: (v) => `https://www.zohoapis.${v.region}`,
    auth: zohoAuth,
    lists: [
      zohoList('Leads', 'First_Name,Last_Name,Company,Email,Phone,Mobile,Lead_Status,Lead_Source,Owner,Created_Time,Modified_Time'),
      zohoList('Contacts', 'First_Name,Last_Name,Account_Name,Email,Phone,Mobile,Title,Owner,Created_Time,Modified_Time'),
      zohoList('Accounts', 'Account_Name,Industry,Phone,Website,Billing_City,Billing_Country,Owner,Created_Time,Modified_Time'),
      zohoList('Deals', 'Deal_Name,Stage,Amount,Closing_Date,Account_Name,Contact_Name,Owner,Created_Time,Modified_Time'),
    ],
  },
  {
    key: 'slack',
    name: 'Slack',
    signIn: 'Bot token',
    steps: [
      'Open api.slack.com/apps and create an app from scratch in your workspace. Its name is what people see as the sender.',
      'Under OAuth & Permissions, add these bot token scopes: chat:write, chat:write.public, channels:read and groups:read.',
      'Choose Install to Workspace, then copy the Bot User OAuth Token.',
      'For a private channel, invite the app there first by typing /invite and its name.',
    ],
    docsUrl: 'https://docs.slack.dev/quickstart/',
    fields: [
      { key: 'token', label: 'Bot token', placeholder: 'xoxb-...', secret: true, pattern: /^xoxb-[\w-]+$/, patternHint: 'the Bot User OAuth Token, which starts with xoxb-' },
    ],
    baseUrl: () => 'https://slack.com',
    auth: { kind: 'headers', headers: (v) => ({ Authorization: `Bearer ${v.token}` }) },
    lists: [],
    sends: true,
  },
  {
    key: 'teams',
    name: 'Microsoft Teams',
    signIn: 'Channel link',
    steps: [
      'In Teams, open the menu next to the channel and choose Workflows.',
      'Pick "Send webhook alerts to a channel", then choose the team and channel and save.',
      'Copy the link it shows and enter it here. Each channel has its own link.',
    ],
    docsUrl: 'https://support.microsoft.com/en-us/office/create-incoming-webhooks-with-workflows-for-microsoft-teams-8ae491c7-0394-4861-ba59-055e33f75498',
    fields: [
      { key: 'channel', label: 'Channel name', placeholder: 'IT Support', help: 'Only so that you can recognise it here.' },
      {
        key: 'link', label: 'Workflow link', secret: true, help: 'Anyone with this link can post in the channel, so it is saved like a password.',
        // Only Microsoft's own addresses, so the message cannot be sent anywhere else.
        pattern: /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(environment\.api\.powerplatform\.com|logic\.azure\.com)(:443)?\/\S+$/i,
        patternHint: 'the link from a Teams workflow, on powerplatform.com or logic.azure.com. Older webhook.office.com links have stopped working',
      },
    ],
    baseUrl: () => 'https://teams.microsoft.com',
    auth: { kind: 'headers', headers: () => ({}) },
    lists: [],
    sends: true,
  },
];

export const TOOLS: ToolDefinition[] = [...FIRST_TOOLS, ...READY_MADE];

const BY_KEY = new Map([...TOOLS, ...OWN_TOOLS].map((tool) => [tool.key, tool]));

export function findTool(key: unknown): ToolDefinition | undefined {
  return BY_KEY.get(String(key));
}

/** Every catalogue name, ready-made or with the person's own details. */
export function catalogueSetups(): ToolDefinition[] {
  const ready = new Map(TOOLS.map((tool) => [tool.name, tool]));
  return OWN_TOOLS.length ? [...ready.values(), ...OWN_TOOLS.filter((tool) => !ready.has(tool.name))] : TOOLS;
}
