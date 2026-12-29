/** Sign-in and access, devices, cloud, security, monitoring and risk. */
import { createHmac } from 'crypto';
import {
  address, apiKey, base64, basic, bearer, choice, client, clientHeaderToken, clientToken, delegation, google, googleKey, googleSteps, googleUser, graph, graphList, graphTool, header,
  hidden, inAddress, inBody, keyAsUser, last, link, list, login, MICROSOFT_FIELDS, microsoft, nextHeader, noSignIn, none, offset, page, part, server, signedWith, site, text, token, tool, zohoTool,
} from '../define';
import type { Paging, ToolList } from '../tools';

const addressOf = (name: string) => `The address you use to open ${name}.`;
const graphNext = { kind: 'link', at: '@odata.nextLink' } as const;

const auth0Pages: Paging = {
  kind: 'custom', next: (url, _body, read, count) => {
    if (count < 100 || read >= 1000) return null;
    url.searchParams.set('page', String(read / 100));
    return url.href;
  },
};
export const IDENTITY = [
  tool('Okta', {
    how: 'In the Okta admin console, open Security, API, Tokens and create a token as an administrator with read-only access.', docs: 'https://developer.okta.com/docs/guides/create-an-api-token/main/',
    fields: [text('host', 'Okta address', 'acme.okta.com', 'As in your browser, without https:// and without "-admin".', { pattern: /^[a-z0-9-]+\.(okta|oktapreview|okta-emea|okta-gov)\.com$/i, patternHint: 'an address such as acme.okta.com' }), apiKey('API token')], base: (v) => `https://${v.host}`, auth: header('Authorization', 'apiKey', 'SSWS '), omit: ['_links'],
    lists: [
      list('Users', '/api/v1/users?limit={size}', '', nextHeader, 'id,status,profile.firstName,profile.lastName,profile.email,profile.login,profile.mobilePhone,created,lastLogin', { pageSize: 200 }),
      list('Groups', '/api/v1/groups?limit={size}', '', nextHeader, 'id,type,profile.name,profile.description,created,lastUpdated', { pageSize: 200 }),
      list('Applications', '/api/v1/apps?limit={size}', '', nextHeader, 'id,name,label,status,signOnMode,created,lastUpdated', { pageSize: 200 }),
      list('Sign-in log', '/api/v1/logs?limit={size}&since={ago30}&until={now}', '', nextHeader, 'uuid,eventType,displayMessage,severity,outcome.result,actor.displayName,actor.alternateId,client.ipAddress,published', { pageSize: 1000, note: 'The last 30 days are read.' }),
    ],
  }),
  tool('Auth0', {
    how: 'In Auth0, open Applications and create a machine-to-machine application for the Auth0 Management API with the scopes read:users, read:clients and read:logs.', docs: 'https://auth0.com/docs/secure/tokens/access-tokens/management-api-access-tokens',
    fields: [text('host', 'Tenant domain', 'acme.eu.auth0.com', undefined, { pattern: /^[a-z0-9-]+(\.[a-z0-9-]+)?\.auth0\.com$/i, patternHint: 'a domain such as acme.eu.auth0.com' }), ...client], base: (v) => `https://${v.host}`,
    auth: clientToken((v) => `https://${v.host}/oauth/token`, (v) => ({ grant_type: 'client_credentials', client_id: v.clientId, client_secret: v.clientSecret, audience: `https://${v.host}/api/v2/` }), { json: true }),
    lists: [
      list('Users', '/api/v2/users?per_page={size}&page=0', '', auth0Pages, 'user_id,name,email,email_verified,logins_count,last_login,created_at', { note: 'Auth0 gives the first 1,000 users.' }),
      list('Applications', '/api/v2/clients?per_page={size}&page=0', '', page('page', 0), 'client_id,name,description,app_type,is_first_party'),
      list('Log', '/api/v2/logs?per_page={size}&page=0&sort=date:-1', '', auth0Pages, 'log_id,date,type,description,user_name,ip,client_name', { note: 'The newest 1,000 entries are read.' }),
    ],
  }),
  tool('Ping Identity', {
    how: 'In the PingOne admin console, open Applications and create a Worker application with a read-only role. Turn it on.', docs: 'https://apidocs.pingidentity.com/pingone/platform/v1/api/',
    fields: [choice('region', 'Region', { com: 'North America', eu: 'Europe', ca: 'Canada', asia: 'Asia Pacific', 'com.au': 'Australia' }), part('environment', 'Environment ID', '00000000-0000-0000-0000-000000000000'), ...client], base: (v) => `https://api.pingone.${v.region}`,
    auth: clientHeaderToken((v) => `https://auth.pingone.${v.region}/${v.environment}/as/token`), omit: ['_links'],
    lists: ([['Users', 'users', 'id,username,email,name.given,name.family,title,enabled,createdAt'], ['Groups', 'groups', 'id,name,description,createdAt'], ['Applications', 'applications', 'id,name,type,protocol,enabled,createdAt']] as const)
      .map(([label, name, fields]) => list(label, `/v1/environments/{environment}/${name}?limit={size}`, `_embedded.${name}`, link('_links.next.href'), fields)),
  }),
  tool('OneLogin', {
    how: 'In OneLogin Administration, open Developers, API credentials and create credentials with "Read users".', docs: 'https://developers.onelogin.com/api-docs/2/getting-started/working-with-api-credentials',
    fields: [site('.onelogin.com'), ...client], base: (v) => `https://${v.site}.onelogin.com`, auth: clientToken((v) => `https://${v.site}.onelogin.com/auth/oauth2/v2/token`, { grant_type: 'client_credentials' }, { json: true }),
    lists: [
      list('Users', '/api/2/users?limit={size}&page=1', '', page(), 'id,username,email,firstname,lastname,title,department,status,last_login,created_at'),
      list('Applications', '/api/2/apps?limit={size}&page=1', '', page(), 'id,name,description,connector_id,visible,created_at'),
      list('Roles', '/api/2/roles?limit={size}&page=1', '', page(), 'id,name'),
    ],
  }),
  tool('JumpCloud', {
    how: 'In the JumpCloud admin portal, open your initials, then My API key, and generate a key.', docs: 'https://docs.jumpcloud.com/api/', fields: [apiKey()], base: 'https://console.jumpcloud.com', auth: header('x-api-key'),
    lists: [
      list('Users', '/api/systemusers?limit={size}&skip=0', 'results', offset('skip'), 'id,username,email,firstname,lastname,jobTitle,department,activated,suspended,created'),
      list('Devices', '/api/systems?limit={size}&skip=0', 'results', offset('skip'), 'id,hostname,displayName,os,version,serialNumber,active,agentVersion,lastContact,created'),
      list('Groups', '/api/v2/groups?limit={size}&skip=0', '', offset('skip'), 'id,name,type,description'),
    ],
  }),
  tool('CyberArk', {
    how: ['Ask your CyberArk administrator for a user that may sign in through the API and audit users.', 'If your vault is on your own network, choose a MID server to reach it.'], docs: 'https://docs.cyberark.com/pam-self-hosted/latest/en/content/webservices/implementing%20privileged%20account%20security%20web%20services%20.htm',
    fields: [address('https://pvwa.company.com', 'The address of Password Vault Web Access.'), ...login, choice('method', 'Sign-in method', { CyberArk: 'CyberArk', LDAP: 'LDAP', RADIUS: 'RADIUS' })], base: server,
    auth: clientToken((v) => `${server(v)}/PasswordVault/API/auth/${v.method}/Logon`, (v) => ({ username: v.username, password: v.password, concurrentSession: true }), { json: true, at: '', send: (value) => ({ Authorization: value }) }),
    lists: [
      list('Accounts', '/PasswordVault/API/Accounts?limit={size}&offset=0', 'value', offset(), 'id,name,address,userName,platformId,safeName,secretManagement.automaticManagementEnabled,createdTime', { note: 'Passwords in the vault are never read.' }),
      list('Safes', '/PasswordVault/API/Safes?limit={size}&offset=0', 'value', offset(), 'safeUrlId,safeName,description,location,creationTime'),
      list('Users', '/PasswordVault/API/Users', 'Users', none, 'id,username,userType,suspended,personalDetails.firstName,personalDetails.lastName'),
    ],
  }),
  tool('SailPoint', {
    how: 'In SailPoint Identity Security Cloud, open Admin, Global, Security settings, API management and create an API client for Client Credentials, or use a personal access token.', docs: 'https://developer.sailpoint.com/docs/api/authentication/',
    fields: [site('.identitynow.com', 'Tenant name'), ...client], base: (v) => `https://${v.site}.api.identitynow.com`, auth: clientToken((v) => `https://${v.site}.api.identitynow.com/oauth/token`),
    lists: ([['Accounts', 'accounts', 'id,name,nativeIdentity,sourceName,disabled,locked,identityId,created'], ['Access profiles', 'access-profiles', 'id,name,description,enabled,requestable,source.name,created'],
      ['Roles', 'roles', 'id,name,description,enabled,requestable,owner.name,created'], ['Sources', 'sources', 'id,name,description,type,status,owner.name,created']] as const)
      .map(([label, name, fields]) => list(label, `/v3/${name}?limit={size}&offset=0`, '', offset(), fields, { pageSize: name === 'roles' ? 50 : 250 })),
  }),
  tool('Delinea', {
    how: 'In Secret Server, turn on web services under Admin, Configuration, and create an application account for Topsqill.', docs: 'https://docs.delinea.com/online-help/secret-server/api-scripting/index.htm',
    fields: [address('https://acme.secretservercloud.com', addressOf('Secret Server')), ...login], base: server, auth: clientToken((v) => `${server(v)}/oauth2/token`, (v) => ({ grant_type: 'password', username: v.username, password: v.password })),
    lists: [
      list('Secrets', '/api/v1/secrets?take={size}&skip=0', 'records', offset('skip'), 'id,name,secretTemplateName,folderPath,active,checkedOut,lastAccessed,createDate', { note: 'Names and dates are read, never the passwords.' }),
      list('Users', '/api/v1/users?take={size}&skip=0', 'records', offset('skip'), 'id,userName,displayName,emailAddress,enabled,lastLogin,created'),
      list('Folders', '/api/v1/folders?take={size}&skip=0', 'records', offset('skip'), 'id,folderName,folderPath,parentFolderId'),
    ],
  }),
  tool('Cisco Duo', {
    how: 'In the Duo Admin Panel, open Applications, protect "Admin API" and allow "Grant read resource" and "Grant read log".', docs: 'https://duo.com/docs/adminapi',
    fields: [text('host', 'API hostname', 'api-xxxxxxxx.duosecurity.com', undefined, { pattern: /^api-[a-z0-9]+\.duosecurity\.com$/i, patternHint: 'a host name such as api-xxxxxxxx.duosecurity.com' }), text('ikey', 'Integration key'), hidden('skey', 'Secret key')], base: (v) => `https://${v.host}`,
    auth: signedWith((v, url) => {
      const date = new Date().toUTCString().replace('GMT', '-0000');
      const escape = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
      const query = [...url.searchParams].map(([name, value]) => `${escape(name)}=${escape(value)}`).sort().join('&');
      const signature = createHmac('sha1', v.skey).update([date, 'GET', url.host.toLowerCase(), url.pathname, query].join('\n')).digest('hex');
      return { Date: date, Authorization: `Basic ${base64(`${v.ikey}:${signature}`)}` };
    }),
    lists: ([['Users', 'users', 'user_id,username,realname,email,status,is_enrolled,last_login,created'], ['Phones', 'phones', 'phone_id,name,number,platform,model,activated,last_seen'], ['Groups', 'groups', 'group_id,name,desc,status']] as const)
      .map(([label, name, fields]) => list(label, `/admin/v1/${name}?limit={size}&offset=0`, 'response', token('metadata.next_offset', 'offset'), fields)),
  }),
  tool('Keycloak', {
    how: 'In the Keycloak admin console, create a client with client authentication and service accounts turned on. Under Service account roles, add view-users and view-clients of realm-management.', docs: 'https://www.keycloak.org/docs/latest/server_admin/',
    fields: [address('https://sso.company.com', addressOf('Keycloak')), part('realm', 'Realm', 'master'), ...client], base: server, auth: clientToken((v) => `${server(v)}/realms/${v.realm}/protocol/openid-connect/token`),
    lists: [
      list('Users', '/admin/realms/{realm}/users?max={size}&first=0', '', offset('first'), 'id,username,email,firstName,lastName,enabled,emailVerified,createdTimestamp'),
      list('Groups', '/admin/realms/{realm}/groups?max={size}&first=0', '', offset('first'), 'id,name,path'),
      list('Clients', '/admin/realms/{realm}/clients?max={size}&first=0', '', offset('first'), 'id,clientId,name,description,enabled,protocol'),
    ],
  }),
  tool('Google Workspace Directory', {
    signIn: 'Service account', how: googleSteps('Admin SDK API', delegation('admin.directory.user.readonly', 'admin.directory.group.readonly', 'admin.directory.device.chromeos.readonly')), docs: 'https://developers.google.com/workspace/admin/directory/v1/guides',
    fields: [googleKey, { ...googleUser, help: 'An administrator of your Google Workspace.' }], base: 'https://admin.googleapis.com', auth: google('admin.directory.user.readonly', 'admin.directory.group.readonly', 'admin.directory.device.chromeos.readonly'),
    lists: [
      list('Users', '/admin/directory/v1/users?customer=my_customer&maxResults={size}', 'users', token('nextPageToken', 'pageToken'), 'id,primaryEmail,name.fullName,name.givenName,name.familyName,orgUnitPath,suspended,isAdmin,lastLoginTime,creationTime', { pageSize: 500, omitsEmpty: true }),
      list('Groups', '/admin/directory/v1/groups?customer=my_customer&maxResults={size}', 'groups', token('nextPageToken', 'pageToken'), 'id,email,name,description,directMembersCount', { pageSize: 200, omitsEmpty: true }),
      list('Chromebooks', '/admin/directory/v1/customer/my_customer/devices/chromeos?maxResults={size}', 'chromeosdevices', token('nextPageToken', 'pageToken'), 'deviceId,serialNumber,status,model,osVersion,annotatedUser,orgUnitPath,lastSync', { omitsEmpty: true }),
    ],
  }),
  tool('1Password', {
    how: 'In 1Password, open Integrations, then Events reporting, choose Other, and create a bearer token.', docs: 'https://developer.1password.com/docs/events-api/',
    fields: [choice('region', 'Account address', { 'events.1password.com': '1password.com', 'events.1password.eu': '1password.eu', 'events.1password.ca': '1password.ca', 'events.ent.1password.com': '1Password Enterprise' }), apiKey('Bearer token')], base: (v) => `https://${v.region}`, auth: bearer(),
    lists: ([['Sign-in attempts', 'signinattempts', 'uuid,timestamp,category,type,country,target_user.name,target_user.email,client.app_name,client.ip_address'], ['Item usage', 'itemusages', 'uuid,timestamp,action,user.name,user.email,vault_uuid,item_uuid,client.app_name'],
      ['Audit events', 'auditevents', 'uuid,timestamp,action,object_type,actor_details.name,actor_details.email']] as const)
      .map(([label, name, fields]) => list(label, `/api/v2/${name}`, 'items', inBody('cursor'), fields, { more: 'has_more', pageSize: 1000, body: (_v, p) => (p.cursor ? { cursor: p.cursor } : { limit: p.size, start_time: new Date(Date.now() - 30 * 86_400_000).toISOString() }), note: 'The last 30 days are read. Passwords are never read.' })),
  }),
  tool('LastPass', {
    how: 'In the LastPass admin console, open Advanced, Enterprise API and copy the account number and provisioning hash.', docs: 'https://support.lastpass.com/', fields: [text('cid', 'Account number (CID)'), hidden('hash', 'Provisioning hash')], base: 'https://lastpass.com', auth: noSignIn,
    lists: [list('Users', '/enterpriseapi.php', 'Users', none, 'username,fullname,created,last_login,disabled,admin,mpstrength', {
      body: (v) => ({ cid: v.cid, provhash: v.hash, cmd: 'getuserdata', data: {} }), rows: (body) => Object.values((body as { Users?: Record<string, Record<string, unknown>> }).Users || {}),
    })],
  }),
  tool('Bitwarden', {
    how: 'In the Bitwarden admin console, open Settings, Organization info, and view the API key.', docs: 'https://bitwarden.com/help/public-api/',
    fields: [choice('region', 'Server', { 'bitwarden.com': 'bitwarden.com', 'bitwarden.eu': 'bitwarden.eu' }), ...client], base: (v) => `https://api.${v.region}`, auth: clientToken((v) => `https://identity.${v.region}/connect/token`, { scope: 'api.organization' }),
    lists: [
      list('Members', '/public/members', 'data', none, 'id,name,email,type,status,twoFactorEnabled'), list('Groups', '/public/groups', 'data', none, 'id,name,externalId'), list('Collections', '/public/collections', 'data', none, 'id,externalId'),
      list('Event log', '/public/events', 'data', token('continuationToken', 'continuationToken'), 'date,type,itemId,memberId,actingUserId,ipAddress,device', { note: 'The last 30 days are read.' }),
    ],
  }),
];

