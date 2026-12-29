/** Service desks, customer support, projects, meetings, email and calendars. */
import {
  address, apiKey, base64, basic, bearer, choice, client, clientHeaderToken, clientToken, delegation, email, google, googleKey, googleSteps, googleUser, graph, graphList, graphTool,
  header, hidden, inAddress, inBody, keyAsUser, last, link, list, login, nextHeader, none, offset, page, part, server, signedWith, site, text, token, tool, zohoTool,
} from '../define';

const atlassian = [site('.atlassian.net'), email, hidden('apiToken', 'API token')];
const atlassianHow = [
  'Sign in to Atlassian as the account Topsqill should read as.',
  'Open id.atlassian.com, then Security, then API tokens, and create an API token.',
];
const atlassianDocs = 'https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/';

export const SERVICE_DESK = [
  tool('Jira Service Management', {
    how: atlassianHow, docs: atlassianDocs, fields: atlassian, base: (v) => `https://${v.site}.atlassian.net`, auth: basic('email', 'apiToken'), checkPath: '/rest/api/3/myself',
    omit: ['self', 'expand', 'avatarUrls', 'iconUrl', '_links'],
    lists: [
      list('Requests', '/rest/servicedeskapi/request?requestOwnership=ALL_REQUESTS&limit={size}', 'values', offset('start'), 'issueKey,issueId,requestTypeId,serviceDeskId,summary,createdDate.iso8601,reporter.displayName,reporter.emailAddress,currentStatus.status', { pageSize: 50 }),
      list('Service desks', '/rest/servicedeskapi/servicedesk?limit={size}', 'values', offset('start'), 'id,projectId,projectName,projectKey', { pageSize: 50 }),
      list('Organizations', '/rest/servicedeskapi/organization?limit={size}', 'values', offset('start'), 'id,name', { pageSize: 50 }),
    ],
  }),
  tool('Zendesk', {
    how: 'In Zendesk Admin Center, open Apps and integrations, then APIs, then API tokens, and add a token.', docs: 'https://support.zendesk.com/hc/en-us/articles/4408889192858',
    fields: [site('.zendesk.com'), email, hidden('apiToken', 'API token')], base: (v) => `https://${v.site}.zendesk.com`,
    auth: signedWith((v) => ({ Authorization: `Basic ${base64(`${v.email}/token:${v.apiToken}`)}` })), checkPath: '/api/v2/users/me.json',
    lists: [
      list('Tickets', '/api/v2/tickets.json?page[size]={size}', 'tickets', link('links.next'), 'id,subject,description,status,priority,type,requester_id,assignee_id,group_id,tags,created_at,updated_at', { more: 'meta.has_more' }),
      list('Users', '/api/v2/users.json?page[size]={size}', 'users', link('links.next'), 'id,name,email,phone,role,organization_id,active,created_at', { more: 'meta.has_more' }),
      list('Organizations', '/api/v2/organizations.json?page[size]={size}', 'organizations', link('links.next'), 'id,name,details,notes,created_at', { more: 'meta.has_more' }),
    ],
  }),
  tool('Freshservice', {
    how: 'In Freshservice, open your profile settings and copy the API key shown there.', docs: 'https://api.freshservice.com/',
    fields: [site('.freshservice.com'), apiKey()], base: (v) => `https://${v.site}.freshservice.com`, auth: keyAsUser('X'),
    lists: [
      list('Tickets', '/api/v2/tickets?per_page={size}&updated_since=2000-01-01', 'tickets', page(), 'id,subject,description_text,status,priority,requester_id,responder_id,category,due_by,created_at,updated_at'),
      list('Assets', '/api/v2/assets?per_page={size}', 'assets', page(), 'display_id,id,name,description,asset_tag,asset_type_id,user_id,department_id,impact,created_at,updated_at'),
      list('Requesters', '/api/v2/requesters?per_page={size}', 'requesters', page(), 'id,first_name,last_name,primary_email,job_title,work_phone_number,active,created_at'),
      list('Changes', '/api/v2/changes?per_page={size}', 'changes', page(), 'id,subject,description_text,status,priority,risk,planned_start_date,planned_end_date,created_at'),
    ],
  }),
  tool('Freshdesk', {
    how: 'In Freshdesk, open Profile settings and choose View API key.', docs: 'https://developers.freshdesk.com/api/',
    fields: [site('.freshdesk.com'), apiKey()], base: (v) => `https://${v.site}.freshdesk.com`, auth: keyAsUser('X'),
    lists: [
      list('Tickets', '/api/v2/tickets?per_page={size}&updated_since=2000-01-01T00:00:00Z&include=description', '', page(), 'id,subject,description_text,status,priority,type,requester_id,responder_id,tags,due_by,created_at,updated_at'),
      list('Contacts', '/api/v2/contacts?per_page={size}', '', page(), 'id,name,email,phone,mobile,job_title,company_id,active,created_at'),
      list('Companies', '/api/v2/companies?per_page={size}', '', page(), 'id,name,description,industry,health_score,created_at'),
    ],
  }),
  tool('ManageEngine ServiceDesk Plus', {
    how: ['Sign in to ServiceDesk Plus as the technician Topsqill should read as.', 'Open your profile menu, choose Generate API key, and copy it.'], docs: 'https://www.manageengine.com/products/service-desk/sdpod-v3-api/',
    fields: [address('https://servicedesk.company.com:8443', 'The address you use to open ServiceDesk Plus on your own server.'), apiKey('Technician key')], base: server,
    auth: header('authtoken', 'apiKey', '', { Accept: 'application/vnd.manageengine.sdp.v3+json' }),
    lists: ([['Requests', 'requests', 'id,subject,status.name,priority.name,requester.name,technician.name,site.name,created_time.display_value,due_by_time.display_value'],
      ['Problems', 'problems', 'id,title,status.name,priority.name,technician.name,created_time.display_value'],
      ['Changes', 'changes', 'id,title,status.name,priority.name,change_owner.name,created_time.display_value'],
      ['Assets', 'assets', 'id,name,asset_tag,serial_number,product.name,state.name,user.name']] as const)
      .map(([label, name, fields]) => list(label, `/api/v3/${name}?input_data=${encodeURIComponent('{"list_info":{"row_count":')}{size}${encodeURIComponent(',"start_index":1,"get_total_count":true}}')}`, name, {
        kind: 'custom', next: (url, body, read) => {
          if (!(body as { list_info?: { has_more_rows?: boolean } }).list_info?.has_more_rows) return null;
          const input = JSON.parse(url.searchParams.get('input_data') || '{}');
          url.searchParams.set('input_data', JSON.stringify({ list_info: { ...input.list_info, start_index: read + 1 } }));
          return url.href;
        },
      }, fields)),
  }),
  tool('BMC Helix ITSM', {
    how: 'Ask your Helix administrator for a user that may read the forms through the REST API, and for the REST API address.', docs: 'https://docs.bmc.com/',
    fields: [address('https://acme-restapi.onbmc.com', 'The REST API address, not the one you open in the browser.'), ...login], base: server,
    auth: clientToken((v) => `${server(v)}/api/jwt/login`, (v) => ({ username: v.username, password: v.password }), { at: '', scheme: 'AR-JWT' }),
    lists: ([['Incidents', 'HPD:Help Desk', 'Incident Number', 'Incident Number,Description,Status,Priority,Assigned Group,Assignee,First Name,Last Name,Submit Date'],
      ['Changes', 'CHG:Infrastructure Change', 'Infrastructure Change ID', 'Infrastructure Change ID,Description,Change Request Status,Priority,Risk Level,Submit Date'],
      ['People', 'CTM:People', 'Person ID', 'Person ID,First Name,Last Name,Internet E-mail,Company,Department,Job Title']] as const)
      .map(([label, form, idField, fields]) => list(label, `/api/arsys/v1/entry/${encodeURIComponent(form)}?limit={size}&offset=0`, 'entries', offset(), fields, { idField, unwrap: 'values' })),
  }),
  tool('Ivanti Neurons for ITSM', {
    how: 'In Ivanti, open Configure, then Security controls, then API keys, and add a key for a role that can read the records.', docs: 'https://help.ivanti.com/',
    fields: [address('https://acme.ivanticloud.com', 'The address you use to open Ivanti.'), apiKey()], base: server, auth: header('Authorization', 'apiKey', 'rest_api_key='),
    lists: ([['Incidents', 'incidents', 'RecId,IncidentNumber,Subject,Symptom,Status,Priority,Owner,ProfileFullName,CreatedDateTime'],
      ['Changes', 'changes', 'RecId,ChangeNumber,Subject,Status,Priority,Owner,CreatedDateTime'],
      ['Employees', 'employees', 'RecId,DisplayName,PrimaryEmail,Department,Title,Status'],
      ['Configuration items', 'cis', 'RecId,Name,CIType,Status,SerialNumber,Owner']] as const)
      .map(([label, name, fields]) => list(label, `/api/odata/businessobject/${name}?$top={size}&$skip=0`, 'value', offset('$skip'), fields)),
  }),
  tool('HaloITSM', {
    how: ['In HaloITSM, open Configuration, Integrations, HaloITSM API and create an application.', 'Choose the "Client ID and Secret" method, pick an agent to sign in as, and allow the "all" permission or read permissions.'], docs: 'https://halo.haloservicedesk.com/apidoc/',
    fields: [address('https://acme.haloitsm.com', 'The address you use to open HaloITSM.'), ...client], base: server,
    auth: clientToken((v) => `${server(v)}/auth/token`, { scope: 'all' }),
    lists: [
      list('Tickets', '/api/Tickets?pageinate=true&page_size={size}&page_no=1', 'tickets', page('page_no'), 'id,summary,details,status_id,priority_id,agent_id,client_name,user_name,dateoccurred'),
      list('Assets', '/api/Asset?pageinate=true&page_size={size}&page_no=1', 'assets', page('page_no'), 'id,inventory_number,key_field,assettype_name,client_name,site_name'),
      list('Users', '/api/Users?pageinate=true&page_size={size}&page_no=1', 'users', page('page_no'), 'id,name,emailaddress,phonenumber,site_name,client_name'),
    ],
  }),
  tool('TOPdesk', {
    how: 'In TOPdesk, sign in as the operator Topsqill should read as, open your settings and create an application password.', docs: 'https://developers.topdesk.com/',
    fields: [address('https://acme.topdesk.net', 'The address you use to open TOPdesk.'), login[0], hidden('password', 'Application password')], base: server, auth: basic(),
    lists: [
      list('Incidents', '/tas/api/incidents?pageSize={size}&start=0', '', offset('start'), 'id,number,briefDescription,request,processingStatus.name,priority.name,caller.dynamicName,operator.name,creationDate,targetDate'),
      list('Persons', '/tas/api/persons?page_size={size}&start=0', '', offset('start'), 'id,dynamicName,firstName,surName,email,jobTitle,department.name,branch.name'),
      list('Assets', '/tas/api/assetmgmt/assets?pageSize={size}', 'dataSet', none, 'unid,name,type_id,text,modificationDate', { pageSize: 1000, note: 'The first 1,000 assets are read.' }),
    ],
  }),
  tool('SolarWinds Service Desk', {
    how: 'In SolarWinds Service Desk, open Setup, then Users, open your administrator and generate a JSON web token.', docs: 'https://apidoc.samanage.com/',
    fields: [choice('region', 'Data centre', { 'api.samanage.com': 'United States', 'apieu.samanage.com': 'Europe', 'apiau.samanage.com': 'Asia Pacific' }), hidden('apiKey', 'JSON web token')], base: (v) => `https://${v.region}`,
    auth: header('X-Samanage-Authorization', 'apiKey', 'Bearer ', { Accept: 'application/vnd.samanage.v2.1+json' }),
    lists: [
      list('Incidents', '/incidents.json?per_page={size}', '', page(), 'id,number,name,description_no_html,state,priority,category.name,requester.name,assignee.name,due_at,created_at'),
      list('Hardware', '/hardwares.json?per_page={size}', '', page(), 'id,name,serial_number,ip,owner.name,status.name,updated_at'),
      list('Users', '/users.json?per_page={size}', '', page(), 'id,name,email,phone,title,department.name,created_at'),
    ],
  }),
  tool('EasyVista', {
    how: 'Ask your EasyVista administrator for a user that may use the REST API, and for your account number.', docs: 'https://docs.easyvista.com/',
    fields: [address('https://acme.easyvista.com', 'The address you use to open EasyVista.'), part('account', 'Account number', '50004'), ...login], base: (v) => `${server(v)}/api/v1/${v.account}`, auth: basic(),
    lists: [
      list('Requests', '/requests?max_rows={size}', 'records', { kind: 'custom', next: (url, body) => {
        const next = (body as { next?: unknown }).next;
        return typeof next === 'string' && next ? new URL(new URL(next, url).search, url).href : null;
      } }, 'RFC_NUMBER,SUBMIT_DATE_UT,MAX_RESOLUTION_DATE_UT,STATUS.STATUS_EN,RECIPIENT.LAST_NAME'),
      list('Employees', '/employees?max_rows={size}', 'records', none, 'EMPLOYEE_ID,LAST_NAME,E_MAIL,PHONE_NUMBER,DEPARTMENT_PATH', { pageSize: 1000 }),
      list('Assets', '/assets?max_rows={size}', 'records', none, 'ASSET_ID,ASSET_TAG,SERIAL_NUMBER,STATUS.STATUS_EN,EMPLOYEE.LAST_NAME', { pageSize: 1000 }),
    ],
  }),
  zohoTool('Zoho Desk', 'Desk.tickets.READ,Desk.contacts.READ,Desk.basic.READ', (v) => `https://desk.zoho.${v.region}`, [
    list('Tickets', '/api/v1/tickets?limit={size}&from=0&include=contacts,assignee', 'data', offset('from'), 'id,ticketNumber,subject,status,priority,channel,email,phone,assigneeId,dueDate,createdTime'),
    list('Contacts', '/api/v1/contacts?limit={size}&from=0', 'data', offset('from'), 'id,firstName,lastName,email,phone,mobile,title,createdTime'),
    list('Accounts', '/api/v1/accounts?limit={size}&from=0', 'data', offset('from'), 'id,accountName,phone,website,industry,createdTime'),
  ]),
  tool('Help Scout', {
    how: 'In Help Scout, open your profile, then My apps, and create an app. Any redirect address will do.', docs: 'https://developer.helpscout.com/mailbox-api/',
    fields: client, base: 'https://api.helpscout.net', auth: clientToken('https://api.helpscout.net/v2/oauth2/token'), omit: ['_links', '_embedded'],
    lists: [
      list('Conversations', '/v2/conversations?status=all&page=1', '_embedded.conversations', page(), 'id,number,subject,status,type,preview,assignee.email,primaryCustomer.email,createdAt,closedAt'),
      list('Customers', '/v2/customers?page=1', '_embedded.customers', page(), 'id,firstName,lastName,jobTitle,organization,createdAt'),
      list('Mailboxes', '/v2/mailboxes?page=1', '_embedded.mailboxes', page(), 'id,name,email,createdAt'),
    ],
  }),
  tool('Front', {
    how: 'In Front, open Settings, Developers, API tokens and create a token with read access to shared resources.', docs: 'https://dev.frontapp.com/docs/create-and-revoke-api-tokens',
    fields: [apiKey('API token')], base: 'https://api2.frontapp.com', auth: bearer(), omit: ['_links'],
    lists: [
      list('Conversations', '/conversations?limit={size}', '_results', link('_pagination.next', 'page_token'), 'id,subject,status,assignee.email,recipient.handle,is_private,created_at'),
      list('Contacts', '/contacts?limit={size}', '_results', link('_pagination.next', 'page_token'), 'id,name,description,is_private,updated_at'),
      list('Teammates', '/teammates', '_results', none, 'id,email,username,first_name,last_name,is_admin,is_available'),
    ],
  }),
  tool('Intercom', {
    how: 'In the Intercom Developer Hub, create an app for your workspace and copy its access token.', docs: 'https://developers.intercom.com/docs/build-an-integration/learn-more/authentication',
    fields: [choice('region', 'Data centre', { 'api.intercom.io': 'United States', 'api.eu.intercom.io': 'Europe', 'api.au.intercom.io': 'Australia' }), hidden('apiKey', 'Access token')], base: (v) => `https://${v.region}`,
    auth: bearer('apiKey', { 'Intercom-Version': '2.11' }),
    lists: [
      list('Conversations', '/conversations?per_page={size}', 'conversations', token('pages.next.starting_after', 'starting_after'), 'id,title,state,priority,open,read,created_at,updated_at'),
      list('Contacts', '/contacts?per_page={size}', 'data', token('pages.next.starting_after', 'starting_after'), 'id,name,email,phone,role,created_at,last_seen_at'),
      list('Tickets', '/tickets/search', 'tickets', inBody('pages.next.starting_after'), 'id,ticket_id,category,open,created_at,updated_at', {
        body: (_v, p) => ({ query: { field: 'created_at', operator: '>', value: '0' }, pagination: { per_page: p.size, ...(p.cursor ? { starting_after: p.cursor } : {}) } }),
      }),
    ],
  }),
  tool('HappyFox', {
    how: 'In HappyFox, open Manage, then Integrations, turn on the API and create an API key and auth code.', docs: 'https://support.happyfox.com/kb/article/360-api-for-happyfox/',
    fields: [site('.happyfox.com'), text('key', 'API key'), hidden('code', 'Auth code')], base: (v) => `https://${v.site}.happyfox.com`, auth: basic('key', 'code'),
    lists: [
      list('Tickets', '/api/1.1/json/tickets/?size={size}&page=1', 'rows', page(), 'id,display_id,subject,status.name,priority.name,category.name,user.name,user.email,assigned_to.name,created_at', { pageSize: 50 }),
      list('Contacts', '/api/1.1/json/users/?size={size}&page=1', 'rows', page(), 'id,name,email,created_at', { pageSize: 50 }),
      list('Agents', '/api/1.1/json/staff/', '', none, 'id,name,email,active'),
    ],
  }),
  tool('LiveAgent', {
    how: 'In LiveAgent, open Configuration, System, API and create a version 3 key.', docs: 'https://support.liveagent.com/911737-API-v3',
    fields: [address('https://acme.ladesk.com', 'The address you use to open LiveAgent.'), apiKey()], base: server, auth: header('apikey'),
    lists: [
      list('Tickets', '/api/v3/tickets?_perPage={size}&_page=1', '', page('_page'), 'id,code,subject,status,channel_type,owner_name,owner_email,departmentid,agentid,date_created'),
      list('Contacts', '/api/v3/contacts?_perPage={size}&_page=1', '', page('_page'), 'id,firstname,lastname,company_id,date_created'),
      list('Agents', '/api/v3/agents?_perPage={size}&_page=1', '', page('_page'), 'id,name,email,role,status'),
    ],
  }),
  tool('Zammad', {
    how: 'In Zammad, open your profile, then Token access, and create a token with the ticket.agent and admin.user permissions.', docs: 'https://docs.zammad.org/en/latest/api/intro.html',
    fields: [address('https://acme.zammad.com', 'The address you use to open Zammad.'), hidden('apiKey', 'Access token')], base: server, auth: header('Authorization', 'apiKey', 'Token token='),
    lists: [
      list('Tickets', '/api/v1/tickets?expand=true&per_page={size}&page=1', '', page(), 'id,number,title,state,priority,group,owner,customer,created_at,updated_at'),
      list('Users', '/api/v1/users?expand=true&per_page={size}&page=1', '', page(), 'id,login,firstname,lastname,email,phone,organization,active,created_at'),
      list('Organizations', '/api/v1/organizations?expand=true&per_page={size}&page=1', '', page(), 'id,name,domain,active,created_at'),
    ],
  }),
  tool('GLPI', {
    how: ['In GLPI, open Setup, General, API, turn on the REST API and add an API client. Copy its application token.', 'Open the user Topsqill should read as, then Remote access keys, and copy the API token.'], docs: 'https://github.com/glpi-project/glpi/blob/main/apirest.md',
    fields: [address('https://glpi.company.com', 'The address you use to open GLPI.'), hidden('appToken', 'Application token'), hidden('userToken', 'User API token')], base: (v) => `${server(v)}/apirest.php`,
    auth: clientToken((v) => `${server(v)}/apirest.php/initSession`, () => ({}), {
      method: 'GET', headers: (v) => ({ 'App-Token': v.appToken, Authorization: `user_token ${v.userToken}` }), at: 'session_token', send: (session, v) => ({ 'App-Token': v.appToken, 'Session-Token': session }),
    }),
    lists: ([['Tickets', 'Ticket', 'id,name,content,status,priority,urgency,date,closedate,users_id_recipient'], ['Computers', 'Computer', 'id,name,serial,otherserial,computermodels_id,manufacturers_id,users_id,states_id,date_mod'],
      ['Users', 'User', 'id,name,realname,firstname,phone,is_active,date_creation']] as const)
      .map(([label, type, fields]) => list(label, `/${type}?expand_dropdowns=true&range=0-99`, '', { kind: 'custom', next: (url, _body, read, count) => {
        if (count < 100) return null;
        url.searchParams.set('range', `${read}-${read + 99}`);
        return url.href;
      } }, fields)),
  }),
];