export const DEVICES = [
  tool('Jamf Pro', {
    how: 'In Jamf Pro, open Settings, System, API roles and clients. Create a role that can read computers, mobile devices and users, and a client with it.', docs: 'https://developer.jamf.com/jamf-pro/docs/client-credentials',
    fields: [address('https://acme.jamfcloud.com', addressOf('Jamf Pro')), ...client], base: server, auth: clientToken((v) => `${server(v)}/api/oauth/token`),
    lists: [
      list('Computers', '/api/v1/computers-inventory?section=GENERAL&section=HARDWARE&section=OPERATING_SYSTEM&section=USER_AND_LOCATION&page-size={size}&page=0', 'results', page('page', 0), 'id,general.name,general.lastIpAddress,general.lastContactTime,hardware.model,hardware.serialNumber,operatingSystem.name,operatingSystem.version,userAndLocation.realname,userAndLocation.email'),
      list('Mobile devices', '/api/v2/mobile-devices?page-size={size}&page=0', 'results', page('page', 0), 'id,name,serialNumber,wifiMacAddress,udid,model,username'),
      list('Buildings', '/api/v1/buildings?page-size={size}&page=0', 'results', page('page', 0), 'id,name,city,country'),
    ],
  }),
  tool('Kandji (Iru)', {
    how: 'In Kandji (now Iru), open Settings, then Access, and add an API token with the Device list permission.', docs: 'https://support.kandji.io/kb/kandji-api',
    fields: [site('.api.kandji.io'), choice('region', 'Region', { 'api.kandji.io': 'United States', 'api.eu.kandji.io': 'Europe' }), apiKey('API token')], base: (v) => `https://${v.site}.${v.region}`, auth: bearer(),
    lists: [list('Devices', '/api/v1/devices?limit={size}&offset=0', '', offset(), 'device_id,device_name,model,serial_number,platform,os_version,user.name,user.email,asset_tag,last_check_in', { pageSize: 300 }), list('Users', '/api/v1/users', 'results', link('next'), 'id,name,email,job_title,active,archived')],
  }),
  tool('Omnissa Workspace ONE', {
    how: 'In the Workspace ONE UEM console, open Groups & Settings, All settings, System, Advanced, API, REST API and copy the API key. Use an administrator account with an API role.', docs: 'https://docs.omnissa.com/',
    fields: [address('https://as1234.awmdm.com', 'The API address of your console.'), hidden('tenantCode', 'API key'), ...login], base: server, auth: signedWith((v) => ({ Authorization: `Basic ${base64(`${v.username}:${v.password}`)}`, 'aw-tenant-code': v.tenantCode })),
    lists: [list('Devices', '/API/mdm/devices/search?pagesize={size}&page=0', 'Devices', page('page', 0), 'Udid,SerialNumber,DeviceFriendlyName,Platform,Model,OperatingSystem,UserName,UserEmailAddress,ComplianceStatus,EnrollmentStatus,LastSeen', { pageSize: 500 }), list('Users', '/API/system/users/search?pagesize={size}&page=0', 'Users', page('page', 0), 'Uuid,UserName,FirstName,LastName,Email,Status', { pageSize: 500 })],
  }),
  tool('ManageEngine Endpoint Central', {
    how: 'In Endpoint Central, open Admin, Integrations, API settings, API explorer, sign in and copy the authentication token.', docs: 'https://www.manageengine.com/products/desktop-central/api/',
    fields: [address('https://endpoint.company.com:8383', 'The address you use to open Endpoint Central on your own server.'), apiKey('Authentication token')], base: server, auth: header('Authorization'),
    lists: ([['Computers', 'som/computers', 'computers', 'resource_id,resource_name,domain_netbios_name,ip_address,os_name,os_version,agent_version,installation_status,last_sync_time'], ['Software', 'inventory/software', 'software', 'software_id,software_name,software_version,manufacturer_name,network_installations'],
      ['Missing patches', 'patch/allpatches', 'allpatches', 'patch_id,patch_description,bulletin_id,severity,patch_released_time']] as const)
      .map(([label, path, items, fields]) => list(label, `/api/1.4/${path}?pagelimit={size}&page=1`, `message_response.${items}`, page(), fields)),
  }),
  tool('Lansweeper', {
    how: 'In Lansweeper Sites, open Developer tools, then Personal access tokens, and create a token for your site.', docs: 'https://docs.lansweeper.com/docs/api/authenticate', fields: [apiKey('Personal access token'), part('site', 'Site ID', '00000000-0000-0000-0000-000000000000')], base: 'https://api.lansweeper.com', auth: header('Authorization', 'apiKey', 'Token '),
    lists: [list('Assets', '/api/v2/graphql', 'data.site.assetResources.items', inBody('data.site.assetResources.pagination.next'), 'key,assetBasicInfo.name,assetBasicInfo.type,assetBasicInfo.domain,assetBasicInfo.ipAddress,assetBasicInfo.lastSeen,assetCustom.manufacturer,assetCustom.model,assetCustom.serialNumber', {
      body: (v, p) => ({
        query: 'query ($site: ID!, $page: AssetsPaginationInputValidated, $fields: [String!]!) { site(id: $site) { assetResources(assetPagination: $page, fields: $fields) { total pagination { next } items } } }',
        variables: { site: v.site, page: p.cursor ? { limit: p.size, page: 'NEXT', cursor: p.cursor } : { limit: p.size, page: 'FIRST' }, fields: ['key', 'assetBasicInfo.name', 'assetBasicInfo.type', 'assetBasicInfo.domain', 'assetBasicInfo.ipAddress', 'assetBasicInfo.lastSeen', 'assetCustom.manufacturer', 'assetCustom.model', 'assetCustom.serialNumber'] },
      }),
    })],
  }),
  tool('Snipe-IT', {
    how: 'In Snipe-IT, open your name, then Manage API keys, and create a token.', docs: 'https://snipe-it.readme.io/reference/api-overview', fields: [address('https://assets.company.com', addressOf('Snipe-IT')), apiKey('API token')], base: server, auth: bearer(),
    lists: ([['Assets', 'hardware', 'id,name,asset_tag,serial,model.name,status_label.name,category.name,manufacturer.name,assigned_to.name,location.name,purchase_date.date,purchase_cost'], ['Licences', 'licenses', 'id,name,seats,free_seats_count,expiration_date.date,manufacturer.name'], ['Accessories', 'accessories', 'id,name,category.name,qty,remaining_qty'], ['Users', 'users', 'id,name,first_name,last_name,username,email,jobtitle,department.name,activated']] as const)
      .map(([label, name, fields]) => list(label, `/api/v1/${name}?limit={size}&offset=0&sort=id&order=asc`, 'rows', offset(), fields)),
  }),
  tool('Device42', {
    how: 'Create a Device42 administrator with read-only rights for Topsqill.', docs: 'https://api.device42.com/', fields: [address('https://device42.company.com', addressOf('Device42')), ...login], base: server, auth: basic(),
    lists: [list('Devices', '/api/1.0/devices/all/?limit={size}&offset=0', 'Devices', offset(), 'device_id,name,serial_no,asset_no,type,os,osver,manufacturer,hw_model,service_level,in_service,last_updated', { pageSize: 500 }), list('Buildings', '/api/1.0/buildings/', 'buildings', none, 'building_id,name,address,contact_name'), list('IP addresses', '/api/1.0/ips/?limit={size}&offset=0', 'ips', offset(), 'id,ip,label,device,mac_address,available,last_updated', { pageSize: 500 })],
  }),
  tool('NinjaOne', {
    how: 'In NinjaOne, open Administration, Apps, API and add a client app of type "API services (machine-to-machine)" with the Monitoring scope.', docs: 'https://app.ninjarmm.com/apidocs/',
    fields: [choice('region', 'Region', { 'app.ninjarmm.com': 'United States', 'eu.ninjarmm.com': 'Europe', 'oc.ninjarmm.com': 'Oceania', 'ca.ninjarmm.com': 'Canada', 'us2.ninjarmm.com': 'United States 2' }), ...client], base: (v) => `https://${v.region}`, auth: clientToken((v) => `https://${v.region}/ws/oauth/token`, { scope: 'monitoring' }),
    lists: [list('Devices', '/v2/devices-detailed?pageSize={size}', '', last('after'), 'id,systemName,displayName,nodeClass,offline,os.name,system.manufacturer,system.model,system.serialNumber,lastContact,created', { pageSize: 500 }), list('Organizations', '/v2/organizations?pageSize={size}', '', last('after'), 'id,name,description', { pageSize: 500 }), list('Alerts', '/v2/alerts', '', none, 'uid,deviceId,message,severity,priority,createTime')],
  }),
  tool('Atera', {
    how: 'In Atera, open Admin, then API, and copy the API key.', docs: 'https://app.atera.com/apidocs/', fields: [apiKey()], base: 'https://app.atera.com', auth: header('X-API-KEY'),
    lists: ([['Devices', 'agents', 'AgentID,AgentName,CustomerName,MachineName,DomainName,CurrentLoggedUsers,OS,Vendor,VendorSerialNumber,Online,LastSeen'], ['Tickets', 'tickets', 'TicketID,TicketTitle,TicketPriority,TicketStatus,TicketType,EndUserEmail,TechnicianFullName,TicketCreatedDate'], ['Customers', 'customers', 'CustomerID,CustomerName,City,Country,Phone,CreatedOn'], ['Alerts', 'alerts', 'AlertID,Title,Severity,DeviceName,CustomerName,Created']] as const)
      .map(([label, name, fields]) => list(label, `/api/v3/${name}?itemsInPage={size}&page=1`, 'items', page(), fields, { pageSize: 50 })),
  }),
  tool('Datto RMM', {
    how: 'In Datto RMM, open Setup, Global settings, Access control and turn on API access. Then open your user and generate API keys.', docs: 'https://rmm.datto.com/help/en/Content/2SETUP/APIv2.htm',
    fields: [choice('platform', 'Platform', { pinotage: 'Pinotage (Europe)', merlot: 'Merlot (Europe)', concord: 'Concord (United States)', vidal: 'Vidal (United States)', zinfandel: 'Zinfandel (United States)', syrah: 'Syrah (Asia Pacific)' }), text('key', 'API key'), hidden('secret', 'API secret key')], base: (v) => `https://${v.platform}-api.centrastage.net`,
    auth: clientToken((v) => `https://${v.platform}-api.centrastage.net/auth/oauth/token`, (v) => ({ grant_type: 'password', username: v.key, password: v.secret }), { headers: () => ({ Authorization: `Basic ${base64('public-client:public')}` }) }),
    lists: [list('Devices', '/api/v2/account/devices?max={size}&page=0', 'devices', page('page', 0), 'uid,hostname,siteName,deviceType.category,operatingSystem,intIpAddress,lastLoggedInUser,online,lastSeen'), list('Sites', '/api/v2/account/sites?max={size}&page=0', 'sites', page('page', 0), 'uid,name,description,devicesStatus.numberOfDevices'), list('Open alerts', '/api/v2/account/alerts/open?max={size}&page=0', 'alerts', page('page', 0), 'alertUid,priority,diagnostics,resolved,muted,timestamp')],
  }),
  tool('Automox', {
    how: 'In Automox, open Settings, then Secrets & keys, and add an API key. The organization ID is the number after o= in the address.', docs: 'https://developer.automox.com/', fields: [apiKey(), part('org', 'Organization ID', '12345')], base: 'https://console.automox.com', auth: bearer(),
    lists: [list('Devices', '/api/servers?o={org}&limit={size}&page=0', '', page('page', 0), 'id,name,serial_number,os_name,os_version,ip_addrs.0,connected,compliant,pending_patches,last_refresh_time'), list('Policies', '/api/policies?o={org}&limit={size}&page=0', '', page('page', 0), 'id,name,policy_type_name,status,create_time'), list('Users', '/api/users?o={org}&limit={size}&page=0', '', page('page', 0), 'id,firstname,lastname,email')],
  }),
  tool('Hexnode', {
    how: 'In Hexnode, open Admin, then API, turn on API access and copy the key.', docs: 'https://www.hexnode.com/mobile-device-management/developers/', fields: [site('.hexnodemdm.com'), apiKey()], base: (v) => `https://${v.site}.hexnodemdm.com`, auth: header('Authorization'),
    lists: [list('Devices', '/api/v1/devices/?per_page={size}&page=1', 'results', page(), 'id,device_name,model_name,os_name,os_version,serial_number,compliant,user.name,user.email,last_reported'), list('Users', '/api/v1/users/?per_page={size}&page=1', 'results', page(), 'id,name,email,phoneno,domain')],
  }),
  tool('Scalefusion', {
    how: 'In Scalefusion, open Integrations, then API, and generate a key.', docs: 'https://api.scalefusion.com/', fields: [apiKey()], base: 'https://api.scalefusion.com', auth: header('Authorization', 'apiKey', 'Token '),
    lists: [list('Devices', '/api/v2/devices.json', 'devices', token('next_cursor', 'cursor'), 'device.id,device.name,device.make,device.model,device.os_version,device.serial_no,device.connection_status,device.last_connected_at')],
  }),
  tool('Armis', {
    how: 'In Armis, open Settings, API management and create a secret key.', docs: 'https://www.armis.com/', fields: [site('.armis.com'), hidden('secret', 'Secret key')], base: (v) => `https://${v.site}.armis.com`,
    auth: clientToken((v) => `https://${v.site}.armis.com/api/v1/access_token/`, (v) => ({ secret_key: v.secret }), { at: 'data.access_token', send: (value) => ({ Authorization: value }) }),
    lists: [list('Devices', '/api/v1/search/?aql=in:devices&length={size}&from=0', 'data.results', token('data.next', 'from'), 'id,name,type,category,manufacturer,model,operatingSystem,ipAddress,macAddress,riskLevel,lastSeen'), list('Alerts', '/api/v1/search/?aql=in:alerts&length={size}&from=0', 'data.results', token('data.next', 'from'), 'alertId,title,description,severity,status,type,time')],
  }),
];

const k8s = (label: string, path: string, sample: string) => list(label, `${path}?limit={size}`, 'items', token('metadata.continue', 'continue'), sample, { idField: 'metadata.uid', pageSize: 500, shape: ({ metadata, ...row }) => ({ metadata: { ...(metadata as object), managedFields: undefined }, ...row }) });
const k8sLists = [k8s('Pods', '/api/v1/pods', 'metadata.uid,metadata.name,metadata.namespace,status.phase,status.podIP,spec.nodeName,metadata.creationTimestamp'), k8s('Nodes', '/api/v1/nodes', 'metadata.uid,metadata.name,status.nodeInfo.osImage,status.nodeInfo.kubeletVersion,metadata.creationTimestamp'), k8s('Deployments', '/apis/apps/v1/deployments', 'metadata.uid,metadata.name,metadata.namespace,spec.replicas,status.readyReplicas,metadata.creationTimestamp'), k8s('Services', '/api/v1/services', 'metadata.uid,metadata.name,metadata.namespace,spec.type,spec.clusterIP')];
const nutanix = (label: string, kind: string, path: string, sample: string) => list(label, `/api/nutanix/v3/${path}/list`, 'entities', inBody(), sample, { idField: 'metadata.uuid', body: (_v, p) => ({ kind, length: p.size, offset: p.read }) });
export const CLOUD = [
  tool('Google Cloud', {
    signIn: 'Service account', how: googleSteps('Cloud Asset API and Compute Engine API', 'Give the service account the roles Cloud Asset Viewer and Compute Viewer on the project.'), docs: 'https://cloud.google.com/asset-inventory/docs/overview',
    fields: [googleKey, part('project', 'Project ID', 'acme-production')], base: 'https://cloudasset.googleapis.com', auth: google('cloud-platform.read-only'),
    lists: [
      list('All resources', '/v1/projects/{project}:searchAllResources?pageSize={size}', 'results', token('nextPageToken', 'pageToken'), 'name,assetType,displayName,location,state,createTime,updateTime', { pageSize: 500, omitsEmpty: true }),
      list('Virtual machines', 'https://compute.googleapis.com/compute/v1/projects/{project}/aggregated/instances?maxResults={size}&returnPartialSuccess=true', 'items', token('nextPageToken', 'pageToken'), 'id,name,status,machineType,cpuPlatform,zone,creationTimestamp', { pageSize: 500, rows: (body) => Object.values((body as { items?: Record<string, { instances?: Array<Record<string, unknown>> }> }).items || {}).flatMap((zone) => zone.instances || []) }),
      list('Storage buckets', 'https://storage.googleapis.com/storage/v1/b?project={project}&maxResults={size}', 'items', token('nextPageToken', 'pageToken'), 'id,name,location,storageClass,timeCreated,updated', { omitsEmpty: true, access: 'The role Storage Bucket Viewer on the project.' }),
    ],
  }),
  tool('IBM Cloud', {
    how: 'In IBM Cloud, open Manage, Access (IAM), API keys and create a key.', docs: 'https://cloud.ibm.com/docs/account?topic=account-userapikey', fields: [apiKey()], base: 'https://resource-controller.cloud.ibm.com',
    auth: clientToken('https://iam.cloud.ibm.com/identity/token', (v) => ({ grant_type: 'urn:ibm:params:oauth:grant-type:apikey', apikey: v.apiKey })),
    lists: [list('Services', '/v2/resource_instances?limit={size}', 'resources', link('next_url'), 'id,name,region_id,state,type,created_at,updated_at'), list('Resource groups', '/v2/resource_groups', 'resources', none, 'id,name,state,default,created_at')],
  }),
  tool('DigitalOcean', {
    how: 'In DigitalOcean, open API, then Tokens, and generate a token with read access.', docs: 'https://docs.digitalocean.com/reference/api/create-personal-access-token/', fields: [apiKey('Access token')], base: 'https://api.digitalocean.com', auth: bearer(),
    lists: ([['Droplets', 'droplets', 'id,name,status,memory,vcpus,disk,region.name,image.name,created_at'], ['Databases', 'databases', 'id,name,engine,version,status,region,created_at'], ['Volumes', 'volumes', 'id,name,size_gigabytes,region.name,created_at'], ['Apps', 'apps', 'id,spec.name,live_url,created_at,updated_at']] as const)
      .map(([label, name, fields]) => list(label, `/v2/${name}?per_page={size}`, name, link('links.pages.next'), fields, { omitsEmpty: true })),
  }),
  tool('Akamai', {
    how: 'In the Akamai Cloud Manager, open your profile, then API tokens, and create a token with read-only access.', docs: 'https://techdocs.akamai.com/linode-api/reference/get-started', fields: [apiKey('Personal access token')], base: 'https://api.linode.com', auth: bearer(),
    lists: ([['Servers', 'linode/instances', 'id,label,status,type,region,image,ipv4.0,created,updated'], ['Volumes', 'volumes', 'id,label,status,size,region,created'], ['Domains', 'domains', 'id,domain,type,status,soa_email']] as const).map(([label, path, fields]) => list(label, `/v4/${path}?page_size={size}&page=1`, 'data', page(), fields)),
  }),
  tool('Vultr', {
    how: 'In Vultr, open Account, then API, turn it on and copy the key. Allow the address of the Topsqill server there.', docs: 'https://docs.vultr.com/', fields: [apiKey()], base: 'https://api.vultr.com', auth: bearer(),
    lists: ([['Servers', 'instances', 'id,label,hostname,os,status,power_status,region,plan,ram,vcpu_count,main_ip,date_created'], ['Databases', 'databases', 'id,label,database_engine,status,region,date_created'], ['Volumes', 'blocks', 'id,label,status,size_gb,region,date_created']] as const).map(([label, name, fields]) => list(label, `/v2/${name}?per_page={size}`, name, token('meta.links.next', 'cursor'), fields)),
  }),
  tool('Hetzner Cloud', {
    how: 'In the Hetzner Cloud Console, open your project, then Security, API tokens, and generate a read token.', docs: 'https://docs.hetzner.cloud/', fields: [apiKey('API token')], base: 'https://api.hetzner.cloud', auth: bearer(),
    lists: ([['Servers', 'servers', 'id,name,status,server_type.name,datacenter.name,public_net.ipv4.ip,created'], ['Volumes', 'volumes', 'id,name,size,status,location.name,created'], ['Networks', 'networks', 'id,name,ip_range,created'], ['Load balancers', 'load_balancers', 'id,name,location.name,created']] as const).map(([label, name, fields]) => list(label, `/v1/${name}?per_page={size}&page=1`, name, token('meta.pagination.next_page', 'page'), fields, { pageSize: 50 })),
  }),
  tool('VMware vSphere', {
    how: 'Create a user in vCenter with the Read-only role on the whole inventory.', docs: 'https://developer.broadcom.com/xapis/vsphere-automation-api/latest/', fields: [address('https://vcenter.company.com', addressOf('vCenter')), ...login], base: server,
    auth: clientToken((v) => `${server(v)}/api/session`, () => ({}), { json: true, headers: (v) => ({ Authorization: `Basic ${base64(`${v.username}:${v.password}`)}` }), at: '', send: (session) => ({ 'vmware-api-session-id': session }) }),
    lists: [list('Virtual machines', '/api/vcenter/vm', '', none, 'vm,name,power_state,cpu_count,memory_size_MiB', { note: 'vCenter gives up to 4,000 virtual machines.' }), list('Hosts', '/api/vcenter/host', '', none, 'host,name,connection_state,power_state'), list('Datastores', '/api/vcenter/datastore', '', none, 'datastore,name,type,capacity,free_space'), list('Clusters', '/api/vcenter/cluster', '', none, 'cluster,name,ha_enabled,drs_enabled')],
  }),
  tool('Nutanix', {
    how: 'Create a user in Prism Central with the Viewer role.', docs: 'https://www.nutanix.dev/', fields: [address('https://prism.company.com:9440', addressOf('Prism Central')), ...login], base: server, auth: basic(),
    lists: [nutanix('Virtual machines', 'vm', 'vms', 'metadata.uuid,status.name,status.state,status.resources.power_state,status.resources.memory_size_mib,status.cluster_reference.name,metadata.creation_time'), nutanix('Clusters', 'cluster', 'clusters', 'metadata.uuid,status.name,status.state'), nutanix('Hosts', 'host', 'hosts', 'metadata.uuid,status.name,status.state,status.resources.serial_number')],
  }),
  tool('Proxmox VE', {
    how: 'In Proxmox, open Datacenter, Permissions, API tokens and add a token for a user with the PVEAuditor role on /.', docs: 'https://pve.proxmox.com/wiki/Proxmox_VE_API', fields: [address('https://proxmox.company.com:8006', addressOf('Proxmox')), text('tokenId', 'Token ID', 'topsqill@pve!read'), hidden('secret', 'Token secret')], base: server, auth: signedWith((v) => ({ Authorization: `PVEAPIToken=${v.tokenId}=${v.secret}` })),
    lists: [list('Virtual machines', '/api2/json/cluster/resources?type=vm', 'data', none, 'id,name,node,status,type,maxcpu,maxmem,maxdisk,uptime'), list('Nodes', '/api2/json/cluster/resources?type=node', 'data', none, 'id,node,status,maxcpu,maxmem,uptime'), list('Storage', '/api2/json/cluster/resources?type=storage', 'data', none, 'id,storage,node,status,maxdisk,disk')],
  }),
  ...(['Kubernetes', 'Red Hat OpenShift'] as const).map((name) => tool(name, {
    how: ['Create a service account for Topsqill and bind it to the "view" cluster role, and to a role that can list nodes.', 'Create a token for it, for example with: kubectl create token topsqill --duration=8760h'], docs: name === 'Kubernetes' ? 'https://kubernetes.io/docs/reference/access-authn-authz/service-accounts-admin/' : 'https://docs.redhat.com/en/documentation/openshift_container_platform/',
    fields: [address('https://cluster.company.com:6443', 'The address of the cluster\'s API server.'), apiKey('Service account token')], base: server, auth: bearer(),
    lists: name === 'Kubernetes' ? k8sLists : [...k8sLists, k8s('Projects', '/apis/project.openshift.io/v1/projects', 'metadata.uid,metadata.name,status.phase,metadata.creationTimestamp')],
  })),
  tool('Docker', {
    how: 'In Docker Hub, open Account settings, Personal access tokens and create a read-only token.', docs: 'https://docs.docker.com/security/access-tokens/', fields: [text('username', 'Docker ID'), hidden('password', 'Access token'), part('namespace', 'Organization or Docker ID', 'acme')], base: 'https://hub.docker.com',
    auth: clientToken('https://hub.docker.com/v2/auth/token', (v) => ({ identifier: v.username, secret: v.password }), { json: true }),
    lists: [list('Repositories', '/v2/namespaces/{namespace}/repositories?page_size={size}', 'results', link('next'), 'name,namespace,description,is_private,star_count,pull_count,last_updated,date_registered')],
  }),
  tool('Cloudflare', {
    how: 'In Cloudflare, open My profile, then API tokens, and create a token with read access to Zone and Account settings.', docs: 'https://developers.cloudflare.com/fundamentals/api/get-started/create-token/',
    fields: [apiKey('API token'), text('zone', 'Zone ID', '', 'Only needed to bring in DNS records. It is on the overview page of the domain.', { optional: true, pattern: /^\w{32}$/, patternHint: 'the 32-character zone ID' })], base: 'https://api.cloudflare.com/client/v4', auth: bearer(),
    lists: [list('Domains', '/zones?per_page={size}&page=1', 'result', page(), 'id,name,status,paused,type,plan.name,created_on,activated_on', { pageSize: 50 }), list('DNS records', '/zones/{zone}/dns_records?per_page={size}&page=1', 'result', page(), 'id,name,type,content,proxied,ttl,created_on,modified_on', { access: 'A zone ID, and DNS read access.' }), list('Accounts', '/accounts?per_page={size}&page=1', 'result', page(), 'id,name,type,created_on', { pageSize: 50 })],
  }),
  tool('Fastly', {
    how: 'In Fastly, open Account, then API tokens, and create a token with the global:read scope.', docs: 'https://www.fastly.com/documentation/reference/api/auth-tokens/', fields: [apiKey('API token')], base: 'https://api.fastly.com', auth: header('Fastly-Key'),
    lists: [list('Services', '/service?per_page={size}&page=1', '', page(), 'id,name,type,version,comment,created_at,updated_at'), list('Tokens', '/tokens', '', none, 'id,name,scope,last_used_at,expires_at,created_at')],
  }),
];