const mondayDocs = 'https://developer.monday.com/api-reference/docs/authentication';
export const PROJECTS = [
  tool('Asana', {
    how: 'In Asana, open My settings, Apps, Manage developer apps and create a personal access token. The workspace ID is in the address app.asana.com/api/1.0/workspaces when you are signed in.', docs: 'https://developers.asana.com/docs/personal-access-token',
    fields: [hidden('apiKey', 'Personal access token'), part('workspace', 'Workspace ID', '1200000000000000'), text('project', 'Project ID', '1200000000000001', 'Only needed to bring in tasks. It is in the address of the project.', { optional: true, pattern: /^\d+$/, patternHint: 'numbers only' })],
    base: 'https://app.asana.com', auth: bearer(), checkPath: '/api/1.0/users/me',
    lists: [
      list('Projects', '/api/1.0/projects?workspace={workspace}&limit={size}&opt_fields=name,notes,archived,completed,due_on,start_on,owner.name,team.name,created_at,modified_at', 'data', token('next_page.offset', 'offset'), 'gid,name,notes,archived,completed,due_on,start_on,owner.name,team.name,created_at'),
      list('Tasks', '/api/1.0/tasks?project={project}&limit={size}&opt_fields=name,notes,completed,completed_at,due_on,assignee.name,assignee.email,created_at,modified_at,permalink_url', 'data', token('next_page.offset', 'offset'), 'gid,name,notes,completed,due_on,assignee.name,assignee.email,created_at,permalink_url', { access: 'A project ID, and permission to read that project.' }),
      list('Users', '/api/1.0/users?workspace={workspace}&limit={size}&opt_fields=name,email', 'data', token('next_page.offset', 'offset'), 'gid,name,email'),
    ],
  }),
  tool('monday.com', {
    how: 'In monday.com, open your avatar, then Developers, then API token, and copy it.', docs: mondayDocs,
    fields: [apiKey('API token'), text('board', 'Board ID', '1234567890', 'Only needed to bring in items. It is the number in the address of the board.', { optional: true, pattern: /^\d+$/, patternHint: 'numbers only' })],
    base: 'https://api.monday.com', auth: header('Authorization', 'apiKey', '', { 'API-Version': '2025-10' }),
    lists: [
      graph('Boards', '/v2', 'query ($size: Int, $page: Int) { boards(limit: $size, page: $page) { id name description state board_kind items_count updated_at workspace { name } } }', 'data.boards', '', 'id,name,description,state,board_kind,items_count,updated_at,workspace.name', { variables: (p) => ({ size: p.size, page: p.page }), paging: inBody() }),
      list('Items', '/v2', 'items', inBody('data.boards.0.items_page.cursor'), 'id,name,state,created_at,updated_at,group.title,Status,Owner,Date', {
        access: 'A board ID, and permission to read that board.',
        body: (v, p) => ({ query: 'query ($board: [ID!], $size: Int!, $after: String) { boards(ids: $board) { items_page(limit: $size, cursor: $after) { cursor items { id name state created_at updated_at group { title } column_values { text column { title } } } } } }', variables: { board: v.board ? [v.board] : [], size: p.size, after: p.cursor || null } }),
        rows: (body) => ((body as { data?: { boards?: Array<{ items_page?: { items?: Array<Record<string, unknown>> } }> } }).data?.boards?.[0]?.items_page?.items || []).map(({ column_values: columns, ...item }) => ({
          ...item, ...Object.fromEntries((columns as Array<{ text: string | null; column: { title: string } }> || []).map((entry) => [entry.column.title, entry.text])),
        })),
      }),
      graph('Users', '/v2', 'query ($size: Int, $page: Int) { users(limit: $size, page: $page) { id name email title phone enabled is_guest created_at } }', 'data.users', '', 'id,name,email,title,phone,enabled,created_at', { variables: (p) => ({ size: p.size, page: p.page }), paging: inBody() }),
    ],
  }),
  tool('ClickUp', {
    how: 'In ClickUp, open Settings, then Apps, and create an API token. The workspace ID is the first number in the address when ClickUp is open.', docs: 'https://developer.clickup.com/docs/authentication',
    fields: [apiKey('API token'), part('team', 'Workspace ID', '9000000001')], base: 'https://api.clickup.com', auth: header('Authorization'),
    lists: [
      list('Tasks', '/api/v2/team/{team}/task?page=0&include_closed=true&subtasks=true', 'tasks', page('page', 0), 'id,name,text_content,status.status,priority.priority,creator.email,list.name,folder.name,date_created,due_date,url'),
      list('Spaces', '/api/v2/team/{team}/space?archived=false', 'spaces', none, 'id,name,private'),
    ],
  }),
  tool('Trello', {
    how: 'Open trello.com/power-ups/admin, create a Power-Up, and generate its API key and a token.', docs: 'https://developer.atlassian.com/cloud/trello/guides/rest-api/api-introduction/',
    fields: [text('key', 'API key'), hidden('apiKey', 'Token'), text('board', 'Board ID', 'AbCd1234', 'Only needed to bring in cards. It is the part after /b/ in the address of the board.', { optional: true, pattern: /^\w+$/, patternHint: 'letters and numbers only' })],
    base: 'https://api.trello.com', auth: signedWith((v) => ({ Authorization: `OAuth oauth_consumer_key="${v.key}", oauth_token="${v.apiKey}"` })),
    lists: [
      list('Boards', '/1/members/me/boards?fields=name,desc,closed,url,dateLastActivity', '', none, 'id,name,desc,closed,url,dateLastActivity'),
      list('Cards', '/1/boards/{board}/cards?fields=name,desc,closed,due,dueComplete,idList,url,dateLastActivity,labels', '', none, 'id,name,desc,closed,due,dueComplete,idList,url,dateLastActivity', { access: 'A board ID, and permission to read that board.' }),
    ],
  }),
  tool('Linear', {
    how: 'In Linear, open Settings, then Security & access, and create a personal API key with read access.', docs: 'https://linear.app/developers/graphql',
    fields: [apiKey()], base: 'https://api.linear.app', auth: header('Authorization'),
    lists: [
      graph('Issues', '/graphql', 'query ($size: Int, $after: String) { issues(first: $size, after: $after) { nodes { id identifier title description priorityLabel dueDate url createdAt updatedAt completedAt state { name } assignee { name email } team { name } project { name } } pageInfo { hasNextPage endCursor } } }', 'data.issues.nodes', 'data.issues.pageInfo.endCursor', 'identifier,id,title,description,priorityLabel,dueDate,url,createdAt,state.name,assignee.name,assignee.email,team.name', { more: 'data.issues.pageInfo.hasNextPage' }),
      graph('Projects', '/graphql', 'query ($size: Int, $after: String) { projects(first: $size, after: $after) { nodes { id name description startDate targetDate progress url createdAt status { name } lead { name email } } pageInfo { hasNextPage endCursor } } }', 'data.projects.nodes', 'data.projects.pageInfo.endCursor', 'id,name,description,startDate,targetDate,progress,url,createdAt,status.name,lead.name', { more: 'data.projects.pageInfo.hasNextPage', pageSize: 50 }),
      graph('Users', '/graphql', 'query ($size: Int, $after: String) { users(first: $size, after: $after) { nodes { id name displayName email active admin createdAt } pageInfo { hasNextPage endCursor } } }', 'data.users.nodes', 'data.users.pageInfo.endCursor', 'id,name,displayName,email,active,admin,createdAt', { more: 'data.users.pageInfo.hasNextPage' }),
    ],
  }),
  tool('Smartsheet', {
    how: 'In Smartsheet, open Account, then Personal settings, then API access, and generate a token.', docs: 'https://developers.smartsheet.com/api/smartsheet/introduction',
    fields: [choice('region', 'Data centre', { 'api.smartsheet.com': 'United States', 'api.smartsheet.eu': 'Europe', 'api.smartsheet.au': 'Australia' }), apiKey('Access token'), text('sheet', 'Sheet ID', '4583173393803140', 'Only needed to bring in rows. In the sheet, open File, then Properties.', { optional: true, pattern: /^\w+$/, patternHint: 'the ID under File, Properties' })],
    base: (v) => `https://${v.region}`, auth: bearer(),
    lists: [
      list('Sheets', '/2.0/sheets?pageSize={size}&page=1', 'data', page(), 'id,name,accessLevel,permalink,createdAt,modifiedAt'),
      list('Rows of one sheet', '/2.0/sheets/{sheet}?pageSize={size}&page=1', 'rows', page(), 'id,rowNumber,createdAt,modifiedAt,Task,Status,Owner', {
        access: 'A sheet ID, and permission to read that sheet.', pageSize: 500,
        rows: (body) => {
          const { columns = [], rows = [] } = body as { columns?: Array<{ id: number; title: string }>; rows?: Array<Record<string, unknown> & { cells?: Array<{ columnId: number; displayValue?: string; value?: unknown }> }> };
          const titles = new Map(columns.map((column) => [column.id, column.title]));
          return rows.map(({ cells = [], ...row }) => ({ ...row, ...Object.fromEntries(cells.map((cell) => [titles.get(cell.columnId) || String(cell.columnId), cell.displayValue ?? cell.value ?? null])) }));
        },
      }),
      list('Users', '/2.0/users?pageSize={size}&page=1', 'data', page(), 'id,email,firstName,lastName,admin,status'),
    ],
  }),
  tool('Wrike', {
    how: 'In Wrike, open Apps & Integrations, then API, create an app and generate a permanent access token.', docs: 'https://developers.wrike.com/oauth-20-authorization/',
    fields: [choice('host', 'Data centre', { 'www.wrike.com': 'United States', 'app-eu.wrike.com': 'Europe', 'app-us2.wrike.com': 'United States 2' }, 'The start of the address when Wrike is open.'), apiKey('Permanent access token')], base: (v) => `https://${v.host}`, auth: bearer(),
    lists: [
      list('Tasks', '/api/v4/tasks?pageSize={size}&fields=["description","responsibleIds"]', 'data', token('nextPageToken', 'nextPageToken'), 'id,title,description,status,importance,createdDate,updatedDate,dates.due,permalink', { pageSize: 500 }),
      list('Folders and projects', '/api/v4/folders', 'data', none, 'id,title,scope,project.status,project.startDate,project.endDate'),
      list('Contacts', '/api/v4/contacts', 'data', none, 'id,firstName,lastName,type,profiles,title,companyName'),
    ],
  }),
  tool('Notion', {
    how: ['Open notion.so/my-integrations and create an internal integration that can read content.', 'In Notion, open each page or database to read, then its menu, Connections, and add the integration.'], docs: 'https://developers.notion.com/docs/authorization',
    fields: [apiKey('Integration secret'), text('database', 'Database ID', '1a2b3c...', 'Only needed to bring in the rows of a database. It is the 32-character part of its address.', { optional: true, pattern: /^[0-9a-f-]{32,36}$/i, patternHint: 'the 32-character ID in the address of the database' })],
    base: 'https://api.notion.com', auth: bearer('apiKey', { 'Notion-Version': '2022-06-28' }),
    lists: ((): ReturnType<typeof list>[] => {
      type Value = { type: string; [kind: string]: unknown };
      const plain = (value: Value): unknown => {
        const content = value[value.type] as unknown;
        const name = (entry: unknown) => (entry as { plain_text?: string; name?: string } | null)?.plain_text ?? (entry as { name?: string } | null)?.name ?? '';
        if (Array.isArray(content)) return content.map(name).join(['title', 'rich_text'].includes(value.type) ? '' : ', ');
        if (content && typeof content === 'object') return (content as { start?: string }).start ?? (name(content) || (content as Record<string, unknown>)[String((content as { type?: string }).type)] || null);
        return content ?? null;
      };
      const shape = ({ properties, parent: _parent, icon: _icon, cover: _cover, title, ...entry }: Record<string, unknown>) => ({
        ...entry, ...(Array.isArray(title) ? { title: title.map((part: { plain_text?: string }) => part.plain_text || '').join('') } : {}),
        ...(entry.object === 'page' ? Object.fromEntries(Object.entries((properties || {}) as Record<string, Value>).map(([name, value]) => [name, plain(value)])) : {}),
      });
      const search = (label: string, object: string, sample: string) => list(label, '/v1/search', 'results', inBody('next_cursor'), sample, {
        shape, body: (_v, p) => ({ filter: { property: 'object', value: object }, page_size: p.size, ...(p.cursor ? { start_cursor: p.cursor } : {}) }),
      });
      return [
        search('Pages', 'page', 'id,created_time,last_edited_time,archived,url,Name'),
        list('Rows of one database', '/v1/databases/{database}/query', 'results', inBody('next_cursor'), 'id,created_time,last_edited_time,url,Name,Status,Owner', { shape, access: 'A database ID, and the integration added to that database.', body: (_v, p) => ({ page_size: p.size, ...(p.cursor ? { start_cursor: p.cursor } : {}) }) }),
        search('Databases', 'database', 'id,title,created_time,last_edited_time,url'),
        list('Users', '/v1/users?page_size={size}', 'results', token('next_cursor', 'start_cursor'), 'id,name,type,person.email'),
      ];
    })(),
  }),
  tool('Airtable', {
    how: 'Open airtable.com/create/tokens and create a token with the scopes data.records:read and schema.bases:read, for the base you need.', docs: 'https://airtable.com/developers/web/guides/personal-access-tokens',
    fields: [apiKey('Personal access token'), part('base', 'Base ID', 'appXXXXXXXXXXXXXX', 'The part that starts with "app" in the address of the base.'), text('table', 'Table name', 'Tasks')], base: 'https://api.airtable.com', auth: bearer(),
    lists: [
      list('Records', '/v0/{base}/{table}?pageSize={size}', 'records', token('offset', 'offset'), 'id,createdTime,Name,Status,Owner,Notes', { unwrap: 'fields' }),
      list('Tables', '/v0/meta/bases/{base}/tables', 'tables', none, 'id,name,description,primaryFieldId'),
    ],
  }),
  tool('Coda', {
    how: 'In Coda, open Account settings, then API settings, and generate a token. In the doc, turn on Developer mode under Labs to copy the table ID.', docs: 'https://coda.io/developers/apis/v1',
    fields: [apiKey('API token'), part('doc', 'Doc ID', 'AbCDeFGH', 'The part after _d in the address of the doc.'), part('table', 'Table ID', 'grid-pqRst-U')], base: 'https://coda.io', auth: bearer(),
    lists: [
      list('Rows', '/apis/v1/docs/{doc}/tables/{table}/rows?useColumnNames=true&valueFormat=simple&limit={size}', 'items', token('nextPageToken', 'pageToken'), 'id,name,createdAt,updatedAt,browserLink,values.Task,values.Status'),
      list('Tables', '/apis/v1/docs/{doc}/tables?limit={size}', 'items', token('nextPageToken', 'pageToken'), 'id,name,tableType,browserLink'),
    ],
  }),
  graphTool('Microsoft Planner', 'Tasks.Read.All and Group.Read.All', [
    graphList({ key: 'tasks', label: 'Tasks of one plan', pageSize: 100, access: 'The application permission Tasks.Read.All, with admin consent.', path: '/v1.0/planner/plans/{plan}/tasks' }),
    graphList({ key: 'buckets', label: 'Buckets of one plan', pageSize: 100, access: 'The application permission Tasks.Read.All, with admin consent.', path: '/v1.0/planner/plans/{plan}/buckets' }),
  ].map((entry, i) => ({ ...entry, sample: i ? 'id,name,planId,orderHint' : 'id,title,planId,bucketId,percentComplete,priority,startDateTime,dueDateTime,createdDateTime,completedDateTime' })), {
    fields: [...graphTool('x', '', []).fields, part('plan', 'Plan ID', 'xqQg5FS2LkCp935s-FIFm2QAFkHM', 'The last part of the address when the plan is open.')],
  }),
  zohoTool('Zoho Projects', 'ZohoProjects.projects.READ,ZohoProjects.tasks.READ,ZohoProjects.bugs.READ,ZohoProjects.portals.READ', (v) => `https://projectsapi.zoho.${v.region}`, [
    list('Projects', '/restapi/portal/{portal}/projects/?range={size}&index=1', 'projects', { kind: 'custom', next: (url, _b, read) => { url.searchParams.set('index', String(read + 1)); return url.href; } }, 'id_string,name,status,owner_name,start_date,end_date,created_date', { omitsEmpty: true }),
    list('Tasks', '/restapi/portal/{portal}/projects/{project}/tasks/?range={size}&index=1', 'tasks', { kind: 'custom', next: (url, _b, read) => { url.searchParams.set('index', String(read + 1)); return url.href; } }, 'id_string,name,status.name,priority,percent_complete,start_date,end_date,created_person', { omitsEmpty: true, access: 'A project ID, and the scope ZohoProjects.tasks.READ.' }),
  ], { fields: [...zohoTool('x', '', () => '', []).fields, part('portal', 'Portal name', 'acme', 'The part after /portal/ in the address.'), text('project', 'Project ID', '', 'Only needed to bring in tasks.', { optional: true, pattern: /^\d+$/, patternHint: 'numbers only' })] }),
  tool('Teamwork', {
    how: 'In Teamwork, open your profile, then Edit my details, then API & Mobile, and copy the API token.', docs: 'https://apidocs.teamwork.com/',
    fields: [site('.teamwork.com'), apiKey('API token')], base: (v) => `https://${v.site}.teamwork.com`, auth: keyAsUser('x'),
    lists: [
      list('Projects', '/projects/api/v3/projects.json?pageSize={size}&page=1', 'projects', page(), 'id,name,description,status,startDate,endDate,createdAt', { more: 'meta.page.hasMore' }),
      list('Tasks', '/projects/api/v3/tasks.json?pageSize={size}&page=1&includeCompletedTasks=true', 'tasks', page(), 'id,name,description,status,priority,progress,startDate,dueDate,createdAt', { more: 'meta.page.hasMore' }),
      list('People', '/projects/api/v3/people.json?pageSize={size}&page=1', 'people', page(), 'id,firstName,lastName,email,title,isAdmin', { more: 'meta.page.hasMore' }),
    ],
  }),
  tool('Todoist', {
    how: 'In Todoist, open Settings, Integrations, Developer and copy the API token.', docs: 'https://developer.todoist.com/api/v1/',
    fields: [apiKey('API token')], base: 'https://api.todoist.com', auth: bearer(),
    lists: [
      list('Tasks', '/api/v1/tasks?limit={size}', 'results', token('next_cursor', 'cursor'), 'id,content,description,priority,checked,project_id,due.date,added_at'),
      list('Projects', '/api/v1/projects?limit={size}', 'results', token('next_cursor', 'cursor'), 'id,name,color,is_archived,created_at'),
    ],
  }),
  tool('Azure DevOps', {
    how: 'In Azure DevOps, open User settings, then Personal access tokens, and create a token with read access to Work items, Code and Build.', docs: 'https://learn.microsoft.com/en-us/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate',
    fields: [part('organization', 'Organization', 'acme', 'The part after dev.azure.com/ in the address.'), part('project', 'Project name', 'Website', 'Write a space as a dash if the name has none of its own, or use the project ID.'), apiKey('Personal access token')], base: (v) => `https://dev.azure.com/${v.organization}`,
    auth: signedWith((v) => ({ Authorization: `Basic ${base64(`:${v.apiKey}`)}` })),
    lists: [
      list('Projects', '/_apis/projects?api-version=7.1&$top={size}', 'value', offset('$skip'), 'id,name,description,state,visibility,lastUpdateTime'),
      list('Work items', '/{project}/_apis/wit/reporting/workitemrevisions?api-version=7.1&includeLatestOnly=true&$maxPageSize={size}', 'values', token('continuationToken', 'continuationToken'), 'id,rev,System.Title,System.State,System.WorkItemType,System.AssignedTo.displayName,System.CreatedDate,System.ChangedDate', { unwrap: 'fields', more: 'nextLink', pageSize: 200 }),
      list('Repositories', '/{project}/_apis/git/repositories?api-version=7.1', 'value', none, 'id,name,defaultBranch,size,webUrl'),
      list('Builds', '/{project}/_apis/build/builds?api-version=7.1&$top=1000', 'value', none, 'id,buildNumber,status,result,definition.name,queueTime,finishTime', { note: 'The newest 1,000 builds are read.' }),
    ],
  }),
  tool('Adobe Workfront', {
    how: 'In Workfront, open Setup, System, Customer info and generate an API key for the user Topsqill should read as.', docs: 'https://experienceleague.adobe.com/en/docs/workfront/using/adobe-workfront-api/api-general-information/api-basics',
    fields: [site('.my.workfront.com'), apiKey()], base: (v) => `https://${v.site}.my.workfront.com`, auth: header('apiKey'),
    lists: ([['Projects', 'project', 'name,description,status,percentComplete,plannedStartDate,plannedCompletionDate,entryDate'], ['Tasks', 'task', 'name,description,status,percentComplete,plannedCompletionDate,entryDate'],
      ['Issues', 'optask', 'name,description,status,priority,plannedCompletionDate,entryDate'], ['Users', 'user', 'name,emailAddr,title,isActive,entryDate']] as const)
      .map(([label, object, fields]) => list(label, `/attask/api/v19.0/${object}/search?fields=${fields}&$$LIMIT={size}&$$FIRST=0`, 'data', offset('$$FIRST'), `ID,${fields}`, { pageSize: 500 })),
  }),
  tool('Miro', {
    how: 'In Miro, open your profile, then Your apps, create an app with the boards:read permission, install it to your team and copy the access token.', docs: 'https://developers.miro.com/docs/rest-api-build-your-first-hello-world-app',
    fields: [apiKey('Access token')], base: 'https://api.miro.com', auth: bearer(),
    lists: [list('Boards', '/v2/boards?limit={size}&offset=0', 'data', offset(), 'id,name,description,createdBy.name,createdAt,modifiedAt,viewLink', { pageSize: 50 })],
  }),
];