export const THREATS = [
  tool('Microsoft Defender', {
    signIn: 'App registration', how: ['In the Microsoft Entra admin centre, open App registrations and create an app for Topsqill.', 'Under API permissions, add these application permissions: SecurityAlert.Read.All and SecurityIncident.Read.All of Microsoft Graph, and Machine.Read.All and Vulnerability.Read.All of WindowsDefenderATP. Then choose "Grant admin consent".', 'Create a client secret and copy its Value.'], docs: 'https://learn.microsoft.com/en-us/defender-endpoint/api/exposed-apis-create-app-webapp',
    fields: MICROSOFT_FIELDS, base: 'https://api.security.microsoft.com', auth: microsoft('https://api.securitycenter.microsoft.com'),
    lists: [
      list('Devices', '/api/machines?$top={size}', 'value', graphNext, 'id,computerDnsName,osPlatform,osVersion,healthStatus,riskScore,exposureLevel,lastIpAddress,firstSeen,lastSeen', { pageSize: 1000, access: 'The application permission Machine.Read.All.' }),
      list('Alerts', '/api/alerts?$top={size}', 'value', graphNext, 'id,title,description,severity,status,category,computerDnsName,assignedTo,alertCreationTime', { pageSize: 1000, access: 'The application permission Alert.Read.All.' }),
      list('Vulnerabilities', '/api/vulnerabilities?$top={size}', 'value', graphNext, 'id,name,description,severity,cvssV3,exposedMachines,publishedOn', { pageSize: 1000, access: 'The application permission Vulnerability.Read.All.' }),
    ],
  }),
  tool('Microsoft Sentinel', {
    signIn: 'App registration', how: ['In the Azure portal, create an app registration for Topsqill with a client secret.', 'Open the Log Analytics workspace of Sentinel, then Access control (IAM), and give the app the role Microsoft Sentinel Reader.'], docs: 'https://learn.microsoft.com/en-us/rest/api/securityinsights/',
    fields: [...MICROSOFT_FIELDS, part('subscription', 'Subscription ID', '00000000-0000-0000-0000-000000000000'), part('group', 'Resource group', 'rg-security'), part('workspace', 'Workspace name', 'acme-sentinel')],
    base: (v) => `https://management.azure.com/subscriptions/${v.subscription}/resourceGroups/${v.group}/providers/Microsoft.OperationalInsights/workspaces/${v.workspace}/providers/Microsoft.SecurityInsights`, auth: microsoft('https://management.azure.com'),
    lists: [list('Incidents', '/incidents?api-version=2024-09-01&$top={size}', 'value', link('nextLink'), 'name,title,description,severity,status,incidentNumber,owner.email,createdTimeUtc,lastModifiedTimeUtc', { unwrap: 'properties', access: 'The role Microsoft Sentinel Reader.' }), list('Alert rules', '/alertRules?api-version=2024-09-01', 'value', link('nextLink'), 'name,kind,displayName,description,severity,enabled', { unwrap: 'properties', access: 'The role Microsoft Sentinel Reader.' })],
  }),
  tool('SentinelOne', {
    how: 'In SentinelOne, open Settings, Users, Service users and create a service user with the Viewer role.', docs: 'https://www.sentinelone.com/', fields: [site('.sentinelone.net'), apiKey('API token')], base: (v) => `https://${v.site}.sentinelone.net`, auth: header('Authorization', 'apiKey', 'ApiToken '),
    lists: ([['Threats', 'threats', 'id,threatInfo.threatName,threatInfo.classification,threatInfo.confidenceLevel,threatInfo.incidentStatus,threatInfo.mitigationStatus,agentRealtimeInfo.agentComputerName,threatInfo.createdAt'], ['Devices', 'agents', 'id,computerName,osName,osRevision,machineType,externalIp,isActive,infected,agentVersion,lastActiveDate'], ['Applications', 'installed-applications', 'id,name,version,publisher,riskLevel,agentComputerName,installedAt']] as const)
      .map(([label, name, fields]) => list(label, `/web/api/v2.1/${name}?limit={size}`, 'data', token('pagination.nextCursor', 'cursor'), fields)),
  }),
  tool('Palo Alto Cortex XDR', {
    how: 'In Cortex XDR, open Settings, Configurations, Integrations, API keys and create a Standard key with the Viewer role. Copy the key, its ID and the API address.', docs: 'https://docs-cortex.paloaltonetworks.com/',
    fields: [text('host', 'API address', 'api-acme.xdr.eu.paloaltonetworks.com', 'As shown by "Copy API URL", without https://.', { pattern: /^api-[a-z0-9.-]+\.paloaltonetworks\.com$/i, patternHint: 'an address such as api-acme.xdr.eu.paloaltonetworks.com' }), text('keyId', 'API key ID'), apiKey()], base: (v) => `https://${v.host}`, auth: signedWith((v) => ({ Authorization: v.apiKey, 'x-xdr-auth-id': v.keyId })),
    lists: ([['Incidents', 'incidents/get_incidents', 'reply.incidents', 'incident_id,incident_name,description,severity,status,assigned_user_mail,alert_count,host_count,creation_time'], ['Alerts', 'alerts/get_alerts_multi_events', 'reply.alerts', 'alert_id,name,description,severity,category,action,host_name,host_ip,detection_timestamp'], ['Devices', 'endpoints/get_endpoint', 'reply.endpoints', 'endpoint_id,endpoint_name,endpoint_type,endpoint_status,os_type,operating_system,ip.0,users.0,last_seen']] as const)
      .map(([label, path, items, fields]) => list(label, `/public_api/v1/${path}`, items, inBody(), fields, { body: (_v, p) => ({ request_data: { search_from: p.read, search_to: p.read + p.size } }) })),
  }),
  tool('Splunk Enterprise Security', {
    how: 'In Splunk, open Settings, Tokens and create a token for a user that can search the notable index. The management port, usually 8089, must be reachable.', docs: 'https://docs.splunk.com/', fields: [address('https://splunk.company.com:8089', 'The management address of Splunk.'), apiKey('Authentication token')], base: server, auth: bearer(),
    lists: ([['Notable events', '`notable` | fields event_id,rule_name,rule_title,severity,status_label,owner,src,dest,_time', 'event_id,rule_name,rule_title,severity,status_label,owner,src,dest,_time'], ['Assets', '| inputlookup asset_lookup_by_str', 'asset,ip,mac,nt_host,dns,owner,priority']] as const)
      .map(([label, query, fields]) => list(label, '/services/search/v2/jobs', 'results', none, fields, { form: true, note: 'The newest 10,000 results of the last 30 days are read.', body: () => ({ search: `search ${query}`.replace('search |', '|'), exec_mode: 'oneshot', output_mode: 'json', earliest_time: '-30d', count: '10000' }) })),
  }),
  tool('IBM QRadar', {
    how: 'In QRadar, open Admin, Authorized services and add a service with a role that can view offenses and assets.', docs: 'https://ibmsecuritydocs.github.io/qradar_api_overview/', fields: [address('https://qradar.company.com', addressOf('QRadar')), apiKey('Service token')], base: server, auth: header('SEC', 'apiKey', '', { Version: '19.0' }),
    lists: [list('Offenses', '/api/siem/offenses', '', none, 'id,description,severity,magnitude,status,offense_source,event_count,assigned_to,start_time,last_updated_time', { pageSize: 5000, headers: () => ({ Range: 'items=0-4999' }), note: 'The first 5,000 offenses are read.' }), list('Assets', '/api/asset_model/assets', '', none, 'id,domain_id,risk_score_sum,vulnerability_count,interfaces.0.ip_addresses.0.value', { headers: () => ({ Range: 'items=0-4999' }), note: 'The first 5,000 assets are read.' })],
  }),
  tool('Elastic Security', {
    how: 'In Kibana, open Stack Management, API keys and create a key that can read Security.', docs: 'https://www.elastic.co/docs/api/doc/kibana/', fields: [address('https://acme.kb.europe-west1.gcp.cloud.es.io', addressOf('Kibana')), apiKey('API key (encoded)')], base: server, auth: header('Authorization', 'apiKey', 'ApiKey ', { 'kbn-xsrf': 'topsqill' }),
    lists: [
      list('Alerts', '/api/detection_engine/signals/search', 'hits.hits', inBody(), '_id,@timestamp,kibana.alert.rule.name,kibana.alert.severity,kibana.alert.risk_score,kibana.alert.workflow_status,host.name,user.name', { unwrap: '_source', body: (_v, p) => ({ from: p.read, size: p.size, sort: [{ '@timestamp': 'desc' }], query: { match_all: {} } }), max: 10_000, note: 'The newest 10,000 alerts are read.' }),
      list('Rules', '/api/detection_engine/rules/_find?per_page={size}&page=1', 'data', page(), 'id,name,description,severity,risk_score,enabled,type,created_at'), list('Cases', '/api/cases/_find?perPage={size}&page=1', 'cases', page(), 'id,title,description,status,severity,created_by.username,created_at'),
    ],
  }),
  tool('Sophos', {
    how: 'In Sophos Central, open Global settings, API credentials management and add a credential with the Service principal read-only role.', docs: 'https://developer.sophos.com/getting-started-tenant',
    fields: [...client, part('tenant', 'Tenant ID', '00000000-0000-0000-0000-000000000000', 'Shown by the API at api.central.sophos.com/whoami/v1.'), choice('region', 'Data region', { eu01: 'Ireland', eu02: 'Germany', us01: 'United States (West)', us03: 'United States (East)', in01: 'India', ap01: 'Japan', au01: 'Australia', ca01: 'Canada' })], base: (v) => `https://api-${v.region}.central.sophos.com`,
    auth: { ...clientToken('https://id.sophos.com/api/v2/oauth2/token', { scope: 'token' }), send: (value: string, v: Record<string, string>) => ({ Authorization: `Bearer ${value}`, 'X-Tenant-ID': v.tenant }) } as ReturnType<typeof clientToken>,
    lists: [list('Devices', '/endpoint/v1/endpoints?pageSize={size}', 'items', token('pages.nextKey', 'pageFromKey'), 'id,hostname,type,os.name,health.overall,ipv4Addresses.0,associatedPerson.name,tamperProtectionEnabled,lastSeenAt'), list('Alerts', '/common/v1/alerts?pageSize={size}', 'items', token('pages.nextKey', 'pageFromKey'), 'id,description,severity,category,product,type,raisedAt')],
  }),
  tool('Trend Micro Vision One', {
    how: 'In Trend Vision One, open Administration, API keys and add a key with a role that can view alerts and endpoints.', docs: 'https://automation.trendmicro.com/xdr/home/',
    fields: [choice('region', 'Region', { 'api.xdr.trendmicro.com': 'United States', 'api.eu.xdr.trendmicro.com': 'Europe', 'api.in.xdr.trendmicro.com': 'India', 'api.sg.xdr.trendmicro.com': 'Singapore', 'api.xdr.trendmicro.co.jp': 'Japan', 'api.au.xdr.trendmicro.com': 'Australia', 'api.mea.xdr.trendmicro.com': 'Middle East and Africa' }), apiKey('Authentication token')], base: (v) => `https://${v.region}`, auth: bearer(),
    lists: [list('Alerts', '/v3.0/workbench/alerts?startDateTime={ago30}', 'items', link('nextLink'), 'id,model,description,severity,status,score,investigationStatus,createdDateTime', { note: 'The last 30 days are read.' }), list('Devices', '/v3.0/endpointSecurity/endpoints?top={size}', 'items', link('nextLink'), 'agentGuid,endpointName,displayName,osName,osVersion,ipAddresses.0,lastUsedIp,serialNumber,type')],
  }),
  tool('Fortinet FortiGate', {
    how: 'In FortiGate, open System, Administrators and create a REST API administrator with a read-only profile. Add the address it will be read from as a trusted host.', docs: 'https://docs.fortinet.com/', fields: [address('https://firewall.company.com', addressOf('FortiGate')), apiKey('API token')], base: server, auth: bearer(),
    lists: ([['Firewall rules', 'cmdb/firewall/policy', 'policyid,name,action,status,schedule,logtraffic,comments'], ['Address objects', 'cmdb/firewall/address', 'name,type,subnet,fqdn,comment'], ['Interfaces', 'cmdb/system/interface', 'name,ip,status,type,alias'], ['Devices on the network', 'monitor/user/device/query', 'mac,ipv4_address,hostname,os_name,hardware_vendor,is_online,last_seen']] as const)
      .map(([label, path, fields]) => list(label, `/api/v2/${path}`, 'results', none, fields)),
  }),
  tool('Cisco Secure Endpoint', {
    how: 'In Secure Endpoint, open Administration, API credentials and create a read-only credential.', docs: 'https://developer.cisco.com/docs/secure-endpoint/', fields: [choice('region', 'Region', { 'api.amp.cisco.com': 'North America', 'api.eu.amp.cisco.com': 'Europe', 'api.apjc.amp.cisco.com': 'Asia Pacific' }), ...client], base: (v) => `https://${v.region}`, auth: basic('clientId', 'clientSecret'),
    lists: [list('Computers', '/v1/computers?limit={size}', 'data', link('metadata.links.next'), 'connector_guid,hostname,active,operating_system,os_version,connector_version,internal_ips.0,external_ip,last_seen', { pageSize: 500 }), list('Events', '/v1/events?limit={size}', 'data', link('metadata.links.next'), 'id,event_type,severity,detection,computer.hostname,computer.user,date', { pageSize: 500 }), list('Groups', '/v1/groups?limit={size}', 'data', link('metadata.links.next'), 'guid,name,description', { pageSize: 500 })],
  }),
  tool('Netskope', {
    how: 'In Netskope, open Settings, Tools, REST API v2 and create a token that can read alerts and events.', docs: 'https://docs.netskope.com/', fields: [site('.goskope.com'), apiKey('API token')], base: (v) => `https://${v.site}.goskope.com`, auth: header('Netskope-Api-Token'),
    lists: [list('Alerts', '/api/v2/events/data/alert?limit={size}&offset=0', 'result', offset(), '_id,alert_name,alert_type,severity,user,app,activity,action,device,timestamp', { pageSize: 1000 }), list('Application events', '/api/v2/events/data/application?limit={size}&offset=0', 'result', offset(), '_id,user,app,activity,object,device,traffic_type,timestamp', { pageSize: 1000 })],
  }),
  tool('Proofpoint', {
    how: 'In the Proofpoint TAP dashboard, open Settings, Connected applications and create a credential.', docs: 'https://help.proofpoint.com/Threat_Insight_Dashboard/API_Documentation', fields: [text('principal', 'Service principal'), hidden('secret', 'Secret')], base: 'https://tap-api-v2.proofpoint.com', auth: basic('principal', 'secret'),
    lists: [list('Blocked messages', '/v2/siem/messages/blocked?format=json&sinceSeconds=3600', 'messagesBlocked', none, 'GUID,subject,sender,fromAddress.0,recipient.0,phishScore,malwareScore,spamScore,messageTime', { note: 'Proofpoint gives the last hour only, so run this often.' }), list('Blocked clicks', '/v2/siem/clicks/blocked?format=json&sinceSeconds=3600', 'clicksBlocked', none, 'GUID,sender,recipient,url,classification,clickIP,clickTime', { note: 'Proofpoint gives the last hour only, so run this often.' }), list('Most attacked people', '/v2/people/vap?window=30&size={size}&page=1', 'users', page(), 'identity.guid,identity.name,identity.emails.0,identity.title,identity.department,threatStatistics.attackIndex', { pageSize: 1000 })],
  }),
  tool('Abnormal AI', {
    how: 'In Abnormal, open Settings, Integrations, Abnormal REST API and create a token. Allow the address of the Topsqill server there.', docs: 'https://app.swaggerhub.com/apis/abnormal-security/abx/', fields: [choice('region', 'Region', { 'api.abnormalplatform.com': 'United States', 'eu.rest.abnormalsecurity.com': 'Europe' }), apiKey('Access token')], base: (v) => `https://${v.region}`, auth: bearer(),
    lists: [list('Threats', '/v1/threats?pageSize={size}&pageNumber=1', 'threats', token('nextPageNumber', 'pageNumber'), 'threatId'), list('Cases', '/v1/cases?pageSize={size}&pageNumber=1', 'cases', token('nextPageNumber', 'pageNumber'), 'caseId,severity')],
  }),
  tool('Bitdefender GravityZone', {
    how: 'In GravityZone, open My account, API keys and add a key with the Network and Licensing APIs.', docs: 'https://www.bitdefender.com/business/support/en/77209-125277-public-api.html', fields: [choice('host', 'Console', { 'cloud.gravityzone.bitdefender.com': 'cloud.gravityzone.bitdefender.com', 'cloudgz.gravityzone.bitdefender.com': 'cloudgz.gravityzone.bitdefender.com', 'cloudap.gravityzone.bitdefender.com': 'cloudap.gravityzone.bitdefender.com' }), apiKey()], base: (v) => `https://${v.host}`, auth: keyAsUser(),
    lists: [list('Devices', '/api/v1.0/jsonrpc/network', 'result.items', inBody(), 'id,name,fqdn,machineType,operatingSystemVersion,ip,isManaged,lastSuccessfulScan.date', { body: (_v, p) => ({ jsonrpc: '2.0', id: String(p.page), method: 'getEndpointsList', params: { page: p.page, perPage: p.size, filters: { depth: { allItemsRecursively: true } } } }) })],
  }),
  tool('Check Point', {
    how: 'In SmartConsole, create an administrator with an API key and the Read Only profile, and allow API access from the address it will be read from.', docs: 'https://sc1.checkpoint.com/documents/latest/APIs/', fields: [address('https://management.company.com', 'The address of your management server.'), apiKey()], base: server,
    auth: clientToken((v) => `${server(v)}/web_api/login`, (v) => ({ 'api-key': v.apiKey, 'read-only': true }), { json: true, at: 'sid', send: (sid) => ({ 'X-chkp-sid': sid }) }),
    lists: ([['Gateways and servers', 'show-gateways-and-servers', 'uid,name,type,ipv4-address,version,operating-system,hardware,policy.access-policy-name'], ['Hosts', 'show-hosts', 'uid,name,ipv4-address,comments,meta-info.creation-time.iso-8601'], ['Networks', 'show-networks', 'uid,name,subnet4,mask-length4,comments'], ['Groups', 'show-groups', 'uid,name,comments']] as const)
      .map(([label, command, fields]) => list(label, `/web_api/${command}`, 'objects', inBody(), fields, { body: (_v, p) => ({ limit: p.size, offset: p.read, 'details-level': 'full' }) })),
  }),
  tool('Vectra AI', {
    how: 'In Vectra, open Manage, API clients and create a client with a read-only role.', docs: 'https://support.vectra.ai/', fields: [address('https://000000000000.uw2.portal.vectra.ai', addressOf('Vectra')), ...client], base: server, auth: clientHeaderToken((v) => `${server(v)}/oauth2/token`),
    lists: [list('Detections', '/api/v3.4/detections?page_size={size}&page=1', 'results', link('next'), 'id,detection,category,state,threat,certainty,src_ip,first_timestamp,last_timestamp'), list('Entities', '/api/v3.4/entities?page_size={size}&page=1', 'results', link('next'), 'id,name,type,severity,urgency_score,state,last_detection_timestamp')],
  }),
  tool('Sumo Logic', {
    how: 'In Sumo Logic, open Administration, Security, Access keys and add a key.', docs: 'https://help.sumologic.com/docs/api/', fields: [choice('region', 'Deployment', { 'api.sumologic.com': 'US1', 'api.us2.sumologic.com': 'US2', 'api.eu.sumologic.com': 'EU', 'api.in.sumologic.com': 'India', 'api.au.sumologic.com': 'Australia', 'api.jp.sumologic.com': 'Japan', 'api.ca.sumologic.com': 'Canada', 'api.de.sumologic.com': 'Germany' }), text('accessId', 'Access ID'), hidden('accessKey', 'Access key')], base: (v) => `https://${v.region}`, auth: basic('accessId', 'accessKey'),
    lists: [list('Cloud SIEM insights', '/api/sec/v1/insights?limit={size}&offset=0', 'data.objects', offset(), 'id,readableId,name,description,severity,status.displayName,assignee.username,entity.name,created'), list('Users', '/api/v1/users?limit={size}', 'data', token('next', 'token'), 'id,firstName,lastName,email,isActive,createdAt,lastLoginTimestamp'), list('Collectors', '/api/v1/collectors?limit={size}&offset=0', 'collectors', offset(), 'id,name,collectorType,alive,category,osName,collectorVersion')],
  }),
  tool('Rapid7 InsightIDR', {
    how: 'In the Insight platform, open Settings, API keys and create a user key.', docs: 'https://docs.rapid7.com/insight/managing-platform-api-keys/', fields: [choice('region', 'Region', { us: 'United States', us2: 'United States 2', us3: 'United States 3', eu: 'Europe', ca: 'Canada', au: 'Australia', ap: 'Japan' }), apiKey()], base: (v) => `https://${v.region}.api.insight.rapid7.com`, auth: header('X-Api-Key'),
    lists: [list('Investigations', '/idr/v2/investigations?size={size}&index=0&start_time={ago30}', 'data', page('index', 0), 'rrn,title,status,priority,disposition,assignee.name,assignee.email,source,created_time', { note: 'The last 30 days are read.' })],
  }),
  tool('Huntress', {
    how: 'In Huntress, open your account menu, then API credentials, and generate a key.', docs: 'https://api.huntress.io/docs', fields: [text('key', 'API key'), hidden('secret', 'API secret key')], base: 'https://api.huntress.io', auth: basic('key', 'secret'),
    lists: ([['Devices', 'agents', 'id,hostname,platform,os,ipv4_address,serial_number,version,last_callback_at,created_at'], ['Incident reports', 'incident_reports', 'id,subject,summary,severity,status,platform,sent_at,closed_at'], ['Organizations', 'organizations', 'id,name,key,agents_count,created_at']] as const).map(([label, name, fields]) => list(label, `/v1/${name}?limit={size}`, name, token('pagination.next_page_token', 'page_token'), fields)),
  }),
];

const xmlRows = (path: string[]) => (body: unknown): Array<Record<string, unknown>> => {
  const found = path.reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], body);
  return (Array.isArray(found) ? found : found && typeof found === 'object' ? [found] : []) as Array<Record<string, unknown>>;
};
const qualys = (label: string, path: string, root: string, items: string, item: string, sample: string): ToolList => list(label, path, '', { kind: 'custom', next: (_url, body) => {
  const next = xmlRows([root, 'RESPONSE', 'WARNING'])(body)[0]?.URL;
  return typeof next === 'string' ? next : null;
} }, sample, { rows: xmlRows([root, 'RESPONSE', items, item]), pageSize: 1000 });
export const WEAKNESSES = [
  tool('Qualys VMDR', {
    how: 'In Qualys, create a user with the Reader role and API access. Your API address is on the Platform Identification page.', docs: 'https://www.qualys.com/platform-identification/',
    fields: [text('host', 'API address', 'qualysapi.qg1.apps.qualys.in', 'Without https://.', { pattern: /^qualysapi\.([a-z0-9-]+\.)*qualys\.(com|eu|in|ca|ae|co\.uk|com\.au|it)$/i, patternHint: 'an address such as qualysapi.qg1.apps.qualys.in' }), ...login], base: (v) => `https://${v.host}`, auth: signedWith((v) => ({ Authorization: `Basic ${base64(`${v.username}:${v.password}`)}`, 'X-Requested-With': 'Topsqill', Accept: '*/*' })),
    lists: [
      qualys('Hosts', '/api/2.0/fo/asset/host/?action=list&details=All&truncation_limit={size}', 'HOST_LIST_OUTPUT', 'HOST_LIST', 'HOST', 'ID,IP,DNS,NETBIOS,OS,TRACKING_METHOD,LAST_VULN_SCAN_DATETIME'),
      { ...qualys('Vulnerabilities on hosts', '/api/2.0/fo/asset/host/vm/detection/?action=list&status=New,Active,Re-Opened&truncation_limit={size}', 'HOST_LIST_VM_DETECTION_OUTPUT', 'HOST_LIST', 'HOST', 'UNIQUE_VULN_ID,QID,SEVERITY,STATUS,TYPE,HOST_ID,HOST_IP,HOST_DNS,FIRST_FOUND_DATETIME,LAST_FOUND_DATETIME'), pageSize: 200, rows: (body) => xmlRows(['HOST_LIST_VM_DETECTION_OUTPUT', 'RESPONSE', 'HOST_LIST', 'HOST'])(body).flatMap((host) => xmlRows(['DETECTION_LIST', 'DETECTION'])(host).map((found) => ({ ...found, HOST_ID: host.ID, HOST_IP: host.IP, HOST_DNS: host.DNS, HOST_OS: host.OS }))) },
      { ...qualys('Scans', '/api/2.0/fo/scan/?action=list&launched_after_datetime={ago30}', 'SCAN_LIST_OUTPUT', 'SCAN_LIST', 'SCAN', 'REF,TITLE,TYPE,USER_LOGIN,LAUNCH_DATETIME,DURATION,TARGET,STATUS.STATE'), note: 'Scans started in the last 30 days are read.' },
    ],
  }),
  tool('Rapid7 InsightVM', {
    how: 'Create a user in the InsightVM Security Console that can view the sites you need.', docs: 'https://docs.rapid7.com/insightvm/restful-api/', fields: [address('https://insightvm.company.com:3780', addressOf('the Security Console')), ...login], base: server, auth: basic(), omit: ['links'],
    lists: ([['Assets', 'assets', 'id,ip,hostName,os,riskScore,vulnerabilities.total,vulnerabilities.critical,assessedForVulnerabilities'], ['Vulnerabilities', 'vulnerabilities', 'id,title,severity,severityScore,riskScore,exploits,published'], ['Sites', 'sites', 'id,name,description,assets,riskScore,lastScanTime'], ['Scans', 'scans', 'id,scanName,siteName,status,scanType,assets,startTime,endTime']] as const)
      .map(([label, name, fields]) => list(label, `/api/3/${name}?size={size}&page=0`, 'resources', page('page', 0), fields, { pageSize: 500 })),
  }),
  tool('Wiz', {
    how: 'In Wiz, open Settings, Service accounts and add a custom integration (GraphQL API) with the scopes read:issues, read:vulnerabilities and read:resources. The API address is under User settings, Tenant.', docs: 'https://docs.wiz.io/',
    fields: [text('host', 'API address', 'api.us20.app.wiz.io', 'Without https:// and without /graphql.', { pattern: /^api\.[a-z0-9.-]+\.wiz\.io$/i, patternHint: 'an address such as api.us20.app.wiz.io' }), ...client], base: (v) => `https://${v.host}`, auth: clientToken('https://auth.app.wiz.io/oauth/token', { audience: 'wiz-api' }),
    lists: [
      graph('Issues', '/graphql', 'query ($size: Int, $after: String) { issuesV2(first: $size, after: $after) { nodes { id type severity status createdAt updatedAt dueAt sourceRule { __typename ... on Control { name } ... on CloudConfigurationRule { name } } entitySnapshot { name type cloudPlatform region } } pageInfo { hasNextPage endCursor } } }', 'data.issuesV2.nodes', 'data.issuesV2.pageInfo.endCursor', 'id,type,severity,status,createdAt,dueAt,sourceRule.name,entitySnapshot.name,entitySnapshot.cloudPlatform', { more: 'data.issuesV2.pageInfo.hasNextPage' }),
      graph('Vulnerabilities', '/graphql', 'query ($size: Int, $after: String) { vulnerabilityFindings(first: $size, after: $after) { nodes { id name severity status detailedName version fixedVersion firstDetectedAt lastDetectedAt } pageInfo { hasNextPage endCursor } } }', 'data.vulnerabilityFindings.nodes', 'data.vulnerabilityFindings.pageInfo.endCursor', 'id,name,severity,status,detailedName,version,fixedVersion,firstDetectedAt,lastDetectedAt', { more: 'data.vulnerabilityFindings.pageInfo.hasNextPage' }),
    ],
  }),
  tool('Snyk', {
    how: 'In Snyk, open Account settings and copy your API token, or create a service account for your organization. The organization ID is under the organization\'s settings.', docs: 'https://docs.snyk.io/snyk-api/authentication-for-api', fields: [choice('region', 'Region', { 'api.snyk.io': 'United States', 'api.eu.snyk.io': 'Europe', 'api.au.snyk.io': 'Australia', 'api.us.snyk.io': 'United States 2' }), part('org', 'Organization ID', '00000000-0000-0000-0000-000000000000'), apiKey('API token')], base: (v) => `https://${v.region}`, auth: header('Authorization', 'apiKey', 'token '),
    lists: [list('Issues', '/rest/orgs/{org}/issues?version=2024-10-15&limit={size}', 'data', link('links.next'), 'id,title,type,effective_severity_level,status,ignored,created_at,updated_at', { unwrap: 'attributes' }), list('Projects', '/rest/orgs/{org}/projects?version=2024-10-15&limit={size}', 'data', link('links.next'), 'id,name,type,origin,status,created', { unwrap: 'attributes' })],
  }),
  tool('Prisma Cloud', {
    how: 'In Prisma Cloud, open Settings, Access control and add an access key for a read-only role.', docs: 'https://pan.dev/prisma-cloud/api/cspm/', fields: [choice('region', 'API address', { 'api.prismacloud.io': 'api.prismacloud.io', 'api2.prismacloud.io': 'api2.prismacloud.io', 'api3.prismacloud.io': 'api3.prismacloud.io', 'api4.prismacloud.io': 'api4.prismacloud.io', 'api.eu.prismacloud.io': 'api.eu.prismacloud.io', 'api2.eu.prismacloud.io': 'api2.eu.prismacloud.io', 'api.ind.prismacloud.io': 'api.ind.prismacloud.io', 'api.sg.prismacloud.io': 'api.sg.prismacloud.io', 'api.anz.prismacloud.io': 'api.anz.prismacloud.io', 'api.uk.prismacloud.io': 'api.uk.prismacloud.io' }, 'Like the address of the console, with "api" in place of "app".'), text('accessKey', 'Access key'), hidden('secretKey', 'Secret key')], base: (v) => `https://${v.region}`,
    auth: clientToken((v) => `https://${v.region}/login`, (v) => ({ username: v.accessKey, password: v.secretKey }), { json: true, at: 'token', send: (value) => ({ 'x-redlock-auth': value }) }),
    lists: [list('Alerts', '/v2/alert', 'items', inBody('nextPageToken'), 'id,status,policy.name,policy.severity,policy.policyType,resource.name,resource.cloudType,resource.region,alertTime', { body: (_v, p) => ({ detailed: true, limit: p.size, timeRange: { type: 'relative', value: { unit: 'day', amount: 30 } }, ...(p.cursor ? { pageToken: p.cursor } : {}) }), note: 'The last 30 days are read.' }), list('Policies', '/v2/policy', '', none, 'policyId,name,policyType,severity,enabled,cloudType,description')],
  }),
  tool('SonarQube', {
    how: 'In SonarQube, open My account, Security and generate a user token.', docs: 'https://docs.sonarsource.com/sonarqube-server/', fields: [address('https://sonarcloud.io', 'The address of your server, or https://sonarcloud.io.'), apiKey('User token'), text('organization', 'Organization', '', 'Only for SonarQube Cloud.', { optional: true, pattern: /^[\w-]+$/, patternHint: 'letters, numbers and dashes only' })], base: server, auth: keyAsUser(),
    resolve: (entry, v) => (v.organization ? { ...entry, path: `${entry.path}&organization={organization}` } : entry),
    lists: [list('Issues', '/api/issues/search?ps={size}&p=1', 'issues', { kind: 'custom', next: (url, body, read) => { const total = Number((body as { total?: number }).total); if (read >= Math.min(total, 10_000)) return null; url.searchParams.set('p', String(Number(url.searchParams.get('p')) + 1)); return url.href; } }, 'key,rule,severity,type,status,message,component,project,author,creationDate', { pageSize: 500, note: 'SonarQube gives up to 10,000 issues.' }), list('Projects', '/api/components/search_projects?ps={size}&p=1', 'components', page('p'), 'key,name,visibility,analysisDate', { pageSize: 100 })],
  }),
  tool('HackerOne', {
    how: 'In HackerOne, open Organization settings, API tokens and create a token with the Report access role.', docs: 'https://api.hackerone.com/', fields: [text('identifier', 'Token identifier'), hidden('apiToken', 'API token'), part('program', 'Program handle', 'acme')], base: 'https://api.hackerone.com', auth: basic('identifier', 'apiToken'),
    lists: [list('Reports', '/v1/reports?filter[program][]={program}&page[size]={size}', 'data', link('links.next'), 'id,title,state,created_at,triaged_at,closed_at,vulnerability_information', { unwrap: 'attributes' })],
  }),
  tool('Bugcrowd', {
    how: 'In Bugcrowd, open your profile, then API credentials, and create a token.', docs: 'https://docs.bugcrowd.com/api/getting-started/', fields: [text('tokenUser', 'Token user name'), hidden('tokenPassword', 'Token password')], base: 'https://api.bugcrowd.com', auth: signedWith((v) => ({ Authorization: `Token ${v.tokenUser}:${v.tokenPassword}`, Accept: 'application/vnd.bugcrowd+json', 'Bugcrowd-Version': '2024-08-15' })),
    lists: [list('Submissions', '/submissions?page[limit]={size}&page[offset]=0', 'data', offset('page[offset]'), 'id,title,state,severity,description,submitted_at,last_transitioned_to_triaged_at', { unwrap: 'attributes' }), list('Programs', '/programs?page[limit]={size}&page[offset]=0', 'data', offset('page[offset]'), 'id,name,code', { unwrap: 'attributes' })],
  }),
  tool('Invicti', {
    how: 'In Invicti Enterprise, open your name, then API settings, and copy the user ID and token.', docs: 'https://www.netsparkercloud.com/docs/index', fields: [text('userId', 'User ID'), apiKey('API token')], base: 'https://www.netsparkercloud.com', auth: basic('userId', 'apiKey'),
    lists: ([['Issues', 'issues/allissues', 'Id,Title,Severity,State,Url,WebsiteName,AssigneeName,FirstSeenDate,LastSeenDate'], ['Websites', 'websites/list', 'Id,Name,RootUrl,IsVerified,CreatedAt'], ['Scans', 'scans/list', 'Id,TargetUrl,State,ScanTaskProfile,VulnerabilityCriticalCount,VulnerabilityHighCount,InitiatedAt']] as const).map(([label, path, fields]) => list(label, `/api/1.0/${path}?pageSize={size}&page=1`, 'List', page(), fields, { pageSize: 200 })),
  }),
  tool('Black Duck', {
    how: 'In Black Duck, open your user menu, Access tokens and create a read token.', docs: 'https://documentation.blackduck.com/', fields: [address('https://acme.app.blackduck.com', addressOf('Black Duck')), apiKey('Access token')], base: server,
    auth: clientToken((v) => `${server(v)}/api/tokens/authenticate`, () => ({}), { headers: (v) => ({ Authorization: `token ${v.apiKey}` }), at: 'bearerToken' }), omit: ['_meta'],
    lists: [list('Projects', '/api/projects?limit={size}&offset=0', 'items', offset(), 'name,description,projectOwner,projectTier,createdAt,updatedAt'), list('Users', '/api/users?limit={size}&offset=0', 'items', offset(), 'userName,firstName,lastName,email,active')],
  }),
  tool('GitGuardian', {
    how: 'In GitGuardian, open API, Service accounts and create an account with the incidents:read and sources:read scopes.', docs: 'https://api.gitguardian.com/docs', fields: [choice('region', 'Region', { 'api.gitguardian.com': 'United States', 'api.eu1.gitguardian.com': 'Europe' }), apiKey('API token')], base: (v) => `https://${v.region}`, auth: header('Authorization', 'apiKey', 'Token '),
    lists: [list('Secret incidents', '/v1/incidents/secrets?per_page={size}', '', nextHeader, 'id,date,detector.display_name,severity,status,validity,assignee_email,occurrences_count,gitguardian_url'), list('Sources', '/v1/sources?per_page={size}', '', nextHeader, 'id,full_name,type,health,visibility,open_incidents_count')],
  }),
  tool('Semgrep', {
    how: 'In Semgrep, open Settings, Tokens and create a token with the Web API scope. The deployment slug is shown under Settings, Identifiers.', docs: 'https://semgrep.dev/docs/deployment/', fields: [apiKey('API token'), part('deployment', 'Deployment slug', 'acme')], base: 'https://semgrep.dev', auth: bearer(),
    lists: [list('Findings', '/api/v1/deployments/{deployment}/findings?page_size={size}&page=0', 'findings', page('page', 0), 'id,rule_name,rule_message,severity,confidence,state,repository.name,location.file_path,location.line,created_at'), list('Projects', '/api/v1/deployments/{deployment}/projects?page_size={size}&page=0', 'projects', page('page', 0), 'id,name,url,latest_scan_at,created_at')],
  }),
  tool('Intruder', {
    how: 'In Intruder, open Settings, API and create an access token.', docs: 'https://developers.intruder.io/docs', fields: [apiKey('Access token')], base: 'https://api.intruder.io', auth: bearer(),
    lists: [list('Issues', '/v1/issues/?limit={size}&offset=0', 'results', link('next'), 'id,severity,title,description,remediation,occurrences'), list('Targets', '/v1/targets/?limit={size}&offset=0', 'results', link('next'), 'id,address,target_status')],
  }),
];