const twilioStyle = (label: string, name: string, sample: string) => list(label, `/2010-04-01/Accounts/{sid}/${name}.json?PageSize={size}`, name.toLowerCase().replace('incomingphonenumbers', 'incoming_phone_numbers'), link('next_page_uri'), sample, { idField: 'sid', pageSize: 500 });
export const MEETINGS = [
  tool('Zoom', {
    how: ['In the Zoom App Marketplace, choose Develop, then Build app, and create a Server-to-Server OAuth app.', 'Add read scopes for users, meetings and reports, and activate the app.'], docs: 'https://developers.zoom.us/docs/internal-apps/s2s-oauth/',
    fields: [text('account', 'Account ID'), ...client], base: 'https://api.zoom.us',
    auth: { ...clientHeaderToken('https://zoom.us/oauth/token'), body: (v: Record<string, string>) => ({ grant_type: 'account_credentials', account_id: v.account }) } as ReturnType<typeof clientToken>,
    lists: [
      list('Users', '/v2/users?page_size={size}', 'users', token('next_page_token', 'next_page_token'), 'id,display_name,first_name,last_name,email,dept,type,status,created_at,last_login_time', { pageSize: 300 }),
      list('My meetings', '/v2/users/me/meetings?type=scheduled&page_size={size}', 'meetings', token('next_page_token', 'next_page_token'), 'id,uuid,topic,agenda,type,start_time,duration,timezone,join_url,created_at', { pageSize: 300 }),
      list('Call history', '/v2/phone/call_history?page_size={size}', 'call_logs', token('next_page_token', 'next_page_token'), 'id,direction,caller_name,caller_did_number,callee_name,callee_did_number,duration,call_result,start_time', { access: 'A Zoom Phone licence, and the scope phone:read:list_call_logs:admin.' }),
    ],
  }),
  tool('Google Meet', {
    signIn: 'Service account', how: googleSteps('Google Meet API', delegation('meetings.space.readonly')), docs: 'https://developers.google.com/workspace/meet/api/guides/overview',
    fields: [googleKey, googleUser], base: 'https://meet.googleapis.com', auth: google('meetings.space.readonly'),
    lists: [list('Past meetings', '/v2/conferenceRecords?pageSize={size}', 'conferenceRecords', token('nextPageToken', 'pageToken'), 'name,startTime,endTime,expireTime,space', { omitsEmpty: true, note: 'Google keeps these for 30 days.' })],
  }),
  tool('RingCentral', {
    how: 'In the RingCentral Developer Console, create a REST API app with JWT sign-in and the permissions Read Accounts and Read Call Log. Then create a JWT credential for your user.', docs: 'https://developers.ringcentral.com/guide/authentication/jwt/quick-start',
    fields: [...client, hidden('jwt', 'JWT credential')], base: 'https://platform.ringcentral.com',
    auth: { ...clientHeaderToken('https://platform.ringcentral.com/restapi/oauth/token'), body: (v: Record<string, string>) => ({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: v.jwt }) } as ReturnType<typeof clientToken>,
    lists: [
      list('Call log', '/restapi/v1.0/account/~/call-log?view=Simple&perPage={size}&dateFrom={ago30}&page=1', 'records', page(), 'id,direction,type,action,result,from.phoneNumber,to.phoneNumber,duration,startTime', { note: 'Calls from the last 30 days are read.' }),
      list('Extensions', '/restapi/v1.0/account/~/extension?perPage={size}&page=1', 'records', page(), 'id,extensionNumber,name,type,status,contact.email,contact.department'),
    ],
  }),
  tool('Dialpad', {
    how: 'In Dialpad, open Admin settings, My company, Authentication, API keys and add a key.', docs: 'https://developers.dialpad.com/docs/api-keys', fields: [apiKey()], base: 'https://dialpad.com', auth: bearer(),
    lists: [
      list('Users', '/api/v2/users?limit={size}', 'items', token('cursor', 'cursor'), 'id,display_name,first_name,last_name,emails.0,job_title,state,date_added'),
      list('Contacts', '/api/v2/contacts?limit={size}', 'items', token('cursor', 'cursor'), 'id,display_name,first_name,last_name,primary_email,primary_phone,company_name'),
      list('Calls', '/api/v2/call?limit=50', 'items', token('cursor', 'cursor'), 'call_id,direction,state,external_number,contact.name,duration,date_started', { access: 'The scope calls:list on the API key.' }),
    ],
  }),
  tool('Twilio', {
    how: 'In the Twilio Console, open Account, then API keys & tokens. Copy the account SID, and create a standard API key.', docs: 'https://www.twilio.com/docs/iam/api-keys',
    fields: [text('sid', 'Account SID', 'AC...', undefined, { pattern: /^AC\w+$/, patternHint: 'the account SID, which starts with AC' }), text('keySid', 'API key SID', 'SK...'), hidden('keySecret', 'API key secret')], base: 'https://api.twilio.com', auth: basic('keySid', 'keySecret'),
    lists: [
      twilioStyle('Messages', 'Messages', 'sid,from,to,body,status,direction,price,date_sent'),
      twilioStyle('Calls', 'Calls', 'sid,from,to,status,direction,duration,start_time,end_time'),
      twilioStyle('Phone numbers', 'IncomingPhoneNumbers', 'sid,phone_number,friendly_name,status,date_created'),
    ],
  }),
  tool('Plivo', {
    how: 'In the Plivo Console, copy the Auth ID and Auth Token from the overview page.', docs: 'https://www.plivo.com/docs/', fields: [part('authId', 'Auth ID'), hidden('authToken', 'Auth token')], base: 'https://api.plivo.com', auth: basic('authId', 'authToken'),
    lists: [
      list('Messages', '/v1/Account/{authId}/Message/?limit={size}&offset=0', 'objects', offset(), 'message_uuid,from_number,to_number,message_state,message_direction,total_amount,message_time', { pageSize: 20 }),
      list('Calls', '/v1/Account/{authId}/Call/?limit={size}&offset=0', 'objects', offset(), 'call_uuid,from_number,to_number,call_direction,call_duration,total_amount,end_time', { pageSize: 20 }),
    ],
  }),
  tool('Bird', {
    how: 'In Bird, open Settings, then Security, then Access keys, and create a key whose role can read contacts and channels.', docs: 'https://docs.bird.com/api', fields: [part('workspace', 'Workspace ID'), apiKey('Access key')], base: 'https://api.bird.com', auth: header('Authorization', 'apiKey', 'AccessKey '),
    lists: [
      list('Contacts', '/workspaces/{workspace}/contacts?limit={size}', 'results', token('nextPageToken', 'pageToken'), 'id,computedDisplayName,createdAt,updatedAt'),
      list('Channels', '/workspaces/{workspace}/channels?limit={size}', 'results', token('nextPageToken', 'pageToken'), 'id,name,platformId,status,createdAt'),
    ],
  }),
  tool('Exotel', {
    how: 'In the Exotel dashboard, open Settings, then API settings, and copy the account SID, API key and API token.', docs: 'https://developer.exotel.com/api/',
    fields: [choice('region', 'Region', { 'api.in.exotel.com': 'India (Mumbai)', 'api.exotel.com': 'Singapore' }), part('sid', 'Account SID', 'acme1'), text('key', 'API key'), hidden('apiToken', 'API token')], base: (v) => `https://${v.region}`, auth: basic('key', 'apiToken'),
    lists: [list('Calls', '/v1/Accounts/{sid}/Calls.json?PageSize={size}', 'Calls', link('Metadata.NextPageUri'), 'Sid,From,To,Status,Direction,Duration,Price,StartTime,EndTime,RecordingUrl')],
  }),
  tool('Genesys Cloud', {
    how: 'In Genesys Cloud, open Admin, Integrations, OAuth and add a Client Credentials client with a role that can view users and queues.', docs: 'https://help.mypurecloud.com/articles/create-an-oauth-client/',
    fields: [choice('region', 'Region', { 'mypurecloud.com': 'Americas (US East)', 'usw2.pure.cloud': 'Americas (US West)', 'mypurecloud.ie': 'Europe (Dublin)', 'mypurecloud.de': 'Europe (Frankfurt)', 'euw2.pure.cloud': 'Europe (London)', 'aps1.pure.cloud': 'India (Mumbai)', 'mypurecloud.com.au': 'Australia', 'mypurecloud.jp': 'Japan' }), ...client],
    base: (v) => `https://api.${v.region}`, auth: clientHeaderToken((v) => `https://login.${v.region}/oauth/token`), omit: ['selfUri'],
    lists: [
      list('Users', '/api/v2/users?pageSize={size}&pageNumber=1', 'entities', page('pageNumber'), 'id,name,email,department,title,state,username'),
      list('Queues', '/api/v2/routing/queues?pageSize={size}&pageNumber=1', 'entities', page('pageNumber'), 'id,name,description,memberCount,dateCreated,dateModified'),
      list('Groups', '/api/v2/groups?pageSize={size}&pageNumber=1', 'entities', page('pageNumber'), 'id,name,description,memberCount,state,dateModified'),
    ],
  }),
  tool('Talkdesk', {
    how: 'In Talkdesk Builder, open OAuth clients and create a client for the client credentials flow with the scopes users:read and contacts:read.', docs: 'https://docs.talkdesk.com/docs/authentication',
    fields: [site('.mytalkdesk.com', 'Account name'), ...client, choice('region', 'Region', { 'talkdeskapp.com|talkdeskid.com': 'United States', 'talkdeskapp.eu|talkdeskid.eu': 'Europe', 'talkdeskappca.com|talkdeskidca.com': 'Canada' })], base: (v) => `https://api.${v.region.split('|')[0]}`,
    auth: clientHeaderToken((v) => `https://${v.site}.${v.region.split('|')[1]}/oauth/token`, { scope: 'users:read contacts:read' }), omit: ['_links'],
    lists: [list('Users', '/users?per_page={size}&page=1', '_embedded.users', page(), 'id,name,email,active,gender,created_at')],
  }),
  tool('Aircall', {
    how: 'In Aircall, open Integrations & API, then API keys, and add a key.', docs: 'https://developer.aircall.io/api-references/', fields: [text('apiId', 'API ID'), apiKey('API token')], base: 'https://api.aircall.io', auth: basic('apiId', 'apiKey'),
    lists: [
      list('Calls', '/v1/calls?per_page={size}', 'calls', link('meta.next_page_link'), 'id,direction,status,raw_digits,duration,user.name,user.email,started_at,ended_at', { pageSize: 50 }),
      list('Contacts', '/v1/contacts?per_page={size}', 'contacts', link('meta.next_page_link'), 'id,first_name,last_name,company_name,information,created_at', { pageSize: 50 }),
      list('Users', '/v1/users?per_page={size}', 'users', link('meta.next_page_link'), 'id,name,email,available,availability_status,created_at', { pageSize: 50 }),
    ],
  }),
];