const prtg = (label: string, content: string, columns: string) => list(label, `/api/table.json?content=${content}&columns=${columns}&count=50000&output=json`, content, none, columns);
const checkmk = (label: string, path: string, sample: string) => list(label, path, 'value', none, sample, { idField: 'id', unwrap: 'extensions' });
export const MONITORING = [
  tool('Datadog', {
    how: 'In Datadog, open Organization settings and create an API key and an application key.', docs: 'https://docs.datadoghq.com/account_management/api-app-keys/', fields: [choice('site', 'Datadog site', { 'datadoghq.com': 'US1 (datadoghq.com)', 'us3.datadoghq.com': 'US3', 'us5.datadoghq.com': 'US5', 'datadoghq.eu': 'EU1 (datadoghq.eu)', 'ap1.datadoghq.com': 'AP1 (Japan)', 'ap2.datadoghq.com': 'AP2 (Australia)' }), apiKey(), hidden('appKey', 'Application key')], base: (v) => `https://api.${v.site}`, auth: signedWith((v) => ({ 'DD-API-KEY': v.apiKey, 'DD-APPLICATION-KEY': v.appKey })),
    lists: [list('Monitors', '/api/v1/monitor?page_size={size}&page=0', '', page('page', 0), 'id,name,type,overall_state,message,priority,tags,creator.email,created,modified'), list('Hosts', '/api/v1/hosts?count={size}&start=0', 'host_list', offset('start'), 'id,name,host_name,up,is_muted,last_reported_time', { pageSize: 1000 }), list('Incidents', '/api/v2/incidents?page[size]={size}&page[offset]=0', 'data', offset('page[offset]'), 'id,public_id,title,severity,state,customer_impacted,created,resolved', { unwrap: 'attributes' })],
  }),
  tool('New Relic', {
    how: 'In New Relic, open your user menu, API keys and create a User key.', docs: 'https://docs.newrelic.com/docs/apis/intro-apis/new-relic-api-keys/', fields: [choice('region', 'Region', { 'api.newrelic.com': 'United States', 'api.eu.newrelic.com': 'Europe' }), apiKey('User key'), text('account', 'Account ID', '1234567', undefined, { pattern: /^\d+$/, patternHint: 'numbers only' })], base: (v) => `https://${v.region}`, auth: header('API-Key'),
    lists: [
      list('Monitored items', '/graphql', 'data.actor.entitySearch.results.entities', inBody('data.actor.entitySearch.results.nextCursor'), 'guid,name,entityType,domain,type,alertSeverity,reporting,permalink', { body: (v, p) => ({ query: 'query ($search: String!, $after: String) { actor { entitySearch(query: $search) { results(cursor: $after) { nextCursor entities { guid name entityType domain type alertSeverity reporting permalink } } } } }', variables: { search: `accountId = ${v.account} AND reporting = 'true'`, after: p.cursor || null } }) }),
      list('Alert incidents', '/graphql', 'data.actor.account.nrql.results', none, 'incidentId,title,priority,event,conditionName,policyName,targetName,openTime,timestamp', { pageSize: 5000, body: (v) => ({ query: 'query ($id: Int!) { actor { account(id: $id) { nrql(query: "SELECT * FROM NrAiIncident SINCE 30 days ago LIMIT MAX") { results } } } }', variables: { id: Number(v.account) } }), note: 'The newest 5,000 of the last 30 days are read.' }),
    ],
  }),
  tool('Dynatrace', {
    how: 'In Dynatrace, open Access tokens and create a token with the scopes problems.read, entities.read and securityProblems.read.', docs: 'https://docs.dynatrace.com/docs/dynatrace-api', fields: [address('https://abc12345.live.dynatrace.com', addressOf('Dynatrace')), apiKey('Access token')], base: server, auth: header('Authorization', 'apiKey', 'Api-Token '),
    lists: ([['Problems', 'problems?pageSize=50&from=now-30d', 'problems', 'problemId,displayId,title,impactLevel,severityLevel,status,startTime,endTime'], ['Hosts', 'entities?entitySelector=type(HOST)&fields=properties&pageSize=500', 'entities', 'entityId,displayName,type,properties.osType,properties.state,properties.ipAddress.0'], ['Security problems', 'securityProblems?pageSize=500', 'securityProblems', 'securityProblemId,displayId,title,status,riskAssessment.riskLevel,riskAssessment.riskScore,cveIds.0,firstSeenTimestamp']] as const)
      // The key of the next page has to be sent alone.
      .map(([label, path, items, fields]) => list(label, `/api/v2/${path}`, items, { kind: 'custom', next: (url, body) => { const key = (body as { nextPageKey?: string }).nextPageKey; return key ? `${url.origin}${url.pathname}?nextPageKey=${encodeURIComponent(key)}` : null; } }, fields)),
  }),
  tool('Grafana', {
    how: 'In Grafana, open Administration, Users and access, Service accounts. Add an account with the Viewer role and a token.', docs: 'https://grafana.com/docs/grafana/latest/administration/service-accounts/', fields: [address('https://acme.grafana.net', addressOf('Grafana')), apiKey('Service account token')], base: server, auth: bearer(),
    lists: [list('Dashboards', '/api/search?type=dash-db&limit={size}&page=1', '', page(), 'uid,title,url,folderTitle,type,isStarred', { pageSize: 1000 }), list('Alert rules', '/api/v1/provisioning/alert-rules', '', none, 'uid,title,condition,folderUID,ruleGroup,isPaused,updated'), list('Active alerts', '/api/alertmanager/grafana/api/v2/alerts', '', none, 'fingerprint,labels.alertname,labels.severity,status.state,startsAt,endsAt,updatedAt')],
  }),
  tool('Prometheus', {
    signIn: 'None, or a user name and password', how: 'Enter the address of Prometheus. Add a user name and password only if your server asks for them.', docs: 'https://prometheus.io/docs/prometheus/latest/querying/api/', fields: [address('https://prometheus.company.com', addressOf('Prometheus')), { ...login[0], optional: true }, { ...login[1], optional: true }], base: server, auth: signedWith((v): Record<string, string> => (v.username ? { Authorization: `Basic ${base64(`${v.username}:${v.password || ''}`)}` } : {})),
    lists: [
      list('Targets', '/api/v1/targets?state=active', 'data.activeTargets', none, 'scrapeUrl,labels.job,labels.instance,health,lastError,lastScrape'),
      list('Alerts', '/api/v1/alerts', 'data.alerts', none, 'id,labels.alertname,labels.severity,labels.instance,state,activeAt,annotations.summary', { shape: (row) => ({ id: JSON.stringify(row.labels), ...row }) }),
      list('Rules', '/api/v1/rules', '', none, 'name,group,query,health,type,state,labels.severity', { rows: (body) => ((body as { data?: { groups?: Array<{ name: string; rules?: Array<Record<string, unknown>> }> } }).data?.groups || []).flatMap((group) => (group.rules || []).map((rule) => ({ group: group.name, ...rule, alerts: undefined }))) }),
    ],
  }),
  tool('PagerDuty', {
    how: 'In PagerDuty, open Integrations, API access keys and create a read-only key.', docs: 'https://support.pagerduty.com/main/docs/api-access-keys', fields: [choice('region', 'Region', { 'api.pagerduty.com': 'United States', 'api.eu.pagerduty.com': 'Europe' }), apiKey()], base: (v) => `https://${v.region}`, auth: header('Authorization', 'apiKey', 'Token token=', { Accept: 'application/vnd.pagerduty+json;version=2' }),
    lists: ([['Incidents', 'incidents', '&date_range=all&statuses[]=triggered&statuses[]=acknowledged&statuses[]=resolved', 'id,incident_number,title,status,urgency,service.summary,created_at,updated_at,html_url'], ['Services', 'services', '', 'id,name,description,status,escalation_policy.summary,last_incident_timestamp,created_at'], ['Users', 'users', '', 'id,name,email,role,job_title,time_zone'], ['Teams', 'teams', '', 'id,name,description']] as const)
      .map(([label, name, query, fields]) => list(label, `/${name}?limit={size}&offset=0${query}`, name, offset(), fields, { more: 'more', ...(name === 'incidents' ? { max: 10_000, note: 'PagerDuty gives up to 10,000 incidents.' } : {}) })),
  }),
  tool('Sentry', {
    how: 'In Sentry, open Settings, Custom integrations, create an internal integration with read access to Issues, Projects and Members, and copy its token.', docs: 'https://docs.sentry.io/api/auth/', fields: [address('https://sentry.io', 'https://sentry.io, https://de.sentry.io, or your own server.'), part('org', 'Organization slug', 'acme'), apiKey('Token')], base: server, auth: bearer(),
    lists: [list('Issues', '/api/0/organizations/{org}/issues/?limit={size}&query=', '', nextHeader, 'id,shortId,title,culprit,level,status,count,userCount,project.name,firstSeen,lastSeen,permalink'), list('Projects', '/api/0/organizations/{org}/projects/', '', nextHeader, 'id,slug,name,platform,dateCreated'), list('Members', '/api/0/organizations/{org}/members/', '', nextHeader, 'id,name,email,orgRole,dateCreated')],
  }),
  tool('Zabbix', {
    how: 'In Zabbix, open Users, API tokens and create a token for a user that can read the host groups you need.', docs: 'https://www.zabbix.com/documentation/current/en/manual/api', fields: [address('https://zabbix.company.com', 'The address you use to open Zabbix, including /zabbix if it is there.'), apiKey('API token')], base: server, auth: bearer(),
    lists: ([['Hosts', 'host.get', { output: ['hostid', 'host', 'name', 'status', 'description'], selectInterfaces: ['ip', 'dns'] }, 'hostid,host,name,status,description,interfaces.0.ip'], ['Problems', 'problem.get', { output: 'extend' }, 'eventid,name,severity,acknowledged,suppressed,clock'], ['Triggers', 'trigger.get', { output: ['triggerid', 'description', 'priority', 'status', 'value', 'lastchange'] }, 'triggerid,description,priority,status,value,lastchange']] as const)
      .map(([label, method, params, fields]) => list(label, '/api_jsonrpc.php', 'result', none, fields, { pageSize: 50_000, headers: () => ({ 'Content-Type': 'application/json-rpc' }), body: () => ({ jsonrpc: '2.0', id: 1, method, params: { ...params, limit: 50_000 } }) })),
  }),
  tool('Nagios', {
    how: 'In Nagios XI, open your account, then API key, and copy it.', docs: 'https://www.nagios.org/documentation/', fields: [address('https://nagios.company.com', 'The address of your Nagios XI server.'), apiKey()], base: server, auth: inAddress('apikey'),
    lists: ([['Hosts', 'hoststatus', 'host_object_id,host_name,address,current_state,status_text,problem_acknowledged,last_check'], ['Services', 'servicestatus', 'service_object_id,host_name,service_description,current_state,status_text,last_check']] as const).map(([label, name, fields]) => list(label, `/nagiosxi/api/v1/objects/${name}`, name, none, fields)),
  }),
  tool('PRTG', {
    how: 'In PRTG, open Setup, Account settings, API keys and add a key with read access.', docs: 'https://www.paessler.com/manuals/prtg/application_programming_interface_api_definition', fields: [address('https://prtg.company.com', addressOf('PRTG')), apiKey()], base: server, auth: inAddress('apitoken'),
    lists: [prtg('Sensors', 'sensors', 'objid,sensor,device,group,status,message,priority,lastcheck'), prtg('Devices', 'devices', 'objid,device,host,group,upsens,downsens,location')],
  }),
  tool('ThousandEyes', {
    how: 'In ThousandEyes, open Account settings, Users and roles and create an OAuth bearer token.', docs: 'https://developer.cisco.com/docs/thousandeyes/', fields: [apiKey('Bearer token')], base: 'https://api.thousandeyes.com', auth: bearer(), omit: ['_links'],
    lists: [list('Tests', '/v7/tests', 'tests', none, 'testId,testName,type,interval,enabled,createdBy,createdDate'), list('Agents', '/v7/agents', 'agents', none, 'agentId,agentName,agentType,location,countryId'), list('Alerts', '/v7/alerts?window=30d&max={size}', 'alerts', link('_links.next.href'), 'id,alertType,alertState,alertSeverity,startDate,duration', { note: 'The last 30 days are read.' })],
  }),
  tool('AppDynamics', {
    how: 'In AppDynamics, open Administration, API clients and create a client with a read-only role.', docs: 'https://docs.appdynamics.com/', fields: [address('https://acme.saas.appdynamics.com', addressOf('AppDynamics')), text('account', 'Account name'), text('clientName', 'Client name'), hidden('clientSecret', 'Client secret')], base: server, auth: clientToken((v) => `${server(v)}/controller/api/oauth/access_token`, (v) => ({ grant_type: 'client_credentials', client_id: `${v.clientName}@${v.account}`, client_secret: v.clientSecret })),
    lists: [list('Applications', '/controller/rest/applications?output=JSON', '', none, 'id,name,description,accountGuid')],
  }),
  tool('LogicMonitor', {
    how: 'In LogicMonitor, open Settings, Users and roles, API tokens and add a bearer token for a read-only user.', docs: 'https://www.logicmonitor.com/support/rest-api-v3-guide', fields: [site('.logicmonitor.com'), apiKey('Bearer token')], base: (v) => `https://${v.site}.logicmonitor.com/santaba/rest`, auth: bearer('apiKey', { 'X-Version': '3' }),
    lists: ([['Devices', 'device/devices', 'id,name,displayName,hostStatus,description,createdOn,updatedOn'], ['Alerts', 'alert/alerts', 'id,internalId,type,monitorObjectName,resourceTemplateName,severity,acked,startEpoch,endEpoch'], ['Websites', 'website/websites', 'id,name,domain,type,status,overallAlertLevel']] as const).map(([label, path, fields]) => list(label, `/${path}?size={size}&offset=0`, 'items', offset(), fields, { pageSize: 500 })),
  }),
  zohoTool('Site24x7', 'Site24x7.Admin.Read,Site24x7.Reports.Read', (v) => `https://www.site24x7.${v.region}`, [
    list('Monitors', '/api/monitors', 'data', none, 'monitor_id,display_name,type,website,state'), list('Current status', '/api/current_status', '', none, 'monitor_id,name,monitor_type,status,attribute_value,last_polled_time', { rows: (body) => { const data = (body as { data?: { monitors?: Array<Record<string, unknown>>; monitor_groups?: Array<{ monitors?: Array<Record<string, unknown>> }> } }).data; return [...(data?.monitors || []), ...(data?.monitor_groups || []).flatMap((group) => group.monitors || [])]; } }),
  ]),
  tool('Pingdom', {
    how: 'In Pingdom, open Settings, Pingdom API and add a token with read access.', docs: 'https://docs.pingdom.com/api/', fields: [apiKey('API token')], base: 'https://api.pingdom.com', auth: bearer(),
    lists: [list('Checks', '/api/3.1/checks?limit={size}&offset=0', 'checks', offset(), 'id,name,hostname,status,type,resolution,lastresponsetime,lasttesttime,created', { pageSize: 1000 }), list('Alerts', '/api/3.1/actions?limit={size}&offset=0', 'actions.alerts', offset(), 'checkid,username,via,status,messageshort,messagefull,time')],
  }),
  tool('UptimeRobot', {
    how: 'In UptimeRobot, open Integrations & API, then API, and create a read-only key.', docs: 'https://uptimerobot.com/api/legacy/', fields: [apiKey('Read-only API key')], base: 'https://api.uptimerobot.com', auth: noSignIn,
    lists: [list('Monitors', '/v2/getMonitors', 'monitors', inBody(), 'id,friendly_name,url,type,status,interval,all_time_uptime_ratio,create_datetime', { form: true, pageSize: 50, body: (v, p) => ({ api_key: v.apiKey, format: 'json', limit: String(p.size), offset: String(p.read), all_time_uptime_ratio: '1' }) })],
  }),
  tool('Better Stack', {
    how: 'In Better Stack, open Settings, API tokens and copy the Uptime API token.', docs: 'https://betterstack.com/docs/uptime/api/getting-started-with-uptime-api/', fields: [apiKey('API token')], base: 'https://uptime.betterstack.com', auth: bearer(),
    lists: ([['Monitors', 'monitors', 'id,pronounceable_name,url,monitor_type,status,paused,check_frequency,last_checked_at,created_at'], ['Incidents', 'incidents', 'id,name,url,cause,status,started_at,acknowledged_at,resolved_at'], ['Heartbeats', 'heartbeats', 'id,name,status,period,grace,paused,created_at']] as const).map(([label, name, fields]) => list(label, `/api/v2/${name}?per_page={size}`, 'data', link('pagination.next'), fields, { unwrap: 'attributes', pageSize: 50 })),
  }),
  tool('Honeycomb', {
    how: 'In Honeycomb, open Environment settings, API keys and create a key that can read triggers, SLOs and columns.', docs: 'https://api-docs.honeycomb.io/', fields: [choice('region', 'Region', { 'api.honeycomb.io': 'United States', 'api.eu1.honeycomb.io': 'Europe' }), apiKey()], base: (v) => `https://${v.region}`, auth: header('X-Honeycomb-Team'),
    lists: [list('Datasets', '/1/datasets', '', none, 'slug,name,description,regular_columns_count,created_at,last_written_at'), list('Triggers', '/1/triggers/__all__', '', none, 'id,name,description,dataset_slug,triggered,disabled,frequency,updated_at'), list('Service levels', '/1/slos/__all__', '', none, 'id,name,description,target_per_million,time_period_days,created_at')],
  }),
  tool('Checkmk', {
    how: 'In Checkmk, open Setup, Users and create an automation user with the monitoring role. Copy its automation secret.', docs: 'https://docs.checkmk.com/latest/en/rest_api.html', fields: [address('https://monitoring.company.com/mysite', 'Include the name of the site at the end.'), text('username', 'Automation user'), hidden('password', 'Automation secret')], base: (v) => `${server(v)}/check_mk/api/1.0`, auth: signedWith((v) => ({ Authorization: `Bearer ${v.username} ${v.password}` })), omit: ['links', 'domainType'],
    lists: [checkmk('Hosts', '/domain-types/host/collections/all?columns=name&columns=address&columns=state&columns=last_check', 'id,title,name,address,state,last_check'), checkmk('Services', '/domain-types/service/collections/all?columns=host_name&columns=description&columns=state&columns=plugin_output&columns=last_check', 'id,title,host_name,description,state,plugin_output,last_check')],
  }),
  tool('Icinga', {
    how: 'On the Icinga server, add an ApiUser with the permissions objects/query/Host and objects/query/Service in api-users.conf.', docs: 'https://icinga.com/docs/icinga-2/latest/doc/12-icinga2-api/', fields: [address('https://icinga.company.com:5665', 'The address of the Icinga 2 API.'), ...login], base: server, auth: basic(),
    lists: [list('Hosts', '/v1/objects/hosts?attrs=display_name&attrs=address&attrs=state&attrs=last_check&attrs=acknowledgement', 'results', none, 'name,display_name,address,state,acknowledgement,last_check', { unwrap: 'attrs' }), list('Services', '/v1/objects/services?attrs=display_name&attrs=host_name&attrs=state&attrs=last_check&attrs=acknowledgement', 'results', none, 'name,display_name,host_name,state,acknowledgement,last_check', { unwrap: 'attrs' })],
  }),
  tool('incident.io', {
    how: 'In incident.io, open Settings, API keys and create a key that can view data.', docs: 'https://api-docs.incident.io/', fields: [apiKey()], base: 'https://api.incident.io', auth: bearer(),
    lists: [list('Incidents', '/v2/incidents?page_size={size}', 'incidents', token('pagination_meta.after', 'after'), 'id,reference,name,summary,severity.name,incident_status.name,visibility,created_at,updated_at,permalink'), list('Follow-ups', '/v2/follow_ups', 'follow_ups', none, 'id,title,description,status,priority.name,assignee.name,created_at'), list('Users', '/v2/users?page_size={size}', 'users', token('pagination_meta.after', 'after'), 'id,name,email,role')],
  }),
  tool('xMatters', {
    how: 'In xMatters, open your profile, API keys and create a key for a user with the REST Web Service role.', docs: 'https://help.xmatters.com/xmapi/', fields: [site('.xmatters.com'), text('key', 'API key'), hidden('secret', 'Secret')], base: (v) => `https://${v.site}.xmatters.com`, auth: basic('key', 'secret'), omit: ['links'],
    lists: ([['People', 'people', 'id,targetName,firstName,lastName,status,timezone,whenCreated'], ['Groups', 'groups', 'id,targetName,description,status,created'], ['Events', 'events', 'id,name,eventId,priority,status,created,terminated']] as const).map(([label, name, fields]) => list(label, `/api/xm/1/${name}?limit={size}&offset=0`, 'data', offset(), fields)),
  }),
  tool('Statuspage', {
    how: 'In Statuspage, open your avatar, API info, create a key and copy the page ID.', docs: 'https://developer.statuspage.io/', fields: [apiKey(), part('page', 'Page ID')], base: 'https://api.statuspage.io', auth: header('Authorization', 'apiKey', 'OAuth '),
    lists: [list('Incidents', '/v1/pages/{page}/incidents?limit={size}&page=1', '', page(), 'id,name,status,impact,shortlink,created_at,resolved_at'), list('Components', '/v1/pages/{page}/components?per_page={size}&page=1', '', page(), 'id,name,description,status,created_at,updated_at')],
  }),
];

export const RISK = [
  tool('Vanta', {
    how: 'In Vanta, open Settings, Developer console and create an app of type "Manage Vanta". Generate its client secret.', docs: 'https://developer.vanta.com/docs/api-access-setup', fields: client, base: 'https://api.vanta.com', auth: clientToken('https://api.vanta.com/oauth/token', { scope: 'vanta-api.all:read' }, { json: true }),
    lists: ([['Controls', 'controls', 'id,externalId,name,description,source'], ['Tests', 'tests', 'id,name,description,status,category,lastTestRunDate'], ['Vulnerabilities', 'vulnerabilities', 'id,name,description,severity,packageIdentifier,isFixable,firstDetectedDate,remediateByDate'], ['People', 'people', 'id,emailAddress,name.display,employment.jobTitle,employment.status,employment.startDate'], ['Vendors', 'vendors', 'id,name,websiteUrl,status,inherentRiskLevel,contractRenewalDate']] as const)
      .map(([label, name, fields]) => list(label, `/v1/${name}?pageSize={size}`, 'results.data', token('results.pageInfo.endCursor', 'pageCursor'), fields, { more: 'results.pageInfo.hasNextPage' })),
  }),
  tool('Drata', {
    how: 'In Drata, open Settings, API keys and create a key with read access.', docs: 'https://developers.drata.com/', fields: [choice('region', 'Region', { 'public-api.drata.com': 'North America', 'public-api.eu.drata.com': 'Europe', 'public-api.apac.drata.com': 'Asia Pacific' }), apiKey()], base: (v) => `https://${v.region}`, auth: bearer(),
    lists: ([['Controls', 'controls', 'id,name,code,description,isReady,isMonitored,createdAt'], ['People', 'personnel', 'id,user.email,user.firstName,user.lastName,employmentStatus,startedAt'], ['Assets', 'assets', 'id,name,description,assetType,owner.email,createdAt'], ['Vendors', 'vendors', 'id,name,category,risk,status,url,renewalDate']] as const).map(([label, name, fields]) => list(label, `/public/${name}?limit={size}&page=1`, 'data', page(), fields, { pageSize: 50 })),
  }),
  tool('Secureframe', {
    how: 'In Secureframe, open your profile, Company settings, API keys and create a key.', docs: 'https://developer.secureframe.com/', fields: [text('key', 'API key'), hidden('secret', 'API secret')], base: 'https://api.secureframe.com', auth: signedWith((v) => ({ Authorization: `${v.key} ${v.secret}` })),
    lists: ([['Controls', 'controls', 'id,name,description,health_status,enabled,created_at'], ['Tests', 'tests', 'id,name,description,health_status,enabled,created_at'], ['People', 'users', 'id,name,email,active,access_role,created_at'], ['Vendors', 'vendors', 'id,name,risk_level,archived,created_at']] as const).map(([label, name, fields]) => list(label, `/${name}?per_page={size}&page=1`, 'data', page(), fields, { unwrap: 'attributes' })),
  }),
  tool('BitSight', {
    how: 'In BitSight, open Settings, Account and generate a user API token.', docs: 'https://help.bitsighttech.com/', fields: [apiKey('API token')], base: 'https://api.bitsighttech.com', auth: keyAsUser(),
    lists: [list('Portfolio', '/ratings/v2/portfolio?limit={size}&offset=0', 'results', link('links.next'), 'guid,name,rating,rating_date,industry.name,network_size_v4,tier_name,added_date')],
  }),
  tool('SecurityScorecard', {
    how: 'In SecurityScorecard, open your profile, My settings, API and generate a token. The portfolio ID is in the address of the portfolio.', docs: 'https://securityscorecard.readme.io/', fields: [apiKey('API token'), part('portfolio', 'Portfolio ID')], base: 'https://api.securityscorecard.io', auth: header('Authorization', 'apiKey', 'Token '),
    lists: [list('Companies in one portfolio', '/portfolios/{portfolio}/companies', 'entries', none, 'domain,name,score,grade,industry,size,last30days_score_change'), list('Portfolios', '/portfolios', 'entries', none, 'id,name,description,privacy')],
  }),
  tool('UpGuard', {
    how: 'In UpGuard, open Settings, API and generate a key.', docs: 'https://cyber-risk.upguard.com/api/docs', fields: [apiKey()], base: 'https://cyber-risk.upguard.com', auth: header('Authorization'),
    lists: [list('Vendors', '/api/public/vendors?page_size={size}', 'vendors', token('next_page_token', 'page_token'), 'id,name,primary_hostname,score,tier,monitored,assessmentStatus'), list('Risks', '/api/public/risks', 'risks', none, 'id,finding,risk,severity,category,firstDetected,description')],
  }),
];