const googleItems = (label: string, path: string, items: string, sample: string, more = {}) => list(label, path, items, token('nextPageToken', 'pageToken'), sample, { omitsEmpty: true, ...more });
export const EMAIL = [
  graphTool('Microsoft Outlook', 'Mail.Read, Calendars.Read and Contacts.Read', [
    list('Emails', '/v1.0/users/{mailbox}/messages?$select=id,subject,bodyPreview,from,receivedDateTime,isRead,importance,hasAttachments,webLink&$top={size}', 'value', link('@odata.nextLink'), 'id,subject,bodyPreview,from.emailAddress.name,from.emailAddress.address,receivedDateTime,isRead,importance,hasAttachments,webLink', { access: 'The application permission Mail.Read, with admin consent.' }),
    list('Calendar events', '/v1.0/users/{mailbox}/events?$select=id,subject,bodyPreview,start,end,location,organizer,isCancelled,webLink&$top={size}', 'value', link('@odata.nextLink'), 'id,subject,bodyPreview,start.dateTime,end.dateTime,location.displayName,organizer.emailAddress.address,isCancelled', { access: 'The application permission Calendars.Read, with admin consent.' }),
    list('Contacts', '/v1.0/users/{mailbox}/contacts?$top={size}', 'value', link('@odata.nextLink'), 'id,displayName,givenName,surname,companyName,jobTitle,mobilePhone,createdDateTime', { access: 'The application permission Contacts.Read, with admin consent.' }),
  ], { fields: [...graphTool('x', '', []).fields, { ...email, key: 'mailbox', label: 'Mailbox', help: 'The email address whose mail and calendar are read.' }] }),
  tool('Gmail', {
    signIn: 'Service account', how: googleSteps('Gmail API', delegation('gmail.readonly')), docs: 'https://developers.google.com/workspace/gmail/api/guides',
    fields: [googleKey, googleUser], base: 'https://gmail.googleapis.com', auth: google('gmail.readonly'),
    lists: [
      googleItems('Conversations', '/gmail/v1/users/me/threads?maxResults={size}', 'threads', 'id,snippet,historyId', { note: 'Each conversation comes with the start of its text.' }),
      list('Labels', '/gmail/v1/users/me/labels', 'labels', none, 'id,name,type'),
    ],
  }),
  tool('Google Calendar', {
    signIn: 'Service account', how: googleSteps('Google Calendar API', 'In Google Calendar, share the calendar with the service account\'s email address, with permission to see all event details.'), docs: 'https://developers.google.com/workspace/calendar/api/guides/overview',
    fields: [googleKey, text('calendar', 'Calendar ID', 'team@company.com', 'In the calendar\'s settings, under Integrate calendar.')], base: 'https://www.googleapis.com', auth: google('calendar.readonly'),
    lists: [googleItems('Events', '/calendar/v3/calendars/{calendar}/events?maxResults={size}&singleEvents=true', 'items', 'id,summary,description,status,location,start.dateTime,end.dateTime,organizer.email,htmlLink,created', { pageSize: 250 })],
  }),
  tool('SendGrid', {
    how: 'In SendGrid, open Settings, then API keys, and create a key with read access to Marketing and Suppressions.', docs: 'https://www.twilio.com/docs/sendgrid/ui/account-and-settings/api-keys', fields: [apiKey()], base: 'https://api.sendgrid.com', auth: bearer(),
    lists: [
      list('Bounces', '/v3/suppression/bounces?limit={size}&offset=0', '', offset(), 'email,reason,status,created', { pageSize: 500 }),
      list('Marketing lists', '/v3/marketing/lists?page_size={size}', 'result', link('_metadata.next', 'page_token'), 'id,name,contact_count'),
      list('Templates', '/v3/templates?generations=dynamic,legacy&page_size={size}', 'result', link('_metadata.next', 'page_token'), 'id,name,generation,updated_at'),
    ],
  }),
  tool('Mailgun', {
    how: 'In Mailgun, open API security and add an API key.', docs: 'https://documentation.mailgun.com/', fields: [choice('region', 'Region', { 'api.mailgun.net': 'United States', 'api.eu.mailgun.net': 'Europe' }), apiKey()], base: (v) => `https://${v.region}`, auth: signedWith((v) => ({ Authorization: `Basic ${base64(`api:${v.apiKey}`)}` })),
    lists: [
      list('Domains', '/v4/domains?limit={size}&skip=0', 'items', offset('skip'), 'id,name,state,type,created_at'),
      list('Mailing lists', '/v3/lists/pages?limit={size}', 'items', link('paging.next'), 'address,name,description,members_count,created_at'),
    ],
  }),
  tool('Postmark', {
    how: 'In Postmark, open your server, then API tokens, and copy the server token.', docs: 'https://postmarkapp.com/developer/api/overview', fields: [apiKey('Server token')], base: 'https://api.postmarkapp.com', auth: header('X-Postmark-Server-Token'),
    lists: [
      list('Sent messages', '/messages/outbound?count={size}&offset=0', 'Messages', offset(), 'MessageID,Subject,From,Status,Tag,ReceivedAt', { pageSize: 500 }),
      list('Bounces', '/bounces?count={size}&offset=0', 'Bounces', offset(), 'ID,Type,Name,Email,From,Subject,Description,BouncedAt', { pageSize: 500 }),
    ],
  }),
  tool('Brevo', {
    how: 'In Brevo, open Settings, SMTP & API, API keys and generate a key.', docs: 'https://developers.brevo.com/docs/getting-started', fields: [apiKey()], base: 'https://api.brevo.com', auth: header('api-key'),
    lists: [
      list('Contacts', '/v3/contacts?limit={size}&offset=0', 'contacts', offset(), 'id,email,emailBlacklisted,smsBlacklisted,createdAt,attributes.FIRSTNAME,attributes.LASTNAME', { pageSize: 500 }),
      list('Email campaigns', '/v3/emailCampaigns?limit={size}&offset=0', 'campaigns', offset(), 'id,name,subject,type,status,scheduledAt,createdAt', { pageSize: 50, omitsEmpty: true }),
    ],
  }),
  tool('Calendly', {
    how: 'In Calendly, open Integrations & apps, API & webhooks and create a personal access token. Your user address is shown by the API at api.calendly.com/users/me.', docs: 'https://developer.calendly.com/how-to-authenticate-with-personal-access-tokens',
    fields: [apiKey('Personal access token'), text('organization', 'Organization ID', 'AAAAAAAAAAAAAAAA', 'The last part of current_organization at api.calendly.com/users/me.', { pattern: /^[\w-]+$/, patternHint: 'only the ID, without the address' })], base: 'https://api.calendly.com', auth: bearer(),
    lists: [
      list('Scheduled events', '/scheduled_events?organization=https://api.calendly.com/organizations/{organization}&count={size}', 'collection', token('pagination.next_page_token', 'page_token'), 'uri,name,status,start_time,end_time,event_type,location.type,created_at'),
      list('Event types', '/event_types?organization=https://api.calendly.com/organizations/{organization}&count={size}', 'collection', token('pagination.next_page_token', 'page_token'), 'uri,name,active,duration,kind,slug,scheduling_url,created_at'),
    ],
  }),
  tool('Cal.com', {
    how: 'In Cal.com, open Settings, Developer, API keys and add a key.', docs: 'https://cal.com/docs/api-reference/v2/introduction', fields: [apiKey()], base: 'https://api.cal.com', auth: bearer('apiKey', { 'cal-api-version': '2024-08-13' }),
    lists: [list('Bookings', '/v2/bookings?take={size}&skip=0', 'data', offset('skip'), 'uid,id,title,description,status,start,end,duration,location,createdAt')],
  }),
  tool('Acuity Scheduling', {
    how: 'In Acuity, open Integrations, then API, and copy the user ID and API key.', docs: 'https://developers.acuityscheduling.com/reference/quick-start', fields: [text('userId', 'User ID'), apiKey()], base: 'https://acuityscheduling.com', auth: basic('userId', 'apiKey'),
    lists: [
      list('Appointments', '/api/v1/appointments?max=2000', '', none, 'id,firstName,lastName,email,phone,date,time,endTime,type,duration,price,paid,calendar', { note: 'The 2,000 newest appointments are read.' }),
      list('Clients', '/api/v1/clients', '', none, 'email,firstName,lastName,phone,notes'),
    ],
  }),
];

