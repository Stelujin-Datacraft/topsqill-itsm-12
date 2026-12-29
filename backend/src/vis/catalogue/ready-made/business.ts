/** People, hiring, training, sales, finance, payments, documents and data. */
import { createHmac, randomBytes } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import {
  address, apiKey, base64, basic, bearer, choice, client, clientHeaderToken, clientToken, dataverse, dynamicsTool, email, google, googleKey, googleSteps, graph, graphTool, header, hidden,
  inAddress, inBody, keyAsUser, last, link, list, login, MICROSOFT_FIELDS, microsoft, nextHeader, none, offset, page, part, server, signedToken, signedWith, site, text, token, tool, zohoTool,
} from '../define';
import type { ToolAuth, ToolField, ToolList, ToolValues } from '../tools';

type Row = Record<string, unknown>;
type Values = ToolValues;
const addressOf = (name: string) => `The address you use to open ${name}.`;
const odata = (label: string, path: string, sample: string, more: Partial<ToolList> = {}) => list(label, path, 'value', link('@odata.nextLink'), sample, more);
/** A refresh token that the owner made once. Some tools replace it at every sign-in. */
const refresh = (url: string | ((v: Values) => string), inHeader = false, extra: Record<string, string> = {}): ToolAuth => ({
  kind: 'token', url: typeof url === 'string' ? () => url : url, rotates: { refresh_token: 'refreshToken' },
  body: (v) => ({ grant_type: 'refresh_token', refresh_token: v.refreshToken, ...(inHeader ? {} : { client_id: v.clientId, client_secret: v.clientSecret }), ...extra }),
  ...(inHeader ? { headers: (v: Values) => ({ Authorization: `Basic ${base64(`${v.clientId}:${v.clientSecret}`)}` }) } : {}),
});
const refreshFields: ToolField[] = [...client, hidden('refreshToken', 'Refresh token')];

export const PEOPLE_TOOLS = [
  tool('Workday', {
    how: ['In Workday, create a custom report with the workers and fields you need, and turn on "Enable As Web Service".', 'Create an integration system user that may run the report.', 'On the report, choose Web Service, View URLs, and copy the JSON address without its question mark.'], docs: 'https://doc.workday.com/',
    fields: [text('report', 'Report address', 'https://wd3-services1.myworkday.com/ccx/service/customreport2/acme/...', undefined, { pattern: /^https:\/\/[a-z0-9.-]+\.(myworkday|workday)\.com\/ccx\/service\/customreport2\/[\w./%-]+$/i, patternHint: 'the JSON address of a report on myworkday.com' }), ...login], base: (v) => v.report, auth: basic(),
    lists: [list('Report rows', '?format=json', 'Report_Entry', none, 'Employee_ID,Worker,First_Name,Last_Name,Email,Job_Title,Department,Location,Hire_Date', { note: 'The report needs a column named Employee_ID.' })],
  }),
  tool('SAP SuccessFactors', {
    how: 'In SuccessFactors, create a user for Topsqill with permission to use the OData API and to read employee data. Your API server is listed in SAP\'s guide.', docs: 'https://help.sap.com/docs/SAP_SUCCESSFACTORS_PLATFORM/d599f15995d348a1b45ba5603e2aba9b/af2b8d5437494b12be88fe374eba75b6.html',
    fields: [text('host', 'API server', 'api44.sapsf.com', 'Without https://.', { pattern: /^api[a-z0-9-]*\.(sapsf|successfactors)\.(com|eu|cn)$/i, patternHint: 'a server such as api44.sapsf.com' }), text('company', 'Company ID'), ...login], base: (v) => `https://${v.host}`, auth: signedWith((v) => ({ Authorization: `Basic ${base64(`${v.username}@${v.company}:${v.password}`)}` })), omit: ['__metadata'],
    lists: ([['Users', 'User', 'userId,username,firstName,lastName,email,title,department,division,location,country,status,hireDate'], ['Jobs', 'EmpJob', 'userId,position,jobTitle,department,company,location,managerId,startDate'], ['Departments', 'FODepartment', 'externalCode,name,status,parent,headOfUnit']] as const)
      .map(([label, set, fields]) => list(label, `/odata/v2/${set}?$format=json&$select=${fields}&$top={size}&$skip=0`, 'd.results', offset('$skip'), fields, { pageSize: 1000 })),
  }),
  tool('Oracle Fusion HCM', {
    how: 'In Oracle Fusion, create a user for Topsqill with a role that may view workers through REST web services.', docs: 'https://docs.oracle.com/en/cloud/saas/human-resources/farws/', fields: [address('https://acme.fa.em2.oraclecloud.com', addressOf('Oracle Fusion')), ...login], base: server, auth: basic(), omit: ['links'],
    lists: [list('Workers', '/hcmRestApi/resources/11.13.18.05/publicWorkers?onlyData=true&limit={size}&offset=0', 'items', offset(), 'PersonId,PersonNumber,DisplayName,FirstName,LastName,WorkEmail,PrimaryPhoneNumber', { more: 'hasMore' }), list('Absences', '/hcmRestApi/resources/11.13.18.05/absences?onlyData=true&limit={size}&offset=0', 'items', offset(), 'personAbsenceEntryId,personNumber,absenceType,startDate,endDate,duration,approvalStatusCd', { more: 'hasMore' })],
  }),
  tool('BambooHR', {
    how: 'In BambooHR, open your account menu, then API keys, and add a key.', docs: 'https://documentation.bamboohr.com/docs/getting-started', fields: [site('.bamboohr.com'), apiKey()], base: (v) => `https://${v.site}.bamboohr.com`, auth: keyAsUser('x'),
    lists: [
      list('Employees', '/api/v1/reports/custom?format=JSON&onlyCurrent=false', 'employees', none, 'id,displayName,firstName,lastName,workEmail,mobilePhone,jobTitle,department,division,location,supervisor,hireDate,status', { body: () => ({ title: 'Topsqill', fields: ['id', 'displayName', 'firstName', 'lastName', 'workEmail', 'mobilePhone', 'jobTitle', 'department', 'division', 'location', 'supervisor', 'hireDate', 'terminationDate', 'status', 'employeeNumber'] }) }),
      list('Time off', '/api/v1/time_off/requests/?start={ago365}&end={now}', '', none, 'id,employeeId,name,status.status,start,end,created,type.name,amount.amount', { note: 'The last 365 days are read.' }),
    ],
  }),
  tool('Rippling', {
    how: 'In Rippling, open Company settings, API access and create an API key with the workers scope.', docs: 'https://developer.rippling.com/documentation/rest-api', fields: [apiKey()], base: 'https://rest.ripplingapis.com', auth: bearer(),
    lists: [list('Workers', '/workers', 'results', link('next_link'), 'id,work_email,title,status,start_date,end_date,department_id,created_at'), list('Departments', '/departments', 'results', link('next_link'), 'id,name,created_at'), list('Users', '/users', 'results', link('next_link'), 'id,username,display_name,active,created_at')],
  }),
  tool('Deel', {
    how: 'In Deel, open More, Developer center, Access tokens and create an organization token with read scopes for people and contracts.', docs: 'https://developer.deel.com/docs/authentication', fields: [apiKey('API token')], base: 'https://api.letsdeel.com', auth: bearer(),
    lists: [list('People', '/rest/v2/people?limit={size}&offset=0', 'data', offset(), 'id,full_name,first_name,last_name,job_title,country,hiring_status,start_date,department.name,created_at'), list('Contracts', '/rest/v2/contracts?limit={size}', 'data', token('page.cursor', 'after_cursor'), 'id,title,type,status,worker.full_name,worker.email,created_at,termination_date')],
  }),
  tool('Remote', {
    how: 'In Remote, open Company settings, Integrations & API and create an API token.', docs: 'https://developer.remote.com/docs/', fields: [apiKey('API token')], base: 'https://gateway.remote.com', auth: bearer(),
    lists: [list('Employees', '/v1/employments?page_size={size}&page=1', 'data.employments', page(), 'id,full_name,job_title,status,type,country.name,created_at,updated_at'), list('Time off', '/v1/timeoff?page_size={size}&page=1', 'data.timeoffs', page(), 'id,employment_id,timeoff_type,status,start_date,end_date')],
  }),
  zohoTool('Zoho People', 'ZOHOPEOPLE.forms.READ', (v) => `https://people.zoho.${v.region}`, [
    ...([['Employees', 'employee', 'recordId,EmployeeID,FirstName,LastName,EmailID,Department,Designation,Employeestatus,Dateofjoining,Mobile'], ['Departments', 'department', 'recordId,Department,Mail_alias']] as const).map(([label, form, fields]) => list(label, `/people/api/forms/${form}/getRecords?sIndex=1&limit={size}`, '', { kind: 'custom', next: (url, _b, read) => { url.searchParams.set('sIndex', String(read + 1)); return url.href; } }, fields, {
      // Zoho groups every record under its own number.
      pageSize: 200, rows: (body) => { const found = (body as { response?: { result?: unknown } }).response?.result; return (Array.isArray(found) ? found : []).flatMap((group: Row) => Object.entries(group).map(([recordId, rows]) => ({ recordId, ...((rows as Row[])[0]) }))); },
    })),
  ]),
  tool('Keka', {
    how: 'In Keka, open Global settings, Integrations & automation, API access and create an API key with employee access.', docs: 'https://developers.keka.com/', fields: [site('.keka.com'), ...client, apiKey()], base: (v) => `https://${v.site}.keka.com`, auth: clientToken('https://login.keka.com/connect/token', (v) => ({ grant_type: 'kekaapi', scope: 'kekaapi', client_id: v.clientId, client_secret: v.clientSecret, api_key: v.apiKey })),
    lists: ([['Employees', 'hris/employees', 'id,employeeNumber,displayName,firstName,lastName,email,mobilePhone,jobTitle.title,employmentStatus,joiningDate'], ['Departments', 'hris/departments', 'id,name,description,isArchived'], ['Leave requests', 'time/leaverequests', 'id,employeeNumber,fromDate,toDate,status,note,requestedOn'], ['Assets', 'assets', 'id,assetName,assetType.name,serialNumber,status,assignedTo.name']] as const).map(([label, path, fields]) => list(label, `/api/v1/${path}?pageSize={size}&pageNumber=1`, 'data', page('pageNumber'), fields)),
  }),
  tool('greytHR', {
    how: 'In greytHR, open API details as an administrator and create an API user. Copy its user name and password.', docs: 'https://api-docs.greythr.com/', fields: [text('host', 'greytHR domain', 'acme.greythr.com', undefined, { pattern: /^[a-z0-9-]+\.greythr\.com$/i, patternHint: 'a domain such as acme.greythr.com' }), text('username', 'API user name'), hidden('password', 'API password')], base: 'https://api.greythr.com',
    auth: clientToken((v) => `https://${v.host}/uas/v1/oauth2/client-token`, () => ({}), { headers: (v) => ({ Authorization: `Basic ${base64(`${v.username}:${v.password}`)}` }), send: (value, v) => ({ 'ACCESS-TOKEN': value, 'x-greythr-domain': v.host }) }),
    lists: [list('Employees', '/employee/v2/employees?page=1&size={size}', 'data', page(), 'employeeId,employeeNo,name,firstName,lastName,email,mobile,gender,dateOfJoin,status')],
  }),
  tool('HiBob', {
    how: 'In HiBob, open Settings, Integrations, Service users, create a service user, give it permissions through a group and copy its ID and token.', docs: 'https://apidocs.hibob.com/docs/api-service-users', fields: [text('id', 'Service user ID'), hidden('apiToken', 'Service user token')], base: 'https://api.hibob.com', auth: basic('id', 'apiToken'),
    lists: [list('Employees', '/v1/people/search', 'employees', none, 'id,displayName,firstName,surname,email,work.title,work.department,work.site,work.startDate', { body: () => ({ showInactive: true, humanReadable: 'REPLACE' }) })],
  }),
  tool('Personio', {
    how: 'In Personio, open Settings, API credentials and generate credentials that can read employees and absences.', docs: 'https://developer.personio.de/', fields: client, base: 'https://api.personio.de', auth: clientToken('https://api.personio.de/v2/auth/token'), omit: ['_meta'],
    lists: [list('Employees', '/v2/persons?limit={size}', '_data', link('_meta.links.next.href'), 'id,email,first_name,last_name,preferred_name,gender,status,created_at,updated_at', { pageSize: 50 }), list('Absences', '/v2/absence-periods?limit={size}', '_data', link('_meta.links.next.href'), 'id,person.id,absence_type.id,starts_from.date_time,ends_at.date_time,created_at')],
  }),
  tool('Paychex Flex', {
    how: 'In Paychex Flex, open Company settings, Integrated applications and create an API client.', docs: 'https://developer.paychex.com/documentation', fields: [...client, part('company', 'Company ID', '00H1A1JH0R0AAAAAA', 'The ID the API gives at api.paychex.com/companies.')], base: 'https://api.paychex.com', auth: clientToken('https://api.paychex.com/auth/oauth/v2/token'),
    lists: [list('Workers', '/companies/{company}/workers?limit={size}&offset=0', 'content', offset(), 'workerId,employeeId,workerType,name.givenName,name.familyName,jobTitle,currentStatus.statusType,hireDate')],
  }),
  tool('Paylocity', {
    how: 'Ask Paylocity support for web services access. They give the client ID, client secret and company ID.', docs: 'https://developer.paylocity.com/', fields: [...client, part('company', 'Company ID', 'S0000')], base: 'https://dc1prodgwext.paylocity.com', auth: clientHeaderToken('https://dc1prodgwext.paylocity.com/public/security/v1/token'),
    lists: [list('Employees', '/coreHr/v1/companies/{company}/employees?limit={size}&include=info,position,status', 'employees', token('nextToken', 'nextToken'), 'id,displayName,status,statusType,info.jobTitle,info.hireDate', { pageSize: 20 })],
  }),
  tool('Factorial', {
    how: 'In Factorial, open Settings, API keys and create a key.', docs: 'https://apidoc.factorialhr.com/', fields: [apiKey()], base: 'https://api.factorialhr.com', auth: header('x-api-key'),
    lists: ([['Employees', 'employees/employees', 'id,full_name,first_name,last_name,email,gender,birthday_on,active,terminated_on,created_at'], ['Teams', 'teams/teams', 'id,name,description'], ['Leave', 'timeoff/leaves', 'id,employee_id,start_on,finish_on,leave_type_name,approved,description']] as const).map(([label, path, fields]) => list(label, `/api/2025-07-01/resources/${path}?limit={size}`, 'data', token('meta.end_cursor', 'after_id'), fields, { more: 'meta.has_next_page' })),
  }),
  tool('Lattice', {
    how: 'In Lattice, open Admin, Settings, API keys and create a key.', docs: 'https://developers.lattice.com/', fields: [apiKey()], base: 'https://api.latticehq.com', auth: bearer(),
    lists: ([['Users', 'users', 'id,name,email,title,status,startDate'], ['Goals', 'goals', 'id,name,description,state,amountCompleted,dueDate,createdAt'], ['Departments', 'departments', 'id,name']] as const).map(([label, name, fields]) => list(label, `/v1/${name}?limit={size}`, 'data', token('endingCursor', 'startingAfter'), fields, { more: 'hasMore' })),
  }),
  tool('15Five', {
    how: 'In 15Five, open Settings, Features, Integrations, turn on public API keys and create one.', docs: 'https://my.15five.com/api/public/', fields: [apiKey()], base: 'https://my.15five.com', auth: header('Authorization'),
    lists: [list('People', '/api/public/user/', 'results', link('next'), 'id,first_name,last_name,email,title,is_active,create_ts'), list('Objectives', '/api/public/objective/', 'results', link('next'), 'id,description,percentage,start_ts,end_ts,state')],
  }),
];

export const HIRING = [
  tool('Greenhouse', {
    how: 'In Greenhouse, open Configure, Dev center, API credential management and create a Harvest API key that can read candidates, applications and jobs.', docs: 'https://developers.greenhouse.io/harvest.html', fields: [apiKey('Harvest API key')], base: 'https://harvest.greenhouse.io', auth: keyAsUser(),
    lists: ([['Candidates', 'candidates', 'id,first_name,last_name,company,title,email_addresses.0.value,created_at,last_activity'], ['Applications', 'applications', 'id,candidate_id,status,current_stage.name,source.public_name,applied_at,rejected_at'], ['Jobs', 'jobs', 'id,name,status,requisition_id,opened_at,closed_at,created_at'], ['Offers', 'offers', 'id,candidate_id,job_id,status,starts_at,sent_at,created_at']] as const).map(([label, name, fields]) => list(label, `/v1/${name}?per_page={size}`, '', nextHeader, fields, { pageSize: 500 })),
  }),
  tool('Lever', {
    how: 'In Lever, open Settings, Integrations and API, API credentials and generate a key with read access.', docs: 'https://hire.lever.co/developer/documentation', fields: [apiKey()], base: 'https://api.lever.co', auth: keyAsUser(),
    lists: ([['Candidates', 'opportunities', 'id,name,headline,stage.text,origin,emails.0,location,createdAt,lastInteractionAt'], ['Jobs', 'postings', 'id,text,state,categories.team,categories.location,hiringManager,createdAt'], ['Users', 'users', 'id,name,email,accessRole,createdAt']] as const).map(([label, name, fields]) => list(label, `/v1/${name}?limit={size}`, 'data', token('next', 'offset'), fields, { more: 'hasNext' })),
  }),
  tool('SmartRecruiters', {
    how: 'In SmartRecruiters, open Settings, Apps & integrations, Credentials and create an API key.', docs: 'https://developers.smartrecruiters.com/docs/authentication', fields: [apiKey()], base: 'https://api.smartrecruiters.com', auth: header('X-SmartToken'),
    lists: [list('Jobs', '/jobs?limit={size}&offset=0', 'content', offset(), 'id,title,refNumber,status,postingStatus,department.label,location.city,createdOn'), list('Candidates', '/candidates?limit={size}', 'content', token('nextPageId', 'pageId'), 'id,firstName,lastName,email,location.city,createdOn,updatedOn,primaryAssignment.status')],
  }),
  tool('Ashby', {
    how: 'In Ashby, open Admin, Integrations, API keys and create a key that can read candidates and jobs.', docs: 'https://developers.ashbyhq.com/docs/authentication', fields: [apiKey()], base: 'https://api.ashbyhq.com', auth: keyAsUser(),
    lists: ([['Candidates', 'candidate', 'id,name,primaryEmailAddress.value,position,company,createdAt'], ['Applications', 'application', 'id,candidate.name,job.title,status,currentInterviewStage.title,createdAt'], ['Jobs', 'job', 'id,title,status,employmentType,openedAt,closedAt'], ['Users', 'user', 'id,firstName,lastName,email,globalRole,isEnabled']] as const).map(([label, name, fields]) => list(label, `/${name}.list`, 'results', inBody('nextCursor'), fields, { more: 'moreDataAvailable', body: (_v, p) => ({ limit: p.size, ...(p.cursor ? { cursor: p.cursor } : {}) }) })),
  }),
  tool('Workable', {
    how: 'In Workable, open Settings, Integrations, Apps, API access tokens and generate a token that can read jobs and candidates.', docs: 'https://workable.readme.io/reference/generate-an-access-token', fields: [site('.workable.com'), apiKey('Access token')], base: (v) => `https://${v.site}.workable.com`, auth: bearer(),
    lists: [list('Candidates', '/spi/v3/candidates?limit={size}', 'candidates', link('paging.next', 'since_id'), 'id,name,firstname,lastname,email,phone,headline,stage,job.title,disqualified,created_at'), list('Jobs', '/spi/v3/jobs?limit={size}', 'jobs', link('paging.next', 'since_id'), 'shortcode,id,title,state,department,location.city,created_at')],
  }),
  tool('Teamtailor', {
    how: 'In Teamtailor, open Settings, Integrations, API keys and create an Admin key with read access.', docs: 'https://docs.teamtailor.com/', fields: [choice('region', 'Region', { 'api.teamtailor.com': 'Europe', 'api.na.teamtailor.com': 'North America' }), apiKey()], base: (v) => `https://${v.region}`, auth: header('Authorization', 'apiKey', 'Token token=', { 'X-Api-Version': '20240404', Accept: 'application/vnd.api+json' }), omit: ['links', 'relationships'],
    lists: ([['Candidates', 'candidates', 'id,first-name,last-name,email,phone,pitch,sourced,created-at'], ['Jobs', 'jobs', 'id,title,status,human-status,created-at'], ['Users', 'users', 'id,name,email,title,role']] as const).map(([label, name, fields]) => list(label, `/v1/${name}?page[size]={size}`, 'data', link('links.next'), fields, { unwrap: 'attributes', pageSize: 30 })),
  }),
  zohoTool('Zoho Recruit', 'ZohoRecruit.modules.READ', (v) => `https://recruit.zoho.${v.region}`, [
    list('Candidates', '/recruit/v2/Candidates?per_page={size}&page=1', 'data', page(), 'id,Full_Name,First_Name,Last_Name,Email,Mobile,Current_Job_Title,Candidate_Status,Created_Time', { pageSize: 200, more: 'info.more_records' }), list('Job openings', '/recruit/v2/JobOpenings?per_page={size}&page=1', 'data', page(), 'id,Posting_Title,Job_Opening_Status,City,Number_of_Positions,Target_Date,Created_Time', { pageSize: 200, more: 'info.more_records' }),
  ]),
  tool('Checkr', {
    how: 'In Checkr, open Account settings, Developer settings and create a secret key.', docs: 'https://docs.checkr.com/', fields: [apiKey('Secret key')], base: 'https://api.checkr.com', auth: keyAsUser(),
    lists: [list('Candidates', '/v1/candidates?per_page={size}&page=1', 'data', page(), 'id,first_name,last_name,email,phone,created_at'), list('Invitations', '/v1/invitations?per_page={size}&page=1', 'data', page(), 'id,status,package,candidate_id,completed_at,expires_at,created_at')],
  }),
  tool('HackerRank', {
    how: 'In HackerRank for Work, open Settings, API and generate a token.', docs: 'https://www.hackerrank.com/work/apidocs', fields: [apiKey('Access token')], base: 'https://www.hackerrank.com', auth: bearer(),
    lists: [list('Tests', '/x/api/v3/tests?limit={size}&offset=0', 'data', offset(), 'id,name,state,duration,created_at,starttime,endtime'), list('Interviews', '/x/api/v3/interviews?limit={size}&offset=0', 'data', offset(), 'id,title,status,from,to,created_at'), list('Users', '/x/api/v3/users?limit={size}&offset=0', 'data', offset(), 'id,email,firstname,lastname,role,status,created_at')],
  }),
  tool('Docebo', {
    how: 'In Docebo, open Admin, API and SSO, add an OAuth2 app and turn on the resource owner password grant.', docs: 'https://help.docebo.com/', fields: [site('.docebosaas.com'), ...client, ...login], base: (v) => `https://${v.site}.docebosaas.com`, auth: clientToken((v) => `https://${v.site}.docebosaas.com/oauth2/token`, (v) => ({ grant_type: 'password', scope: 'api', client_id: v.clientId, client_secret: v.clientSecret, username: v.username, password: v.password })),
    lists: ([['Users', 'manage/v1/user', 'user_id,userid,first_name,last_name,email,last_access_date,status'], ['Courses', 'learn/v1/courses', 'id_course,name,code,course_type,status,start_date,end_date'], ['Enrolments', 'learn/v1/enrollments', 'id,username,name,status,date_inscr,date_complete']] as const).map(([label, path, fields]) => list(label, `/${path}?page_size={size}&page=1`, 'data.items', page(), fields, { more: 'data.has_more_data' })),
  }),
  tool('Udemy Business', {
    how: 'In Udemy Business, open Manage, Settings, API and create a client for the Courses and Reporting APIs. The account ID is shown there.', docs: 'https://business-support.udemy.com/', fields: [site('.udemy.com'), part('account', 'Account ID'), ...client], base: (v) => `https://${v.site}.udemy.com`, auth: basic('clientId', 'clientSecret'),
    lists: [list('Courses', '/api-2.0/organizations/{account}/courses/list/?page_size={size}&page=1', 'results', link('next'), 'id,title,description,url,estimated_content_length,level,last_update_date'), list('User activity', '/api-2.0/organizations/{account}/analytics/user-activity/?page_size={size}&page=1', 'results', link('next'), 'user_email,user_name,user_surname,num_new_enrolled_courses,num_completed_courses,num_video_consumed_minutes,last_date_visit')],
  }),
  tool('KnowBe4', {
    how: 'In KnowBe4, open Account settings, API, turn on the Reporting API and copy the token.', docs: 'https://developer.knowbe4.com/', fields: [choice('region', 'Region', { us: 'United States', eu: 'Europe', ca: 'Canada', uk: 'United Kingdom', de: 'Germany' }), apiKey('Reporting API token')], base: (v) => `https://${v.region}.api.knowbe4.com`, auth: bearer(),
    lists: ([['Users', 'users', 'id,first_name,last_name,email,job_title,department,phish_prone_percentage,current_risk_score,status,joined_on'], ['Training campaigns', 'training/campaigns', 'campaign_id,name,status,completion_percentage,start_date,end_date'], ['Phishing tests', 'phishing/security_tests', 'pst_id,name,status,scheduled_count,clicked_count,reported_count,phish_prone_percentage,started_at'], ['Training enrolments', 'training/enrollments', 'enrollment_id,module_name,user.email,campaign_name,status,enrollment_date,completion_date']] as const).map(([label, path, fields]) => list(label, `/v1/${path}?per_page={size}&page=1`, '', page(), fields, { pageSize: 500 })),
  }),
  tool('TalentLMS', {
    how: 'In TalentLMS, open Account & settings, Integrations, API, turn it on and copy the key.', docs: 'https://www.talentlms.com/pages/docs/TalentLMS-API-Documentation.pdf', fields: [site('.talentlms.com'), apiKey()], base: (v) => `https://${v.site}.talentlms.com`, auth: keyAsUser(),
    lists: [list('Users', '/api/v1/users', '', none, 'id,login,first_name,last_name,email,user_type,status,created_on,last_updated'), list('Courses', '/api/v1/courses', '', none, 'id,name,code,category_id,description,status,creation_date')],
  }),
  tool('Absorb LMS', {
    how: 'Ask Absorb support for an API key, and create an administrator for Topsqill.', docs: 'https://docs.absorblms.com/', fields: [choice('region', 'API address', { 'rest.myabsorb.com': 'rest.myabsorb.com', 'rest.myabsorb.eu': 'rest.myabsorb.eu', 'rest.myabsorb.ca': 'rest.myabsorb.ca', 'rest.myabsorb.com.au': 'rest.myabsorb.com.au' }), apiKey('Private key'), ...login], base: (v) => `https://${v.region}`,
    auth: clientToken((v) => `https://${v.region}/authenticate`, (v) => ({ username: v.username, password: v.password, privateKey: v.apiKey }), { json: true, at: '', headers: (v) => ({ 'x-api-key': v.apiKey }), send: (value, v) => ({ Authorization: value, 'x-api-key': v.apiKey, 'x-api-version': '1.5' }) }),
    lists: [list('Users', '/users?_limit={size}&_offset=0', 'users', page('_offset', 0), 'id,username,firstName,lastName,emailAddress,jobTitle,activeStatus,dateAdded'), list('Courses', '/courses?_limit={size}&_offset=0', 'courses', page('_offset', 0), 'id,name,description,activeStatus,dateAdded')],
  }),
  tool('Litmos', {
    how: 'In Litmos, open your profile as an administrator and copy the API key.', docs: 'https://support.litmos.com/', fields: [choice('region', 'Region', { 'api.litmos.com': 'United States', 'api.litmoseu.com': 'Europe', 'api.litmos.com.au': 'Australia' }), apiKey()], base: (v) => `https://${v.region}`, auth: header('apikey'),
    lists: ([['Users', 'users', 'Id,UserName,FirstName,LastName,Email,Active,AccessLevel'], ['Courses', 'courses', 'Id,Code,Name,Active,ForSale,CreatedDate'], ['Teams', 'teams', 'Id,Name,TeamCodeForBulkImport']] as const).map(([label, name, fields]) => list(label, `/v1.svc/${name}?source=topsqill&format=json&limit={size}&start=0`, '', offset('start'), fields)),
  }),
  tool('Go1', {
    how: 'In Go1, open Integrations, Developers and create an OAuth client with the scopes user.read, lo.read and enrollment.read.', docs: 'https://www.go1.com/developers', fields: client, base: 'https://gateway.go1.com', auth: clientToken('https://auth.go1.com/oauth/token', { scope: 'user.read lo.read enrollment.read' }),
    lists: ([['Courses', 'learning-objects', 'id,title,type,description,language,duration,published,created_time'], ['Enrolments', 'enrollments', 'id,user_id,lo_id,status,pass,start_date,end_date'], ['Users', 'users', 'id,email,first_name,last_name,status,created_time']] as const).map(([label, name, fields]) => list(label, `/${name}?limit={size}&offset=0`, 'hits', offset(), fields, { pageSize: 50 })),
  }),
  tool('Degreed', {
    how: 'Ask your Degreed administrator for an API client with the scopes users:read and completions:read.', docs: 'https://developer.degreed.com/', fields: [choice('region', 'Region', { com: 'United States', eu: 'Europe', ca: 'Canada' }), ...client], base: (v) => `https://api.${v.region === 'com' ? '' : `${v.region}.`}degreed.com`, auth: clientToken((v) => `https://${v.region === 'com' ? '' : `${v.region}.`}degreed.com/oauth/token`, { scope: 'users:read,completions:read' }), omit: ['links', 'relationships'],
    lists: ([['Users', 'users', 'id,employee-id,first-name,last-name,organization-email,location,created-at'], ['Completions', 'completions', 'id,user-id,content-id,completed-at,is-verified,points-earned']] as const).map(([label, name, fields]) => list(label, `/api/v2/${name}?limit={size}`, 'data', link('links.next'), fields, { unwrap: 'attributes', pageSize: 1000 })),
  }),
];

const hubspot = (label: string, object: string, properties: string) => list(label, `/crm/v3/objects/${object}?limit={size}&properties=${properties}`, 'results', token('paging.next.after', 'after'), `id,${properties},createdAt,updatedAt`, { unwrap: 'properties' });
const pipedrive = (label: string, name: string, sample: string) => list(label, `/api/v2/${name}?limit={size}`, 'data', token('additional_data.next_cursor', 'cursor'), sample, { omitsEmpty: true, pageSize: 500 });
export const SALES = [
  tool('HubSpot', {
    how: 'In HubSpot, open Development, Legacy apps (or Private apps) and create a private app with read scopes for contacts, companies, deals and tickets.', docs: 'https://developers.hubspot.com/docs/apps/legacy-apps/private-apps/overview', fields: [apiKey('Access token')], base: 'https://api.hubapi.com', auth: bearer(),
    lists: [hubspot('Contacts', 'contacts', 'firstname,lastname,email,phone,company,jobtitle,lifecyclestage'), hubspot('Companies', 'companies', 'name,domain,industry,phone,city,country,numberofemployees'), hubspot('Deals', 'deals', 'dealname,dealstage,pipeline,amount,closedate,hubspot_owner_id'), hubspot('Tickets', 'tickets', 'subject,content,hs_pipeline_stage,hs_ticket_priority,createdate')],
  }),
  dynamicsTool('Dynamics 365 Sales', [
    dataverse('Accounts', 'accounts', 'accountid,name,accountnumber,telephone1,emailaddress1,websiteurl,address1_city,address1_country,revenue,createdon,modifiedon'), dataverse('Contacts', 'contacts', 'contactid,fullname,firstname,lastname,emailaddress1,telephone1,jobtitle,createdon'),
    dataverse('Leads', 'leads', 'leadid,fullname,companyname,emailaddress1,telephone1,subject,statuscode,createdon'), dataverse('Opportunities', 'opportunities', 'opportunityid,name,estimatedvalue,estimatedclosedate,closeprobability,statuscode,createdon'),
  ]),
  tool('Pipedrive', {
    how: 'In Pipedrive, open Personal preferences, API and copy your API token.', docs: 'https://pipedrive.readme.io/docs/how-to-find-the-api-token', fields: [site('.pipedrive.com'), apiKey('API token')], base: (v) => `https://${v.site}.pipedrive.com`, auth: header('x-api-token'),
    lists: [pipedrive('Deals', 'deals', 'id,title,value,currency,status,stage_id,person_id,org_id,expected_close_date,add_time'), pipedrive('People', 'persons', 'id,name,first_name,last_name,emails.0.value,phones.0.value,org_id,add_time'), pipedrive('Organizations', 'organizations', 'id,name,address.value,owner_id,add_time'), pipedrive('Activities', 'activities', 'id,subject,type,done,due_date,due_time,deal_id,note')],
  }),
  tool('LeadSquared', {
    how: 'In LeadSquared, open Settings, API and webhooks, and copy the access key, secret key and API host.', docs: 'https://apidocs.leadsquared.com/authentication/', fields: [text('host', 'API host', 'api-in21.leadsquared.com', 'Without https:// and without /v2.', { pattern: /^(async)?api[a-z0-9.-]*\.leadsquared\.com$/i, patternHint: 'a host such as api-in21.leadsquared.com' }), hidden('accessKey', 'Access key'), hidden('secretKey', 'Secret key')], base: (v) => `https://${v.host}`, auth: { kind: 'query', query: (v) => ({ accessKey: v.accessKey, secretKey: v.secretKey }) },
    lists: [list('Leads', '/v2/LeadManagement.svc/Leads.Get', '', inBody(), 'ProspectID,FirstName,LastName,EmailAddress,Phone,Company,ProspectStage,Source,CreatedOn', { pageSize: 1000, body: (_v, p) => ({ Parameter: { LookupName: 'CreatedOn', LookupValue: '2000-01-01 00:00:00', SqlOperator: '>' }, Columns: { Include_CSV: 'ProspectID,FirstName,LastName,EmailAddress,Phone,Mobile,Company,ProspectStage,Source,OwnerIdName,CreatedOn,ModifiedOn' }, Sorting: { ColumnName: 'CreatedOn', Direction: '1' }, Paging: { PageIndex: p.page, PageSize: p.size } }) })],
  }),
  tool('Close', {
    how: 'In Close, open Settings, Developer, API keys and create a key.', docs: 'https://developer.close.com/', fields: [apiKey()], base: 'https://api.close.com', auth: keyAsUser(),
    lists: ([['Leads', 'lead', 'id,display_name,name,status_label,description,url,date_created,date_updated'], ['Contacts', 'contact', 'id,name,title,lead_id,emails.0.email,phones.0.phone,date_created'], ['Opportunities', 'opportunity', 'id,lead_name,status_label,value,value_currency,confidence,date_won,date_created'], ['Tasks', 'task', 'id,lead_name,text,assigned_to_name,is_complete,due_date']] as const).map(([label, name, fields]) => list(label, `/api/v1/${name}/?_limit={size}&_skip=0`, 'data', offset('_skip'), fields, { more: 'has_more' })),
  }),
  tool('Copper', {
    how: 'In Copper, open Settings, Integrations, API keys and generate a key.', docs: 'https://developer.copper.com/', fields: [email, apiKey()], base: 'https://api.copper.com', auth: signedWith((v) => ({ 'X-PW-AccessToken': v.apiKey, 'X-PW-Application': 'developer_api', 'X-PW-UserEmail': v.email })),
    lists: ([['People', 'people', 'id,name,title,company_name,emails.0.email,phone_numbers.0.number,date_created'], ['Companies', 'companies', 'id,name,email_domain,details,address.city,date_created'], ['Opportunities', 'opportunities', 'id,name,company_name,monetary_value,status,close_date,date_created'], ['Leads', 'leads', 'id,name,company_name,title,status,email.email,date_created']] as const).map(([label, name, fields]) => list(label, `/developer_api/v1/${name}/search`, '', inBody(), fields, { pageSize: 200, body: (_v, p) => ({ page_number: p.page, page_size: p.size, sort_by: 'date_created' }) })),
  }),
  tool('Insightly', {
    how: 'In Insightly, open User settings, API and copy the API key and the API address.', docs: 'https://api.insightly.com/v3.1/Help', fields: [part('pod', 'Pod', 'na1', 'The part between api. and .insightly.com in the API address.'), apiKey()], base: (v) => `https://api.${v.pod}.insightly.com`, auth: keyAsUser(),
    lists: ([['Contacts', 'Contacts', 'CONTACT_ID,FIRST_NAME,LAST_NAME,EMAIL_ADDRESS,PHONE,TITLE,DATE_CREATED_UTC'], ['Organisations', 'Organisations', 'ORGANISATION_ID,ORGANISATION_NAME,PHONE,WEBSITE,ADDRESS_BILLING_CITY,DATE_CREATED_UTC'], ['Opportunities', 'Opportunities', 'OPPORTUNITY_ID,OPPORTUNITY_NAME,OPPORTUNITY_STATE,OPPORTUNITY_VALUE,FORECAST_CLOSE_DATE'], ['Leads', 'Leads', 'LEAD_ID,FIRST_NAME,LAST_NAME,EMAIL,ORGANISATION_NAME,DATE_CREATED_UTC'], ['Projects', 'Projects', 'PROJECT_ID,PROJECT_NAME,STATUS,STARTED_DATE,COMPLETED_DATE']] as const).map(([label, name, fields]) => list(label, `/v3.1/${name}?top={size}&skip=0`, '', offset('skip'), fields, { pageSize: 500 })),
  }),
  tool('SugarCRM', {
    how: 'Ask your Sugar administrator to add an OAuth key under Admin, OAuth keys, and create a user for Topsqill.', docs: 'https://support.sugarcrm.com/', fields: [address('https://acme.sugarondemand.com', addressOf('Sugar')), text('clientId', 'Consumer key', 'sugar'), hidden('clientSecret', 'Consumer secret', 'Leave empty for the built-in key "sugar".', { optional: true }), ...login], base: server,
    auth: clientToken((v) => `${server(v)}/rest/v11_20/oauth2/token`, (v) => ({ grant_type: 'password', client_id: v.clientId, client_secret: v.clientSecret || '', username: v.username, password: v.password, platform: 'base' }), { json: true }), omit: ['_acl', '_module'],
    lists: ([['Accounts', 'Accounts', 'id,name,industry,phone_office,website,billing_address_city,assigned_user_name,date_entered'], ['Contacts', 'Contacts', 'id,name,first_name,last_name,title,phone_work,account_name,date_entered'], ['Leads', 'Leads', 'id,name,status,lead_source,account_name,phone_work,date_entered'], ['Opportunities', 'Opportunities', 'id,name,sales_stage,amount,date_closed,account_name,date_entered']] as const).map(([label, name, fields]) => list(label, `/rest/v11_20/${name}?max_num={size}&offset=0`, 'records', { kind: 'custom', next: (url, body) => { const next = Number((body as { next_offset?: number }).next_offset ?? -1); if (next < 0) return null; url.searchParams.set('offset', String(next)); return url.href; } }, fields)),
  }),
  tool('Keap', {
    how: 'In Keap, open your profile, then Settings, API settings and create a personal access token or a service account key.', docs: 'https://developer.infusionsoft.com/pat-and-sak/', fields: [apiKey('Access token')], base: 'https://api.infusionsoft.com', auth: header('X-Keap-API-Key'),
    lists: [list('Contacts', '/crm/rest/v1/contacts?limit={size}&offset=0', 'contacts', offset(), 'id,given_name,family_name,email_addresses.0.email,phone_numbers.0.number,company_name,date_created'), list('Opportunities', '/crm/rest/v1/opportunities?limit={size}&offset=0', 'opportunities', offset(), 'id,opportunity_title,contact.email,stage.name,projected_revenue_high,estimated_close_date'), list('Orders', '/crm/rest/v1/orders?limit={size}&offset=0', 'orders', offset(), 'id,title,status,total,contact.email,order_date')],
  }),
  tool('Bitrix24', {
    how: 'In Bitrix24, open Developer resources, Other, Inbound webhook, allow the CRM and User scopes, and copy the web address.', docs: 'https://apidocs.bitrix24.com/', fields: [{ ...hidden('hook', 'Webhook address', 'Such as https://acme.bitrix24.com/rest/1/abc123/. It works like a password.'), pattern: /^https:\/\/[a-z0-9-]+\.bitrix24\.[a-z.]+\/rest\/\d+\/\w+\/?$/i, patternHint: 'an address such as https://acme.bitrix24.com/rest/1/abc123/' }], base: (v) => v.hook, auth: signedWith(() => ({})),
    lists: ([['Leads', 'crm.lead.list', 'ID,TITLE,NAME,LAST_NAME,STATUS_ID,OPPORTUNITY,CURRENCY_ID,DATE_CREATE'], ['Deals', 'crm.deal.list', 'ID,TITLE,STAGE_ID,OPPORTUNITY,CURRENCY_ID,CLOSEDATE,DATE_CREATE'], ['Contacts', 'crm.contact.list', 'ID,NAME,LAST_NAME,POST,DATE_CREATE'], ['Companies', 'crm.company.list', 'ID,TITLE,INDUSTRY,DATE_CREATE']] as const).map(([label, method, fields]) => list(label, `/${method}.json?start=0`, 'result', token('next', 'start'), fields, { pageSize: 50 })),
  }),
  tool('Salesloft', {
    how: 'In Salesloft, open Your account, API keys and create a key.', docs: 'https://developers.salesloft.com/docs/platform/guides/api-key-auth/', fields: [apiKey()], base: 'https://api.salesloft.com', auth: bearer(),
    lists: ([['People', 'people', 'id,display_name,first_name,last_name,email_address,phone,title,city,created_at'], ['Accounts', 'accounts', 'id,name,domain,industry,phone,city,created_at'], ['Cadences', 'cadences', 'id,name,cadence_framework_id,current_state,created_at']] as const).map(([label, name, fields]) => list(label, `/v2/${name}?per_page={size}&page=1`, 'data', token('metadata.paging.next_page', 'page'), fields)),
  }),
  tool('Gong', {
    how: 'In Gong, open Company settings, Ecosystem, API and create an access key. The API address is shown there.', docs: 'https://gong.app.gong.io/settings/api/documentation', fields: [part('sub', 'API address start', 'us-12345.api', 'The part before .gong.io in the API address.'), text('accessKey', 'Access key'), hidden('accessSecret', 'Access key secret')], base: (v) => `https://${v.sub}.gong.io`, auth: basic('accessKey', 'accessSecret'),
    lists: [list('Calls', '/v2/calls?fromDateTime={ago365}&toDateTime={now}', 'calls', token('records.cursor', 'cursor'), 'id,title,direction,scope,duration,started,url,primaryUserId', { note: 'The last 365 days are read.' }), list('Users', '/v2/users', 'users', token('records.cursor', 'cursor'), 'id,emailAddress,firstName,lastName,title,active,created')],
  }),
  tool('Apollo.io', {
    how: 'In Apollo, open Settings, Integrations, API and create a master key.', docs: 'https://docs.apollo.io/docs/create-api-key', fields: [apiKey()], base: 'https://api.apollo.io', auth: header('X-Api-Key'),
    lists: [list('Contacts', '/api/v1/contacts/search', 'contacts', inBody(), 'id,name,first_name,last_name,title,email,organization_name,sanitized_phone,created_at', { body: (_v, p) => ({ page: p.page, per_page: p.size }) }), list('Accounts', '/api/v1/accounts/search', 'accounts', inBody(), 'id,name,domain,phone,created_at', { body: (_v, p) => ({ page: p.page, per_page: p.size }) })],
  }),
];

const percent = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
/** NetSuite signs every request instead of taking a token. */
const netsuiteSign = (v: Values, url: URL): Record<string, string> => {
  const oauth: Record<string, string> = { oauth_consumer_key: v.consumerKey, oauth_nonce: randomBytes(12).toString('hex'), oauth_signature_method: 'HMAC-SHA256', oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: v.tokenId, oauth_version: '1.0' };
  const all = [...Object.entries(oauth), ...url.searchParams].map(([name, value]) => `${percent(name)}=${percent(value)}`).sort().join('&');
  const signature = createHmac('sha256', `${percent(v.consumerSecret)}&${percent(v.tokenSecret)}`).update(['POST', percent(`${url.origin}${url.pathname}`), percent(all)].join('&')).digest('base64');
  return { Prefer: 'transient', Authorization: `OAuth realm="${v.account.toUpperCase().replace(/-/g, '_')}", ${Object.entries({ ...oauth, oauth_signature: signature }).map(([name, value]) => `${name}="${percent(value)}"`).join(', ')}` };
};
const suiteql = (label: string, table: string, columns: string, where = '') => list(label, '/services/rest/query/v1/suiteql?limit={size}&offset=0', 'items', offset(), columns, { pageSize: 1000, more: 'hasMore', body: () => ({ q: `SELECT ${columns} FROM ${table}${where} ORDER BY id` }) });
const odoo = (label: string, model: string, fields: string) => list(label, '/jsonrpc', 'result', inBody(), fields, {
  pageSize: 500, body: (v, p) => ({ jsonrpc: '2.0', method: 'call', id: p.page, params: { service: 'object', method: 'execute_kw', args: [v.database, Number(p.token), v.apiKey, model, 'search_read', [[]], { fields: fields.split(',').map((name) => name.split('.')[0]), limit: p.size, offset: p.read, order: 'id' }] } }),
  // Odoo gives a linked record as [id, name], and `false` for an empty field.
  shape: (row) => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, Array.isArray(value) && value.length === 2 && typeof value[1] === 'string' ? value[1] : value === false && !/^(is_|active)/.test(name) ? null : value])),
});
const frappe = (label: string, type: string, fields: string) => list(label, `/api/resource/${type}?fields=${encodeURIComponent(JSON.stringify(fields.split(',')))}&limit_page_length={size}&limit_start=0&order_by=name`, 'data', offset('limit_start'), fields, { pageSize: 500 });
const sapB1 = (label: string, set: string, fields: string) => list(label, `/b1s/v1/${set}?$select=${fields}&$orderby=${fields.split(',')[0]}`, 'value', offset('$skip'), fields, { headers: () => ({ Prefer: 'odata.maxpagesize=500' }) });
const oracleErp = (label: string, name: string, fields: string) => list(label, `/fscmRestApi/resources/11.13.18.05/${name}?onlyData=true&limit={size}&offset=0`, 'items', offset(), fields, { more: 'hasMore', pageSize: 500 });
const tally = (label: string, type: string, fetch: string, sample: string) => list(label, '/', '', none, sample, {
  access: `The company open in TallyPrime, with its ${label.toLowerCase()}.`,
  body: () => `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>TopsqillList</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>XML</SVEXPORTFORMAT></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="TopsqillList" ISMODIFY="No"><TYPE>${type}</TYPE><FETCH>${fetch}</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`,
  rows: (body) => {
    const collection = (body as { ENVELOPE?: { BODY?: { DATA?: { COLLECTION?: Record<string, Row | Row[]> } } } }).ENVELOPE?.BODY?.DATA?.COLLECTION || {};
    const found = collection[type.toUpperCase()] || [];
    return (Array.isArray(found) ? found : [found]).map((row) => Object.fromEntries(Object.entries(row).filter(([name]) => !name.endsWith('.LIST')).map(([name, value]) => [name, value && typeof value === 'object' ? (value as Row)['#text'] ?? null : value])));
  },
});
const bcList = (label: string, name: string, fields: string) => odata(label, `/companies({company})/${name}?$top=20000`, fields, { pageSize: 1000 });
export const ERP = [
  tool('SAP S/4HANA', {
    how: ['In SAP, create a communication user, a communication system and communication arrangements for the business partner, purchase order and sales order APIs.', 'If your SAP system is only open inside your network, choose a MID server to reach it.'], docs: 'https://api.sap.com/',
    fields: [address('https://my300000-api.s4hana.ondemand.com', 'The API address of your SAP system.'), ...login, text('client', 'SAP client', '100', 'Only for your own servers.', { optional: true, pattern: /^\d{3}$/, patternHint: 'three numbers such as 100' })], base: server, auth: basic(), omit: ['__metadata'],
    resolve: (entry, v) => (v.client ? { ...entry, path: `${entry.path}&sap-client={client}` } : entry),
    lists: ([['Business partners', 'API_BUSINESS_PARTNER/A_BusinessPartner', 'BusinessPartner,BusinessPartnerFullName,BusinessPartnerCategory,FirstName,LastName,CreationDate'], ['Suppliers', 'API_BUSINESS_PARTNER/A_Supplier', 'Supplier,SupplierName,SupplierAccountGroup,CreationDate'], ['Purchase orders', 'API_PURCHASEORDER_PROCESS_SRV/A_PurchaseOrder', 'PurchaseOrder,Supplier,CompanyCode,PurchasingOrganization,DocumentCurrency,PurchaseOrderDate'], ['Sales orders', 'API_SALES_ORDER_SRV/A_SalesOrder', 'SalesOrder,SoldToParty,SalesOrderType,TotalNetAmount,TransactionCurrency,SalesOrderDate']] as const)
      .map(([label, path, fields]) => list(label, `/sap/opu/odata/sap/${path}?$format=json&$select=${fields}&$orderby=${fields.split(',')[0]}&$top={size}&$skip=0`, 'd.results', offset('$skip'), fields, { pageSize: 500 })),
  }),
  tool('SAP Business One', {
    how: 'Ask your SAP partner for the Service Layer address, and create a user for Topsqill with read access.', docs: 'https://help.sap.com/docs/SAP_BUSINESS_ONE', fields: [address('https://sapb1.company.com:50000', 'The address of the Service Layer.'), text('company', 'Company database', 'SBO_ACME'), ...login], base: server,
    auth: clientToken((v) => `${server(v)}/b1s/v1/Login`, (v) => ({ CompanyDB: v.company, UserName: v.username, Password: v.password }), { json: true, at: 'SessionId', send: (session) => ({ Cookie: `B1SESSION=${session}` }) }),
    lists: [sapB1('Business partners', 'BusinessPartners', 'CardCode,CardName,CardType,Phone1,EmailAddress,City,Country,CurrentAccountBalance'), sapB1('Items', 'Items', 'ItemCode,ItemName,QuantityOnStock,ItemsGroupCode,Valid'), sapB1('Orders', 'Orders', 'DocEntry,DocNum,CardCode,CardName,DocTotal,DocCurrency,DocumentStatus,DocDate,DocDueDate'), sapB1('Invoices', 'Invoices', 'DocEntry,DocNum,CardCode,CardName,DocTotal,DocCurrency,DocumentStatus,DocDate,DocDueDate'), sapB1('Purchase orders', 'PurchaseOrders', 'DocEntry,DocNum,CardCode,CardName,DocTotal,DocCurrency,DocumentStatus,DocDate')],
  }),
  tool('Oracle Fusion Cloud ERP', {
    how: 'In Oracle Fusion, create a user for Topsqill with roles that may view suppliers, invoices and purchase orders through REST.', docs: 'https://docs.oracle.com/en/cloud/saas/financials/farfa/', fields: [address('https://acme.fa.em2.oraclecloud.com', addressOf('Oracle Fusion')), ...login], base: server, auth: basic(), omit: ['links'],
    lists: [oracleErp('Suppliers', 'suppliers', 'SupplierId,Supplier,SupplierNumber,SupplierType,Status,CreationDate'), oracleErp('Invoices', 'invoices', 'InvoiceId,InvoiceNumber,InvoiceAmount,InvoiceCurrency,Supplier,ValidationStatus,PaidStatus,InvoiceDate'), oracleErp('Purchase orders', 'purchaseOrders', 'POHeaderId,OrderNumber,Description,Supplier,Buyer,Status,Total,Currency,CreationDate')],
  }),
  tool('Oracle NetSuite', {
    how: ['In NetSuite, turn on REST web services and token-based authentication under Setup, Company, Enable features, SuiteCloud.', 'Create an integration, then an access token for a role with the permissions REST Web Services, SuiteAnalytics Workbook and the records you need.'], docs: 'https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_1540391670.html',
    fields: [part('account', 'Account ID', '1234567', 'Under Setup, Company, Company information. For a sandbox, such as 1234567-sb1.'), text('consumerKey', 'Consumer key'), hidden('consumerSecret', 'Consumer secret'), text('tokenId', 'Token ID'), hidden('tokenSecret', 'Token secret')], base: (v) => `https://${v.account.toLowerCase().replace(/_/g, '-')}.suitetalk.api.netsuite.com`, auth: signedWith(netsuiteSign), omit: ['links'],
    lists: [suiteql('Customers', 'customer', 'id,entityid,companyname,email,phone,datecreated'), suiteql('Vendors', 'vendor', 'id,entityid,companyname,email,phone,datecreated'), suiteql('Items', 'item', 'id,itemid,displayname,itemtype,isinactive'), suiteql('Transactions', 'transaction', 'id,tranid,type,status,entity,foreigntotal,trandate,duedate'), suiteql('Employees', 'employee', 'id,entityid,firstname,lastname,email,title,hiredate')],
  }),
  tool('Dynamics 365 Finance', {
    signIn: 'App registration', how: ['In the Microsoft Entra admin centre, create an app registration for Topsqill with a client secret.', 'In Dynamics 365 Finance, open System administration, Setup, Microsoft Entra applications and add the app with a user that may read the records.'], docs: 'https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/services-home-page',
    fields: [text('host', 'Environment address', 'acme.operations.dynamics.com', 'Without https://.', { pattern: /^[a-z0-9.-]+\.dynamics\.com$/i, patternHint: 'an address such as acme.operations.dynamics.com' }), ...MICROSOFT_FIELDS], base: (v) => `https://${v.host}`, omit: ['@odata.etag'],
    auth: { ...microsoft(''), body: (v: Values) => ({ grant_type: 'client_credentials', client_id: v.clientId, client_secret: v.clientSecret, scope: `https://${v.host}/.default` }) } as ToolAuth,
    lists: ([['Customers', 'CustomersV3', 'CustomerAccount,OrganizationName,CustomerGroupId,PrimaryContactEmail,PrimaryContactPhone,AddressCity'], ['Vendors', 'VendorsV2', 'VendorAccountNumber,VendorOrganizationName,VendorGroupId,PrimaryEmailAddress,PrimaryPhoneNumber'], ['Purchase orders', 'PurchaseOrderHeadersV2', 'PurchaseOrderNumber,OrderVendorAccountNumber,PurchaseOrderName,PurchaseOrderStatus,CurrencyCode,RequestedDeliveryDate'], ['Sales orders', 'SalesOrderHeadersV2', 'SalesOrderNumber,OrderingCustomerAccountNumber,SalesOrderName,SalesOrderStatus,CurrencyCode,RequestedShippingDate']] as const)
      .map(([label, set, fields]) => odata(label, `/data/${set}?cross-company=true&$select=${fields},dataAreaId`, `${fields},dataAreaId`)),
  }),
  tool('Dynamics 365 Business Central', {
    signIn: 'App registration', how: ['In the Microsoft Entra admin centre, create an app registration with the application permission API.ReadWrite.All of Dynamics 365 Business Central, and a client secret.', 'In Business Central, open Microsoft Entra applications, add the app, turn it on and give it a read permission set.'], docs: 'https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/administration/automation-apis-using-s2s-authentication',
    fields: [...MICROSOFT_FIELDS, part('environment', 'Environment', 'production'), part('company', 'Company ID', '00000000-0000-0000-0000-000000000000', 'The ID of the company, listed under Companies in the API.')], base: (v) => `https://api.businesscentral.dynamics.com/v2.0/${v.tenant}/${v.environment}/api/v2.0`, auth: microsoft('https://api.businesscentral.dynamics.com'), omit: ['@odata.etag'],
    lists: [bcList('Customers', 'customers', 'id,number,displayName,email,phoneNumber,city,country,balanceDue,blocked'), bcList('Vendors', 'vendors', 'id,number,displayName,email,phoneNumber,city,country,balance'), bcList('Items', 'items', 'id,number,displayName,type,inventory,unitPrice,unitCost,itemCategoryCode'), bcList('Sales invoices', 'salesInvoices', 'id,number,customerName,status,totalAmountIncludingTax,currencyCode,invoiceDate,dueDate'), bcList('Purchase orders', 'purchaseOrders', 'id,number,vendorName,status,totalAmountIncludingTax,currencyCode,orderDate'), bcList('Employees', 'employees', 'id,number,displayName,givenName,surname,jobTitle,email,status')],
  }),
  tool('Odoo', {
    how: 'In Odoo, open Preferences, Account security and create an API key for the user Topsqill should read as.', docs: 'https://www.odoo.com/documentation/18.0/developer/reference/external_api.html', fields: [address('https://acme.odoo.com', addressOf('Odoo')), text('database', 'Database name', 'acme'), text('username', 'User email'), apiKey()], base: server,
    auth: clientToken((v) => `${server(v)}/jsonrpc`, (v) => ({ jsonrpc: '2.0', method: 'call', id: 1, params: { service: 'common', method: 'authenticate', args: [v.database, v.username, v.apiKey, {}] } }), { json: true, at: 'result', send: () => ({}) }),
    lists: [odoo('Contacts', 'res.partner', 'id,name,email,phone,is_company,city,country_id,create_date'), odoo('Products', 'product.template', 'id,name,default_code,list_price,standard_price,categ_id,active,create_date'), odoo('Sales orders', 'sale.order', 'id,name,partner_id,state,amount_total,currency_id,date_order'), odoo('Purchase orders', 'purchase.order', 'id,name,partner_id,state,amount_total,currency_id,date_order'), odoo('Invoices and bills', 'account.move', 'id,name,partner_id,move_type,state,payment_state,amount_total,invoice_date,invoice_date_due'), odoo('Employees', 'hr.employee', 'id,name,work_email,work_phone,job_title,department_id,create_date')],
  }),
  tool('ERPNext', {
    how: 'In ERPNext, open the user Topsqill should read as, then Settings, API access, and generate keys.', docs: 'https://docs.frappe.io/framework/user/en/api/rest', fields: [address('https://acme.erpnext.com', addressOf('ERPNext')), text('key', 'API key'), hidden('secret', 'API secret')], base: server, auth: signedWith((v) => ({ Authorization: `token ${v.key}:${v.secret}` })),
    lists: [frappe('Customers', 'Customer', 'name,customer_name,customer_group,territory,customer_type,creation'), frappe('Suppliers', 'Supplier', 'name,supplier_name,supplier_group,country,creation'), frappe('Items', 'Item', 'name,item_name,item_group,stock_uom,disabled,creation'), frappe('Sales invoices', 'Sales Invoice', 'name,customer,status,grand_total,outstanding_amount,currency,posting_date,due_date'), frappe('Purchase orders', 'Purchase Order', 'name,supplier,status,grand_total,currency,transaction_date'), frappe('Employees', 'Employee', 'name,employee_name,designation,department,status,company_email,date_of_joining')],
  }),
  tool('Epicor Kinetic', {
    how: 'In Kinetic, open API key maintenance and create a key. Use a user that may read the records.', docs: 'https://www.epicor.com/', fields: [address('https://acme.epicorsaas.com/SaaS100', 'The address of Kinetic, including the instance name.'), text('company', 'Company ID', 'ACME', undefined, { pattern: /^\w+$/, patternHint: 'letters and numbers only' }), apiKey(), ...login], base: server, auth: signedWith((v) => ({ Authorization: `Basic ${base64(`${v.username}:${v.password}`)}`, 'X-API-Key': v.apiKey })),
    lists: ([['Customers', 'Erp.BO.CustomerSvc/Customers', 'CustNum,CustID,Name,City,Country,EMailAddress,PhoneNum'], ['Suppliers', 'Erp.BO.VendorSvc/Vendors', 'VendorNum,VendorID,Name,City,Country,EMailAddress'], ['Parts', 'Erp.BO.PartSvc/Parts', 'PartNum,PartDescription,TypeCode,UnitPrice,InActive'], ['Purchase orders', 'Erp.BO.POSvc/POes', 'PONum,VendorName,OrderDate,TotalOrder,OpenOrder']] as const).map(([label, path, fields]) => list(label, `/api/v2/odata/{company}/${path}?$select=${fields}&$top={size}&$skip=0`, 'value', offset('$skip'), fields)),
  }),
  tool('Coupa', {
    how: 'In Coupa, open Setup, Integrations, OAuth2/OpenID Connect clients and create a Client credentials client with core read scopes.', docs: 'https://compass.coupa.com/', fields: [text('host', 'Coupa address', 'acme.coupahost.com', 'Without https://.', { pattern: /^[a-z0-9-]+\.(coupahost|coupacloud)\.com$/i, patternHint: 'an address such as acme.coupahost.com' }), ...client], base: (v) => `https://${v.host}`, auth: clientToken((v) => `https://${v.host}/oauth2/token`, { scope: 'core.supplier.read core.purchase_order.read core.invoice.read core.requisition.read' }),
    lists: ([['Suppliers', 'suppliers', 'id,name,number,status,primary-contact.email,created-at'], ['Purchase orders', 'purchase_orders', 'id,po-number,status,supplier.name,total,currency.code,created-at'], ['Invoices', 'invoices', 'id,invoice-number,status,supplier.name,total-with-taxes,currency.code,invoice-date'], ['Requisitions', 'requisitions', 'id,status,requested-by.email,total,currency.code,created-at']] as const).map(([label, name, fields]) => list(label, `/api/${name}?limit={size}&offset=0`, '', offset(), fields, { pageSize: 50 })),
  }),
  tool('Precoro', {
    how: 'In Precoro, open Configuration, Integrations, API and create a token.', docs: 'https://help.precoro.com/', fields: [choice('region', 'Region', { 'api.precoro.us': 'United States', 'api.precoro.com': 'Europe' }), email, apiKey('API token')], base: (v) => `https://${v.region}`, auth: signedWith((v) => ({ 'X-AUTH-TOKEN': v.apiKey, email: v.email })),
    lists: ([['Purchase orders', 'purchaseorders', 'idn,name,status,sum,currency,supplier.name,createDate'], ['Invoices', 'invoices', 'idn,status,sum,currency,supplier.name,issueDate,dueDate'], ['Suppliers', 'suppliers', 'id,name,email,phone,enable']] as const).map(([label, name, fields]) => list(label, `/${name}?per_page={size}&page=1`, 'data', page(), fields)),
  }),
];

const zohoBooks = (label: string, name: string, sample: string) => list(label, `/books/v3/${name}?organization_id={organization}&per_page={size}&page=1`, name, page(), sample, { pageSize: 200, more: 'page_context.has_more_page' });
const quickbooks = (label: string, entity: string, sample: string) => list(label, `/v3/company/{realm}/query?query=${encodeURIComponent(`select * from ${entity} orderby Id startposition 1 maxresults 1000`)}&minorversion=75`, `QueryResponse.${entity}`, { kind: 'custom', next: (url, _b, read, count) => {
  if (count < 1000) return null;
  url.searchParams.set('query', `select * from ${entity} orderby Id startposition ${read + 1} maxresults 1000`);
  return url.href;
} }, sample, { omitsEmpty: true });
const xero = (label: string, name: string, sample: string) => list(label, `/api.xro/2.0/${name}?page=1&pageSize={size}`, name, page(), sample, { pageSize: 1000 });
export const ACCOUNTING = [
  tool('TallyPrime', {
    signIn: 'No sign-in, through a MID server', how: ['In TallyPrime, press F1, open Settings, Connectivity, Client/Server configuration. Set "TallyPrime acts as" to Both and turn on ODBC, with port 9000.', 'Keep TallyPrime open with the company loaded, and run a MID server on that computer or one that can reach it.'], docs: 'https://help.tallysolutions.com/integrate-with-tallyprime/',
    fields: [address('http://localhost:9000', 'As seen from the MID server. Use localhost when both run on the same computer.')], base: server, auth: signedWith(() => ({ Accept: '*/*' })), reach: 'mid',
    lists: [
      { ...tally('Ledgers', 'Ledger', 'NAME,GUID,PARENT,OPENINGBALANCE,CLOSINGBALANCE,EMAIL,LEDGERPHONE,LEDGERCONTACT,PARTYGSTIN', 'GUID,PARENT,CLOSINGBALANCE,OPENINGBALANCE,EMAIL,LEDGERPHONE,PARTYGSTIN'), idField: 'GUID' },
      tally('Stock items', 'StockItem', 'NAME,GUID,PARENT,BASEUNITS,CLOSINGBALANCE,CLOSINGVALUE,CLOSINGRATE', 'GUID,PARENT,BASEUNITS,CLOSINGBALANCE,CLOSINGVALUE'),
      tally('Vouchers', 'Voucher', 'GUID,DATE,VOUCHERTYPENAME,VOUCHERNUMBER,PARTYLEDGERNAME,AMOUNT,NARRATION', 'GUID,DATE,VOUCHERTYPENAME,VOUCHERNUMBER,PARTYLEDGERNAME,AMOUNT,NARRATION'),
    ],
  }),
  tool('QuickBooks Online', {
    how: ['In the Intuit developer portal, create an app with the accounting scope and copy its production client ID and secret.', 'Open the OAuth 2.0 Playground there, choose the app, connect your company, and copy the refresh token and the realm ID.'], docs: 'https://developer.intuit.com/app/developer/qbo/docs/develop/authentication-and-authorization/oauth-2.0-playground', fields: [...refreshFields, text('realm', 'Company ID (realm ID)', '1234567890', undefined, { pattern: /^\d+$/, patternHint: 'numbers only' })],
    base: 'https://quickbooks.api.intuit.com', auth: refresh('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', true),
    lists: [quickbooks('Customers', 'Customer', 'Id,DisplayName,CompanyName,PrimaryEmailAddr.Address,PrimaryPhone.FreeFormNumber,Balance,Active,MetaData.CreateTime'), quickbooks('Invoices', 'Invoice', 'Id,DocNumber,CustomerRef.name,TotalAmt,Balance,CurrencyRef.value,TxnDate,DueDate'), quickbooks('Suppliers', 'Vendor', 'Id,DisplayName,CompanyName,PrimaryEmailAddr.Address,Balance,Active'), quickbooks('Bills', 'Bill', 'Id,DocNumber,VendorRef.name,TotalAmt,Balance,TxnDate,DueDate'), quickbooks('Items', 'Item', 'Id,Name,Type,UnitPrice,QtyOnHand,Active')],
  }),
  tool('Xero', {
    how: 'In the Xero developer portal, create a Custom connection with read scopes for contacts, transactions and settings, let your organisation approve it, and copy its client ID and secret.', docs: 'https://developer.xero.com/documentation/guides/oauth2/custom-connections/', fields: client, base: 'https://api.xero.com', auth: clientHeaderToken('https://identity.xero.com/connect/token', { scope: 'accounting.contacts.read accounting.transactions.read accounting.settings.read' }),
    lists: [xero('Contacts', 'Contacts', 'ContactID,Name,FirstName,LastName,EmailAddress,ContactStatus,IsSupplier,IsCustomer,UpdatedDateUTC'), xero('Invoices and bills', 'Invoices', 'InvoiceID,InvoiceNumber,Type,Status,Contact.Name,Total,AmountDue,CurrencyCode,DateString,DueDateString'), xero('Payments', 'Payments', 'PaymentID,Amount,Status,PaymentType,Invoice.InvoiceNumber,Date'), list('Accounts', '/api.xro/2.0/Accounts', 'Accounts', none, 'AccountID,Code,Name,Type,Status,Class')],
  }),
  zohoTool('Zoho Books', 'ZohoBooks.fullaccess.READ', (v) => `https://www.zohoapis.${v.region}`, [
    zohoBooks('Contacts', 'contacts', 'contact_id,contact_name,company_name,contact_type,email,phone,status,outstanding_receivable_amount,created_time'), zohoBooks('Invoices', 'invoices', 'invoice_id,invoice_number,customer_name,status,total,balance,currency_code,date,due_date'), zohoBooks('Bills', 'bills', 'bill_id,bill_number,vendor_name,status,total,balance,date,due_date'), zohoBooks('Items', 'items', 'item_id,name,sku,rate,status,description,stock_on_hand'), zohoBooks('Expenses', 'expenses', 'expense_id,date,account_name,vendor_name,total,status,description'),
  ], { fields: [...zohoTool('x', '', () => '', []).fields, text('organization', 'Organization ID', '60000000000', 'Under Settings, Organization profile.', { pattern: /^\d+$/, patternHint: 'numbers only' })] }),
  tool('Ramp', {
    how: 'In Ramp, open Company, Developer API, create an app with the client credentials grant and read scopes for transactions, users, cards and bills.', docs: 'https://docs.ramp.com/developer-api/v1/authorization', fields: client, base: 'https://api.ramp.com', auth: clientHeaderToken('https://api.ramp.com/developer/v1/token', { scope: 'transactions:read users:read cards:read bills:read' }),
    lists: ([['Transactions', 'transactions', 'id,merchant_name,amount,currency_code,state,card_holder.first_name,card_holder.last_name,card_holder.department_name,user_transaction_time'], ['Users', 'users', 'id,first_name,last_name,email,role,status'], ['Cards', 'cards', 'id,display_name,last_four,state,cardholder_name,created_at'], ['Bills', 'bills', 'id,invoice_number,vendor.name,amount.amount,status,issued_at,due_at']] as const).map(([label, name, fields]) => list(label, `/developer/v1/${name}?page_size={size}`, 'data', link('page.next'), fields)),
  }),
  tool('Brex', {
    how: 'In Brex, open Developer, Settings and create a user token with read access.', docs: 'https://developer.brex.com/docs/authentication/', fields: [apiKey('User token')], base: 'https://platform.brexapis.com', auth: bearer(),
    lists: ([['Card transactions', 'v2/transactions/card/primary', 'id,description,amount.amount,amount.currency,type,posted_at_date,initiated_at_date'], ['Users', 'v2/users', 'id,first_name,last_name,email,status'], ['Vendors', 'v1/vendors', 'id,company_name,email,phone'], ['Expenses', 'v1/expenses/card', 'id,memo,status,category,original_amount.amount,updated_at']] as const).map(([label, path, fields]) => list(label, `/${path}?limit={size}`, 'items', token('next_cursor', 'cursor'), fields)),
  }),
  zohoTool('Zoho Expense', 'ZohoExpense.fullaccess.READ', (v) => `https://www.zohoapis.${v.region}`, [
    ...([['Expense reports', 'expensereports', 'expense_reports', 'report_id,report_number,report_name,status,total,currency_code,submitted_by,start_date,end_date'], ['Users', 'users', 'users', 'user_id,name,email,status,user_role'], ['Trips', 'trips', 'trips', 'trip_id,trip_number,status,user_name,created_time']] as const).map(([label, name, items, fields]) => list(label, `/expense/v1/${name}?per_page={size}&page=1`, items, page(), fields, { pageSize: 200, more: 'page_context.has_more_page', headers: (v) => ({ 'X-com-zoho-expense-organizationid': v.organization }) })),
  ], { fields: [...zohoTool('x', '', () => '', []).fields, text('organization', 'Organization ID', '60000000000', undefined, { pattern: /^\d+$/, patternHint: 'numbers only' })] }),
  tool('Avalara', {
    how: 'In Avalara, open Settings, License and API keys and generate a licence key.', docs: 'https://developer.avalara.com/', fields: [text('account', 'Account number'), hidden('licence', 'Licence key'), text('company', 'Company ID', '123456', 'Only needed to bring in transactions and customers.', { optional: true, pattern: /^\d+$/, patternHint: 'numbers only' })], base: 'https://rest.avatax.com', auth: basic('account', 'licence'),
    lists: [list('Companies', '/api/v2/companies?$top={size}&$skip=0', 'value', offset('$skip'), 'id,companyCode,name,isActive,taxpayerIdNumber,createdDate'), list('Customers', '/api/v2/companies/{company}/customers?$top={size}&$skip=0', 'value', offset('$skip'), 'id,customerCode,name,emailAddress,phoneNumber,city,country,createdDate')],
  }),
  tool('Anaplan', {
    how: 'In Anaplan, create a user for Topsqill that may sign in with a user name and password and has read access to the workspaces.', docs: 'https://anaplanauthentication.docs.apiary.io/', fields: login, base: 'https://api.anaplan.com', auth: clientToken('https://auth.anaplan.com/token/authenticate', () => ({}), { json: true, headers: (v) => ({ Authorization: `Basic ${base64(`${v.username}:${v.password}`)}` }), at: 'tokenInfo.tokenValue', send: (value) => ({ Authorization: `AnaplanAuthToken ${value}` }) }),
    lists: [list('Models', '/2/0/models?limit={size}&offset=0', 'models', offset(), 'id,name,activeState,currentWorkspaceName,lastModified', { omitsEmpty: true }), list('Workspaces', '/2/0/workspaces?limit={size}&offset=0', 'workspaces', offset(), 'id,name,active,sizeAllowance', { omitsEmpty: true }), list('Users', '/2/0/users?limit={size}&offset=0', 'users', offset(), 'id,email,firstName,lastName,active,lastLoginDate', { omitsEmpty: true })],
  }),
];

const stripe = (label: string, name: string, sample: string) => list(label, `/v1/${name}?limit={size}`, 'data', last('starting_after'), sample, { more: 'has_more' });
const goCardless = (label: string, name: string, sample: string) => list(label, `/${name}?limit={size}`, name, token('meta.cursors.after', 'after'), sample, { pageSize: 500 });
const paddle = (label: string, name: string, sample: string) => list(label, `/${name}?per_page={size}`, 'data', link('meta.pagination.next'), sample, { more: 'meta.pagination.has_more' });
export const PAYMENTS = [
  tool('Stripe', {
    how: 'In Stripe, open Developers, API keys and create a restricted key with read access to the records you need.', docs: 'https://docs.stripe.com/keys', fields: [apiKey('Restricted key')], base: 'https://api.stripe.com', auth: bearer(),
    lists: [stripe('Charges', 'charges', 'id,amount,currency,status,paid,refunded,customer,description,billing_details.email,receipt_url,created'), stripe('Customers', 'customers', 'id,name,email,phone,currency,balance,delinquent,created'), stripe('Invoices', 'invoices', 'id,number,customer_name,customer_email,status,total,amount_due,currency,due_date,created'), stripe('Subscriptions', 'subscriptions', 'id,customer,status,currency,start_date,cancel_at,created'), stripe('Refunds', 'refunds', 'id,amount,currency,charge,reason,status,created'), stripe('Payouts', 'payouts', 'id,amount,currency,status,arrival_date,created')],
  }),
  tool('Razorpay', {
    how: 'In the Razorpay dashboard, open Account & settings, API keys and generate a key.', docs: 'https://razorpay.com/docs/api/authentication/', fields: [text('keyId', 'Key ID', 'rzp_live_...'), hidden('keySecret', 'Key secret')], base: 'https://api.razorpay.com', auth: basic('keyId', 'keySecret'),
    lists: ([['Payments', 'payments', 'id,amount,currency,status,method,email,contact,order_id,description,created_at'], ['Orders', 'orders', 'id,amount,currency,status,receipt,attempts,created_at'], ['Refunds', 'refunds', 'id,amount,currency,payment_id,status,created_at'], ['Invoices', 'invoices', 'id,customer_details.name,customer_details.email,amount,currency,status,short_url,created_at'], ['Customers', 'customers', 'id,name,email,contact,gstin,created_at'], ['Settlements', 'settlements', 'id,amount,status,fees,tax,utr,created_at']] as const).map(([label, name, fields]) => list(label, `/v1/${name}?count={size}&skip=0`, 'items', offset('skip'), fields)),
  }),
  tool('PayPal', {
    how: 'In the PayPal developer dashboard, open Apps & credentials, Live, create an app and turn on Transaction search.', docs: 'https://developer.paypal.com/api/rest/', fields: client, base: 'https://api-m.paypal.com', auth: clientHeaderToken('https://api-m.paypal.com/v1/oauth2/token'),
    lists: [list('Transactions', '/v1/reporting/transactions?start_date={ago30}&end_date={now}&fields=transaction_info,payer_info&page_size={size}&page=1', 'transaction_details', page(), 'transaction_info.transaction_id,transaction_info.transaction_amount.value,transaction_info.transaction_amount.currency_code,transaction_info.transaction_status,payer_info.email_address,payer_info.payer_name.alternate_full_name,transaction_info.transaction_initiation_date', { pageSize: 500, note: 'The last 30 days are read.' }), list('Invoices', '/v2/invoicing/invoices?page_size={size}&page=1&total_required=true', 'items', page(), 'id,detail.invoice_number,status,amount.value,amount.currency_code,detail.invoice_date', { omitsEmpty: true })],
  }),
  tool('Adyen', {
    how: 'In the Adyen Customer Area, open Developers, API credentials and create a credential with the Management API read roles.', docs: 'https://docs.adyen.com/development-resources/api-credentials/', fields: [choice('host', 'Environment', { 'management-live.adyen.com': 'Live', 'management-test.adyen.com': 'Test' }), apiKey()], base: (v) => `https://${v.host}`, auth: header('X-API-Key'), omit: ['_links'],
    lists: [list('Merchant accounts', '/v3/merchants?pageSize={size}&pageNumber=1', 'data', page('pageNumber'), 'id,name,companyId,status,captureDelay', { more: '_links.next' }), list('Stores', '/v3/stores?pageSize={size}&pageNumber=1', 'data', page('pageNumber'), 'id,reference,description,merchantId,status,phoneNumber,address.city', { more: '_links.next' }), list('Terminals', '/v3/terminals?pageSize={size}&pageNumber=1', 'data', page('pageNumber'), 'id,model,serialNumber,firmwareVersion,assignment.status,lastActivityAt', { more: '_links.next' })],
  }),
  tool('Square', {
    how: 'In the Square developer dashboard, create an application and copy its production access token.', docs: 'https://developer.squareup.com/docs/build-basics/access-tokens', fields: [apiKey('Access token')], base: 'https://connect.squareup.com', auth: bearer(),
    lists: [list('Payments', '/v2/payments?limit={size}', 'payments', token('cursor', 'cursor'), 'id,status,source_type,amount_money.amount,amount_money.currency,buyer_email_address,order_id,receipt_url,created_at', { omitsEmpty: true }), list('Customers', '/v2/customers?limit={size}', 'customers', token('cursor', 'cursor'), 'id,given_name,family_name,email_address,phone_number,company_name,created_at', { omitsEmpty: true }), list('Items', '/v2/catalog/list?types=ITEM', 'objects', token('cursor', 'cursor'), 'id,item_data.name,item_data.description,updated_at,is_deleted', { omitsEmpty: true }), list('Locations', '/v2/locations', 'locations', none, 'id,name,address.locality,country,currency,status,phone_number', { omitsEmpty: true })],
  }),
  tool('Instamojo', {
    how: 'In Instamojo, open API & plugins, and create a client ID and secret.', docs: 'https://docs.instamojo.com/', fields: client, base: 'https://api.instamojo.com', auth: clientToken('https://api.instamojo.com/oauth2/token/'),
    lists: [list('Payments', '/v2/payments/?limit={size}&page=1', 'payments', link('next'), 'id,title,status,amount,currency,name,email,phone,created_at'), list('Payment requests', '/v2/payment_requests/?limit={size}&page=1', 'payment_requests', link('next'), 'id,purpose,amount,status,buyer_name,email,phone,created_at')],
  }),
  tool('Mollie', {
    how: 'In Mollie, open Developers, API keys and copy the live key.', docs: 'https://docs.mollie.com/reference/authentication', fields: [apiKey()], base: 'https://api.mollie.com', auth: bearer(), omit: ['_links'],
    lists: ([['Payments', 'payments', 'id,description,status,amount.value,amount.currency,method,createdAt,paidAt'], ['Customers', 'customers', 'id,name,email,createdAt'], ['Subscriptions', 'subscriptions', 'id,description,status,amount.value,amount.currency,interval,startDate']] as const).map(([label, name, fields]) => list(label, `/v2/${name}?limit={size}`, `_embedded.${name}`, link('_links.next.href'), fields, { pageSize: 250 })),
  }),
  tool('GoCardless', {
    how: 'In GoCardless, open Developers, Create, Access token and choose read-only.', docs: 'https://developer.gocardless.com/getting-started/api/making-your-first-request/', fields: [apiKey('Access token')], base: 'https://api.gocardless.com', auth: bearer('apiKey', { 'GoCardless-Version': '2015-07-06' }),
    lists: [goCardless('Payments', 'payments', 'id,amount,currency,status,description,charge_date,reference,created_at'), goCardless('Customers', 'customers', 'id,given_name,family_name,company_name,email,phone_number,city,created_at'), goCardless('Mandates', 'mandates', 'id,reference,scheme,status,next_possible_charge_date,created_at')],
  }),
  tool('Klarna', {
    how: 'In the Klarna merchant portal, open Settings, API credentials and generate credentials.', docs: 'https://docs.klarna.com/', fields: [choice('region', 'Region', { 'api.klarna.com': 'Europe', 'api-na.klarna.com': 'North America', 'api-oc.klarna.com': 'Oceania' }), ...login], base: (v) => `https://${v.region}`, auth: basic(),
    lists: [list('Payouts', '/settlements/v1/payouts?size={size}&offset=0', 'payouts', offset(), 'payment_reference,payout_date,currency_code,totals.settlement_amount,totals.sale_amount,totals.fee_amount'), list('Transactions', '/settlements/v1/transactions?size={size}&offset=0', 'transactions', offset(), 'capture_id,order_id,type,amount,currency_code,sale_date,capture_date,merchant_reference1')],
  }),
  tool('Mercado Pago', {
    how: 'In Mercado Pago, open Your integrations, create an application and copy its production access token.', docs: 'https://www.mercadopago.com/developers/en/docs', fields: [apiKey('Access token')], base: 'https://api.mercadopago.com', auth: bearer(),
    lists: [list('Payments', '/v1/payments/search?sort=date_created&criteria=desc&limit={size}&offset=0', 'results', offset(), 'id,description,status,transaction_amount,currency_id,payment_method_id,payer.email,date_created,date_approved'), list('Customers', '/v1/customers/search?limit={size}&offset=0', 'results', offset(), 'id,email,first_name,last_name,date_created')],
  }),
  tool('Paystack', {
    how: 'In Paystack, open Settings, API keys & webhooks and copy the secret key.', docs: 'https://paystack.com/docs/api/authentication/', fields: [apiKey('Secret key')], base: 'https://api.paystack.co', auth: bearer(),
    lists: ([['Transactions', 'transaction', 'id,reference,amount,currency,status,channel,customer.email,paid_at,created_at'], ['Customers', 'customer', 'id,customer_code,first_name,last_name,email,phone,createdAt'], ['Refunds', 'refund', 'id,amount,currency,transaction,status,createdAt']] as const).map(([label, name, fields]) => list(label, `/${name}?perPage={size}&page=1`, 'data', page(), fields)),
  }),
  tool('Flutterwave', {
    how: 'In Flutterwave, open Settings, API keys and copy the version 3 secret key.', docs: 'https://developer.flutterwave.com/v3.0/docs/authentication', fields: [apiKey('Secret key')], base: 'https://api.flutterwave.com', auth: bearer(),
    lists: [list('Transactions', '/v3/transactions?page=1', 'data', page(), 'id,tx_ref,flw_ref,amount,currency,status,payment_type,customer.name,customer.email,created_at'), list('Transfers', '/v3/transfers?page=1', 'data', page(), 'id,reference,full_name,bank_name,amount,currency,status,created_at')],
  }),
  tool('Wise', {
    how: 'In Wise, open Settings, API tokens and add a read-only token. The profile ID is the number in the address of your business.', docs: 'https://docs.wise.com/api-docs/features/authentication-access', fields: [apiKey('API token'), text('profile', 'Profile ID', '12345678', undefined, { pattern: /^\d+$/, patternHint: 'numbers only' })], base: 'https://api.wise.com', auth: bearer(),
    lists: [list('Transfers', '/v1/transfers?profile={profile}&limit={size}&offset=0', '', offset(), 'id,reference,status,sourceValue,sourceCurrency,targetValue,targetCurrency,rate,created'), list('Balances', '/v4/profiles/{profile}/balances?types=STANDARD', '', none, 'id,currency,amount.value,type,creationTime')],
  }),
  tool('Chargebee', {
    how: 'In Chargebee, open Settings, Configure Chargebee, API keys and create a read-only key.', docs: 'https://apidocs.chargebee.com/docs/api/auth', fields: [site('.chargebee.com'), apiKey()], base: (v) => `https://${v.site}.chargebee.com`, auth: keyAsUser(),
    lists: ([['Customers', 'customers', 'customer', 'id,first_name,last_name,email,company,phone,net_term_days,created_at'], ['Subscriptions', 'subscriptions', 'subscription', 'id,customer_id,status,currency_code,mrr,current_term_start,current_term_end,created_at'], ['Invoices', 'invoices', 'invoice', 'id,customer_id,status,total,amount_due,currency_code,date,due_date']] as const).map(([label, name, wrap, fields]) => list(label, `/api/v2/${name}?limit={size}`, 'list', token('next_offset', 'offset'), fields, { shape: (row) => row[wrap] as Row })),
  }),
  tool('Recurly', {
    how: 'In Recurly, open Integrations, API credentials and add a read-only private key.', docs: 'https://recurly.com/developers/api/', fields: [choice('region', 'Region', { 'v3.recurly.com': 'United States', 'v3.eu.recurly.com': 'Europe' }), apiKey('Private API key')], base: (v) => `https://${v.region}`, auth: signedWith((v) => ({ Authorization: `Basic ${base64(`${v.apiKey}:`)}`, Accept: 'application/vnd.recurly.v2021-02-25+json' })),
    lists: ([['Accounts', 'accounts', 'id,code,email,first_name,last_name,company,state,created_at'], ['Subscriptions', 'subscriptions', 'id,account.email,plan.name,state,unit_amount,currency,current_period_ends_at,created_at'], ['Invoices', 'invoices', 'id,number,account.email,state,total,balance,currency,due_at,created_at']] as const).map(([label, name, fields]) => list(label, `/${name}?limit={size}`, 'data', link('next'), fields, { more: 'has_more', pageSize: 200 })),
  }),
  tool('Zuora', {
    how: 'In Zuora, open Administration, Manage users and create an OAuth client for an API user.', docs: 'https://developer.zuora.com/', fields: [choice('host', 'Data centre', { 'rest.zuora.com': 'US 1', 'rest.na.zuora.com': 'US 2', 'rest.eu.zuora.com': 'Europe', 'rest.ap.zuora.com': 'Asia Pacific' }), ...client], base: (v) => `https://${v.host}`, auth: clientToken((v) => `https://${v.host}/oauth/token`),
    lists: ([['Accounts', 'accounts', 'id,accountNumber,name,status,balance,currency,createdDate'], ['Subscriptions', 'subscriptions', 'id,subscriptionNumber,name,status,termStartDate,termEndDate,createdDate'], ['Invoices', 'invoices', 'id,invoiceNumber,status,amount,balance,invoiceDate,dueDate']] as const).map(([label, name, fields]) => list(label, `/object-query/${name}?pageSize={size}`, 'data', token('nextPage', 'cursor'), fields, { pageSize: 99 })),
  }),
  tool('Paddle', {
    how: 'In Paddle, open Developer tools, Authentication and create an API key with read permissions.', docs: 'https://developer.paddle.com/api-reference/about/authentication', fields: [apiKey()], base: 'https://api.paddle.com', auth: bearer(),
    lists: [paddle('Transactions', 'transactions', 'id,status,customer_id,currency_code,details.totals.grand_total,invoice_number,billed_at,created_at'), paddle('Customers', 'customers', 'id,name,email,status,locale,created_at'), paddle('Subscriptions', 'subscriptions', 'id,status,customer_id,currency_code,next_billed_at,started_at,created_at'), paddle('Products', 'products', 'id,name,description,status,tax_category,created_at')],
  }),
];

const driveItem = 'id,name,size,webUrl,createdDateTime,lastModifiedDateTime,createdBy.user.displayName,lastModifiedBy.user.displayName';
const listFields = part('list', 'List ID or name', 'Contracts');
export const DOCUMENTS = [
  graphTool('SharePoint', 'Sites.Read.All', [
    list('List items', '/v1.0/sites/{host}:/{path}:/lists/{list}/items?expand=fields&$top={size}', 'value', link('@odata.nextLink'), 'id,Title,Status,Created,Modified,webUrl', { unwrap: 'fields', pageSize: 200, access: 'The application permission Sites.Read.All, with admin consent.' }),
    list('Files in Documents', '/v1.0/sites/{host}:/{path}:/drive/root/children?$top={size}', 'value', link('@odata.nextLink'), driveItem, { pageSize: 200, access: 'The application permission Sites.Read.All, with admin consent.', note: 'Files in the top folder are listed.' }),
    list('Sites', '/v1.0/sites?search=*&$top={size}', 'value', link('@odata.nextLink'), 'id,displayName,name,description,webUrl,createdDateTime', { access: 'The application permission Sites.Read.All, with admin consent.' }),
  ], {
    fields: [...MICROSOFT_FIELDS, text('host', 'SharePoint address', 'acme.sharepoint.com', undefined, { pattern: /^[a-z0-9-]+\.sharepoint\.com$/i, patternHint: 'an address such as acme.sharepoint.com' }), text('path', 'Site', 'sites/IT', 'The part after sharepoint.com/ in the address of the site.', { pattern: /^(sites|teams)\/[\w.-]+$/i, patternHint: 'a site such as sites/IT' }), listFields],
    resolve: (entry, v) => ({ ...entry, path: entry.path.replace('{path}', v.path) }),
  }),
  graphTool('OneDrive', 'Files.Read.All', [list('Files', '/v1.0/users/{owner}/drive/root/children?$top={size}', 'value', link('@odata.nextLink'), driveItem, { pageSize: 200, access: 'The application permission Files.Read.All, with admin consent.', note: 'Files in the top folder are listed.' })], { fields: [...MICROSOFT_FIELDS, { ...email, key: 'owner', label: 'Owner', help: 'The email address of the person whose files are listed.' }] }),
  tool('Google Drive', {
    signIn: 'Service account', how: googleSteps('Google Drive API', 'In Google Drive, share the folders with the service account\'s email address as a Viewer.'), docs: 'https://developers.google.com/workspace/drive/api/guides/about-sdk', fields: [googleKey], base: 'https://www.googleapis.com', auth: google('drive.metadata.readonly'),
    lists: [list('Files', '/drive/v3/files?pageSize={size}&supportsAllDrives=true&includeItemsFromAllDrives=true&q=trashed%3Dfalse&fields=nextPageToken,files(id,name,mimeType,size,webViewLink,createdTime,modifiedTime,owners(displayName,emailAddress))', 'files', token('nextPageToken', 'pageToken'), 'id,name,mimeType,size,webViewLink,createdTime,modifiedTime', { pageSize: 1000 })],
  }),
  tool('Box', {
    how: 'In the Box developer console, create a Custom app with server authentication (client credentials), let an administrator authorise it, and share the folders with its service account.', docs: 'https://developer.box.com/guides/authentication/client-credentials/', fields: [...client, text('enterprise', 'Enterprise ID', '123456', undefined, { pattern: /^\d+$/, patternHint: 'numbers only' }), text('folder', 'Folder ID', '0', 'The number in the address of the folder. 0 is the top folder.', { pattern: /^\d+$/, patternHint: 'numbers only' })], base: 'https://api.box.com', auth: clientToken('https://api.box.com/oauth2/token', (v) => ({ grant_type: 'client_credentials', client_id: v.clientId, client_secret: v.clientSecret, box_subject_type: 'enterprise', box_subject_id: v.enterprise })),
    lists: [list('Files in one folder', '/2.0/folders/{folder}/items?limit={size}&offset=0&fields=id,type,name,size,description,created_at,modified_at,owned_by', 'entries', offset(), 'id,type,name,size,description,created_at,modified_at,owned_by.name', { pageSize: 1000 }), list('Users', '/2.0/users?limit={size}&offset=0', 'entries', offset(), 'id,name,login,status,job_title,space_used,created_at', { pageSize: 1000, access: 'The "Manage users" scope on the app.' })],
  }),
  tool('Dropbox', {
    how: ['In the Dropbox App Console, create an app with the files.metadata.read permission.', 'Get a refresh token for it with an authorization code and token_access_type=offline.'], docs: 'https://developers.dropbox.com/oauth-guide', fields: [text('clientId', 'App key'), hidden('clientSecret', 'App secret'), hidden('refreshToken', 'Refresh token')], base: 'https://api.dropboxapi.com', auth: refresh('https://api.dropboxapi.com/oauth2/token'),
    lists: [list('Files', '/2/files/list_folder', 'entries', inBody('cursor', '/2/files/list_folder/continue'), 'id,name,path_display,size,client_modified,server_modified', { more: 'has_more', pageSize: 1000, body: (_v, p) => (p.cursor ? { cursor: p.cursor } : { path: '', recursive: true, limit: p.size }) })],
  }),
  tool('Egnyte', {
    how: 'Register a key at developers.egnyte.com, and use an Egnyte user that may read the folders.', docs: 'https://developers.egnyte.com/docs/read/Getting_Started', fields: [site('.egnyte.com'), text('clientId', 'API key'), hidden('clientSecret', 'API secret'), ...login], base: (v) => `https://${v.site}.egnyte.com`, auth: clientToken((v) => `https://${v.site}.egnyte.com/puboauth/token`, (v) => ({ grant_type: 'password', client_id: v.clientId, client_secret: v.clientSecret, username: v.username, password: v.password })),
    lists: [list('Files in Shared', '/pubapi/v1/fs/Shared?list_content=true&count={size}&offset=0', 'files', offset(), 'entry_id,name,path,size,uploaded_by,last_modified', { omitsEmpty: true }), list('Users', '/pubapi/v2/users?count={size}&startIndex=1', 'resources', { kind: 'custom', next: (url, _b, read) => { url.searchParams.set('startIndex', String(read + 1)); return url.href; } }, 'id,userName,email,name.givenName,name.familyName,active,userType')],
  }),
  tool('Confluence', {
    how: ['Sign in to Atlassian as the account Topsqill should read as.', 'Open id.atlassian.com, then Security, then API tokens, and create an API token.'], docs: 'https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/', fields: [site('.atlassian.net'), email, hidden('apiToken', 'API token')], base: (v) => `https://${v.site}.atlassian.net`, auth: basic('email', 'apiToken'), checkPath: '/wiki/rest/api/user/current', omit: ['_links'],
    lists: ([['Pages', 'pages', 'id,title,status,spaceId,authorId,createdAt,version.createdAt'], ['Spaces', 'spaces', 'id,key,name,type,status,createdAt'], ['Blog posts', 'blogposts', 'id,title,status,spaceId,authorId,createdAt']] as const).map(([label, name, fields]) => list(label, `/wiki/api/v2/${name}?limit={size}`, 'results', link('_links.next'), fields, { pageSize: 250 })),
  }),
  tool('Nextcloud', {
    how: 'In Nextcloud, open Settings, Security and create an app password. An administrator is needed to list users.', docs: 'https://docs.nextcloud.com/server/latest/developer_manual/client_apis/OCS/ocs-api-overview.html', fields: [address('https://cloud.company.com', addressOf('Nextcloud')), login[0], hidden('password', 'App password')], base: server, auth: signedWith((v) => ({ Authorization: `Basic ${base64(`${v.username}:${v.password}`)}`, 'OCS-APIRequest': 'true' })),
    lists: [list('Shares', '/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', 'ocs.data', none, 'id,path,share_type,share_with_displayname,displayname_owner,permissions,stime,url'), list('Users', '/ocs/v2.php/cloud/users/details?format=json&limit={size}&offset=0', 'ocs.data.users', offset(), 'id,display-name,email,enabled,lastLogin', { rows: (body) => Object.values((body as { ocs?: { data?: { users?: Record<string, Row> } } }).ocs?.data?.users || {}) })],
  }),
  tool('Docusign', {
    how: ['In Docusign, open Admin, Apps and keys, create an app and add an RSA key pair. Copy the private key.', 'Copy the integration key, your user ID and the API account ID from the same page.', 'Give consent once by opening https://account.docusign.com/oauth/auth?response_type=code&scope=signature%20impersonation&client_id=YOUR_KEY&redirect_uri=YOUR_REDIRECT.'], docs: 'https://developers.docusign.com/platform/auth/jwt-grant/', signIn: 'Integration key and private key',
    fields: [text('host', 'Account address', 'in.docusign.net', 'The "Account base URI", without https://.', { pattern: /^[a-z0-9]+\.docusign\.net$/i, patternHint: 'an address such as in.docusign.net' }), part('account', 'API account ID', '00000000-0000-0000-0000-000000000000'), text('clientId', 'Integration key'), text('user', 'User ID'), hidden('privateKey', 'Private key', 'From BEGIN to END.', { multiline: true })], base: (v) => `https://${v.host}`,
    auth: clientToken('https://account.docusign.com/oauth/token', (v) => { const now = Math.floor(Date.now() / 1000); return { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedToken({ iss: v.clientId, sub: v.user, aud: 'account.docusign.com', iat: now, exp: now + 3600, scope: 'signature impersonation' }, v.privateKey) }; }),
    lists: [list('Envelopes', '/restapi/v2.1/accounts/{account}/envelopes?from_date={ago365}&count={size}&start_position=0&include=recipients', 'envelopes', offset('start_position'), 'envelopeId,emailSubject,status,sender.userName,sender.email,createdDateTime,sentDateTime,completedDateTime,expireDateTime', { omitsEmpty: true, note: 'The last 365 days are read.' }), list('Templates', '/restapi/v2.1/accounts/{account}/templates?count={size}&start_position=0', 'envelopeTemplates', offset('start_position'), 'templateId,name,description,owner.userName,created,lastModified', { omitsEmpty: true })],
  }),
  tool('Adobe Acrobat Sign', {
    how: 'In Acrobat Sign, open Account, Personal preferences, Access tokens and create an integration key with agreement_read and user_read. Your shard is the part after secure. in the address.', docs: 'https://developer.adobe.com/document-services/docs/apis/', fields: [choice('shard', 'Shard', { na1: 'na1', na2: 'na2', na3: 'na3', na4: 'na4', eu1: 'eu1', eu2: 'eu2', in1: 'in1', jp1: 'jp1', au1: 'au1' }), apiKey('Integration key')], base: (v) => `https://api.${v.shard}.adobesign.com`, auth: bearer(),
    lists: [list('Agreements', '/api/rest/v6/agreements?pageSize={size}', 'userAgreementList', token('page.nextCursor', 'cursor'), 'id,name,status,type,displayDate,esign'), list('Users', '/api/rest/v6/users?pageSize={size}', 'userInfoList', token('page.nextCursor', 'cursor'), 'id,email,firstName,lastName,company,isAccountAdmin')],
  }),
  zohoTool('Zoho Sign', 'ZohoSign.documents.READ', (v) => `https://sign.zoho.${v.region}`, [list('Documents', `/api/v1/requests?data=${encodeURIComponent('{"page_context":{"row_count":100,"start_index":1,"sort_column":"created_time","sort_order":"DESC"}}')}`, 'requests', { kind: 'custom', next: (url, body, read) => {
    if (!(body as { page_context?: { has_more_rows?: boolean } }).page_context?.has_more_rows) return null;
    url.searchParams.set('data', JSON.stringify({ page_context: { row_count: 100, start_index: read + 1, sort_column: 'created_time', sort_order: 'DESC' } }));
    return url.href;
  } }, 'request_id,request_name,request_status,owner_email,sign_percentage,created_time,expire_by')]),
  tool('PandaDoc', {
    how: 'In PandaDoc, open Settings, Integrations, API and create a production key.', docs: 'https://developers.pandadoc.com/reference/api-key-authentication-process', fields: [apiKey()], base: 'https://api.pandadoc.com', auth: header('Authorization', 'apiKey', 'API-Key '),
    lists: [list('Documents', '/public/v1/documents?count={size}&page=1', 'results', page(), 'id,name,status,date_created,date_modified,date_completed,expiration_date'), list('Templates', '/public/v1/templates?count={size}&page=1', 'results', page(), 'id,name,date_created,date_modified,version'), list('Contacts', '/public/v1/contacts', 'results', none, 'id,first_name,last_name,email,company,phone,job_title')],
  }),
  tool('Ironclad', {
    how: 'In Ironclad, open Company settings, API and create a bearer token or an OAuth app with read scopes.', docs: 'https://developer.ironcladapp.com/reference/getting-started-api', fields: [choice('host', 'Address', { 'ironcladapp.com': 'ironcladapp.com', 'eu1.ironcladapp.com': 'eu1.ironcladapp.com' }), apiKey('Access token')], base: (v) => `https://${v.host}`, auth: bearer(),
    lists: [list('Contracts', '/public/api/v1/records?pageSize={size}&page=0', 'list', page('page', 0), 'id,ironcladId,name,type,lastUpdated,properties.counterpartyName.value,properties.agreementDate.value'), list('Workflows', '/public/api/v1/workflows?perPage={size}&page=0', 'list', page('page', 0), 'id,title,template,step,status,created,lastUpdated')],
  }),
];

/** Turns rows of plain values into records, with the first row as names. */
const tableRows = (values: unknown): Row[] => {
  const [head = [], ...rows] = (Array.isArray(values) ? values : []) as unknown[][];
  return rows.map((row, i) => ({ row_number: i + 2, ...Object.fromEntries(head.map((name, at) => [String(name || `Column ${at + 1}`), row[at] ?? null])) })).filter((row) => Object.entries(row).filter(([key, value]) => key !== 'row_number' && value != null && String(value) !== '').length > 1);
};
const query = (v: Values): string => {
  if (!/^\s*(select|with)\b/i.test(v.query) || /;\s*\S/.test(v.query)) throw new BadRequestException('The query must be a single SELECT.');
  return v.query.replace(/;\s*$/, '');
};
const queryField = text('query', 'Query', 'SELECT id, name, status FROM customers', 'A single SELECT with a column named id, so that records can be told apart.', { multiline: true });
const queryList = (path: string, more: Partial<ToolList>) => list('Query results', path, '', none, 'id,name,status,amount,created_at', { access: 'Read access to the tables in the query.', ...more });
export const DATA = [
  tool('Google Sheets', {
    signIn: 'Service account', how: googleSteps('Google Sheets API', 'Share the spreadsheet with the service account\'s email address as a Viewer.'), docs: 'https://developers.google.com/workspace/sheets/api/guides/concepts', fields: [googleKey, part('spreadsheet', 'Spreadsheet ID', '1AbC...', 'The long part between /d/ and /edit in the address.'), text('sheet', 'Sheet name', 'Sheet1')], base: 'https://sheets.googleapis.com', auth: google('spreadsheets.readonly'),
    lists: [list('Rows', '/v4/spreadsheets/{spreadsheet}/values/{sheet}', '', none, 'row_number,Name,Email,Status,Date', { rows: (body) => tableRows((body as { values?: unknown }).values), note: 'The first row must hold the column names.' })],
  }),
  graphTool('Microsoft Excel', 'Files.Read.All', [list('Rows', '/v1.0/users/{owner}/drive/root:/{file}:/workbook/worksheets/{sheet}/usedRange(valuesOnly=true)?$select=text', '', none, 'row_number,Name,Email,Status,Date', { rows: (body) => tableRows((body as { text?: unknown }).text), access: 'The application permission Files.Read.All, with admin consent.', note: 'The first row must hold the column names.' })], {
    fields: [...MICROSOFT_FIELDS, { ...email, key: 'owner', label: 'Owner', help: 'The email address of the person whose OneDrive holds the workbook.' }, text('file', 'File', 'Reports/Assets.xlsx', 'The folder and name in OneDrive.', { pattern: /^[^?#%:\\]+\.xls[xmb]$/i, patternHint: 'a path such as Reports/Assets.xlsx' }), text('sheet', 'Sheet name', 'Sheet1')],
    resolve: (entry, v) => ({ ...entry, path: entry.path.replace('{file}', v.file.split('/').map(encodeURIComponent).join('/')) }),
  }),
  tool('Snowflake', {
    how: 'In Snowflake, create a user for Topsqill with a role that can read the tables, and create a programmatic access token for it.', docs: 'https://docs.snowflake.com/en/user-guide/programmatic-access-tokens', fields: [part('account', 'Account identifier', 'acme-production', 'The part before .snowflakecomputing.com.'), apiKey('Programmatic access token'), text('warehouse', 'Warehouse', 'COMPUTE_WH'), text('role', 'Role', 'ANALYST'), queryField], base: (v) => `https://${v.account}.snowflakecomputing.com`, auth: bearer('apiKey', { 'X-Snowflake-Authorization-Token-Type': 'PROGRAMMATIC_ACCESS_TOKEN' }),
    lists: [queryList('/api/v2/statements', { body: (v) => ({ statement: `SELECT * FROM (${query(v)}) LIMIT 10000`, warehouse: v.warehouse, role: v.role, timeout: 25 }), note: 'Up to 10,000 rows are read.', rows: (body) => { const { resultSetMetaData: meta, data = [] } = body as { resultSetMetaData?: { rowType?: Array<{ name: string }> }; data?: unknown[][] }; return data.map((row) => Object.fromEntries((meta?.rowType || []).map(({ name }, i) => [name.toLowerCase(), row[i]]))); } })],
  }),
  tool('Databricks', {
    how: 'In Databricks, create a personal access token for a user or service principal that can read the tables. The warehouse ID is on the SQL warehouse\'s page.', docs: 'https://docs.databricks.com/aws/en/dev-tools/auth/pat', fields: [text('host', 'Workspace address', 'adb-1234567890.7.azuredatabricks.net', 'Without https://.', { pattern: /^[a-z0-9.-]+\.(azuredatabricks\.net|cloud\.databricks\.com|gcp\.databricks\.com)$/i, patternHint: 'an address such as acme.cloud.databricks.com' }), apiKey('Access token'), part('warehouse', 'Warehouse ID'), queryField], base: (v) => `https://${v.host}`, auth: bearer(),
    lists: [queryList('/api/2.0/sql/statements', { body: (v) => ({ statement: query(v), warehouse_id: v.warehouse, wait_timeout: '25s', on_wait_timeout: 'CANCEL', row_limit: 10_000 }), note: 'Up to 10,000 rows are read.', rows: (body) => { const { manifest, result, status } = body as { manifest?: { schema?: { columns?: Array<{ name: string }> } }; result?: { data_array?: unknown[][] }; status?: { state?: string; error?: { message?: string } } }; if (status?.error?.message) throw new BadRequestException(`Databricks said: "${status.error.message.slice(0, 200)}"`); return (result?.data_array || []).map((row) => Object.fromEntries((manifest?.schema?.columns || []).map(({ name }, i) => [name, row[i]]))); } }), list('Jobs', '/api/2.1/jobs/list?limit={size}', 'jobs', token('next_page_token', 'page_token'), 'job_id,settings.name,creator_user_name,created_time', { omitsEmpty: true }), list('Clusters', '/api/2.1/clusters/list', 'clusters', token('next_page_token', 'page_token'), 'cluster_id,cluster_name,state,spark_version,creator_user_name,start_time', { omitsEmpty: true })],
  }),
  tool('Google BigQuery', {
    signIn: 'Service account', how: googleSteps('BigQuery API', 'Give the service account the roles BigQuery Data Viewer and BigQuery Job User.'), docs: 'https://cloud.google.com/bigquery/docs/authentication', fields: [googleKey, part('project', 'Project ID', 'acme-production'), queryField], base: 'https://bigquery.googleapis.com', auth: google('bigquery'),
    lists: [queryList('/bigquery/v2/projects/{project}/queries', { body: (v) => ({ query: query(v), useLegacySql: false, maxResults: 10_000, timeoutMs: 25_000 }), note: 'Up to 10,000 rows are read.', rows: (body) => { const { schema, rows = [] } = body as { schema?: { fields?: Array<{ name: string }> }; rows?: Array<{ f: Array<{ v: unknown }> }> }; return rows.map((row) => Object.fromEntries((schema?.fields || []).map(({ name }, i) => [name, row.f[i]?.v ?? null]))); } }), list('Datasets', '/bigquery/v2/projects/{project}/datasets?maxResults={size}', 'datasets', token('nextPageToken', 'pageToken'), 'id,datasetReference.datasetId,location,friendlyName', { omitsEmpty: true })],
  }),
  tool('Power BI', {
    signIn: 'App registration', how: ['In the Microsoft Entra admin centre, create an app registration with a client secret.', 'In the Power BI admin portal, open Tenant settings and allow service principals to use Power BI APIs. Then add the app to the workspaces it should read.'], docs: 'https://learn.microsoft.com/en-us/power-bi/developer/embedded/embed-service-principal', fields: [...MICROSOFT_FIELDS, text('workspace', 'Workspace ID', '00000000-0000-0000-0000-000000000000', 'Only needed to bring in reports and datasets.', { optional: true, pattern: /^[\w-]+$/, patternHint: 'the ID in the address of the workspace' })], base: 'https://api.powerbi.com', auth: microsoft('https://analysis.windows.net/powerbi/api'),
    lists: [list('Workspaces', '/v1.0/myorg/groups?$top={size}&$skip=0', 'value', offset('$skip'), 'id,name,type,isReadOnly,isOnDedicatedCapacity', { pageSize: 1000 }), list('Reports', '/v1.0/myorg/groups/{workspace}/reports', 'value', none, 'id,name,description,webUrl,datasetId,reportType'), list('Datasets', '/v1.0/myorg/groups/{workspace}/datasets', 'value', none, 'id,name,configuredBy,isRefreshable,createdDate,webUrl')],
  }),
  tool('Looker', {
    how: 'In Looker, open Admin, Users, edit the user Topsqill should read as and create an API key.', docs: 'https://cloud.google.com/looker/docs/api-auth', fields: [address('https://acme.cloud.looker.com', addressOf('Looker')), ...client], base: server, auth: clientToken((v) => `${server(v)}/api/4.0/login`, (v) => ({ client_id: v.clientId, client_secret: v.clientSecret }), { send: (value) => ({ Authorization: `token ${value}` }) }),
    lists: ([['Dashboards', 'dashboards', 'id,title,description,folder.name,view_count,created_at'], ['Looks', 'looks', 'id,title,description,folder.name,view_count,created_at'], ['Users', 'users', 'id,display_name,email,is_disabled']] as const).map(([label, name, fields]) => list(label, `/api/4.0/${name}`, '', none, fields)),
  }),
  tool('Qlik Sense', {
    how: 'In Qlik Cloud, open your profile, API keys and generate a key.', docs: 'https://qlik.dev/authenticate/api-key/generate-your-first-api-key/', fields: [text('host', 'Tenant address', 'acme.eu.qlikcloud.com', 'Without https://.', { pattern: /^[a-z0-9-]+\.[a-z0-9]+\.qlikcloud\.com$/i, patternHint: 'an address such as acme.eu.qlikcloud.com' }), apiKey()], base: (v) => `https://${v.host}`, auth: bearer(),
    lists: ([['Content', 'items', 'id,name,description,resourceType,spaceId,createdAt,updatedAt'], ['Spaces', 'spaces', 'id,name,description,type,createdAt'], ['Users', 'users', 'id,name,email,status,createdAt,lastUpdatedAt'], ['Reloads', 'reloads', 'id,appId,status,type,startTime,endTime']] as const).map(([label, name, fields]) => list(label, `/api/v1/${name}?limit={size}`, 'data', link('links.next.href'), fields)),
  }),
  tool('Metabase', {
    how: 'In Metabase, open Admin settings, Authentication, API keys and create a key. The question ID is the number in its address.', docs: 'https://www.metabase.com/docs/latest/people-and-groups/api-keys', fields: [address('https://acme.metabaseapp.com', addressOf('Metabase')), apiKey(), text('card', 'Question ID', '42', 'Only needed to bring in the results of a question. It needs a column named id.', { optional: true, pattern: /^\d+$/, patternHint: 'numbers only' })], base: server, auth: header('x-api-key'),
    lists: [list('Dashboards', '/api/dashboard', '', none, 'id,name,description,collection_id,creator.common_name,created_at,updated_at'), list('Questions', '/api/card', '', none, 'id,name,description,display,database_id,created_at,updated_at'), list('Results of one question', '/api/card/{card}/query/json', '', none, 'id,name,status,amount', { body: () => ({ parameters: [] }), access: 'A question ID, and permission to run that question.' })],
  }),
  tool('Apache Superset', {
    how: 'Create a Superset user for Topsqill with the Gamma role and access to the datasets.', docs: 'https://superset.apache.org/docs/api/', fields: [address('https://superset.company.com', addressOf('Superset')), ...login], base: server, auth: clientToken((v) => `${server(v)}/api/v1/security/login`, (v) => ({ username: v.username, password: v.password, provider: 'db', refresh: false }), { json: true }),
    lists: ([['Dashboards', 'dashboard', 'id,dashboard_title,status,url,published,changed_on_utc'], ['Charts', 'chart', 'id,slice_name,viz_type,datasource_name_text,url,changed_on_utc'], ['Datasets', 'dataset', 'id,table_name,schema,kind,database.database_name,changed_on_utc']] as const).map(([label, name, fields]) => list(label, `/api/v1/${name}/?q=(page:0,page_size:100)`, 'result', { kind: 'custom', next: (url, _b, read, count) => { if (count < 100) return null; url.search = `?q=(page:${read / 100},page_size:100)`; return url.href; } }, fields)),
  }),
  tool('Domo', {
    how: 'In the Domo developer portal, create a client with the data and user scopes.', docs: 'https://developer.domo.com/', fields: client, base: 'https://api.domo.com', auth: clientHeaderToken('https://api.domo.com/oauth/token', { scope: 'data user' }),
    lists: [list('Datasets', '/v1/datasets?limit={size}&offset=0', '', offset(), 'id,name,description,rows,columns,owner.name,createdAt,updatedAt', { pageSize: 50 }), list('Users', '/v1/users?limit={size}&offset=0', '', offset(), 'id,name,email,role,title,department,createdAt')],
  }),
  zohoTool('Zoho Analytics', 'ZohoAnalytics.metadata.read,ZohoAnalytics.data.read', (v) => `https://analyticsapi.zoho.${v.region}`, [list('Workspaces', '/restapi/v2/workspaces', '', none, 'workspaceId,workspaceName,workspaceDesc,orgId,createdBy,createdTime', { rows: (body) => { const data = (body as { data?: { ownedWorkspaces?: Row[]; sharedWorkspaces?: Row[] } }).data; return [...(data?.ownedWorkspaces || []), ...(data?.sharedWorkspaces || [])]; } }), list('Dashboards', '/restapi/v2/dashboards', '', none, 'viewId,viewName,viewDesc,workspaceId,createdBy,createdTime', { rows: (body) => { const data = (body as { data?: { ownedViews?: Row[]; sharedViews?: Row[] } }).data; return [...(data?.ownedViews || []), ...(data?.sharedViews || [])]; } })]),
  tool('Elasticsearch', {
    how: 'In Kibana, open Stack Management, API keys and create a key that can read the index.', docs: 'https://www.elastic.co/docs/deploy-manage/api-keys/elasticsearch-api-keys', fields: [address('https://acme.es.europe-west1.gcp.cloud.es.io', 'The address of Elasticsearch.'), apiKey('API key (encoded)'), text('index', 'Index', 'orders', undefined, { pattern: /^[\w.*-]+$/, patternHint: 'an index name or pattern' })], base: server, auth: header('Authorization', 'apiKey', 'ApiKey '),
    lists: [list('Documents', '/{index}/_search', 'hits.hits', inBody(), '_id,name,status,created_at', { unwrap: '_source', body: (_v, p) => ({ from: p.read, size: p.size, sort: ['_doc'] }), max: 10_000, note: 'Up to 10,000 documents are read.' })],
  }),
  tool('Supabase', {
    how: 'In Supabase, open Project settings, API keys and copy the secret key.', docs: 'https://supabase.com/docs/guides/api/api-keys', fields: [part('project', 'Project ID', 'abcdefghijklmnopqrst', 'The part before .supabase.co in the project\'s address.'), apiKey('Secret key'), part('table', 'Table', 'customers'), part('id', 'ID column', 'id')], base: (v) => `https://${v.project}.supabase.co`, auth: signedWith((v) => ({ apikey: v.apiKey, ...(v.apiKey.startsWith('sb_') ? {} : { Authorization: `Bearer ${v.apiKey}` }) })),
    resolve: (entry, v) => ({ ...entry, idField: v.id }), lists: [list('Rows', '/rest/v1/{table}?select=*&order={id}.asc&limit={size}&offset=0', '', offset(), 'id,name,status,created_at', { pageSize: 1000 })],
  }),
  tool('Firebase', {
    signIn: 'Service account', how: googleSteps('Cloud Firestore API', 'Give the service account the role Cloud Datastore Viewer.'), docs: 'https://firebase.google.com/docs/firestore/use-rest-api', fields: [googleKey, part('project', 'Project ID', 'acme-app'), part('collection', 'Collection', 'customers')], base: 'https://firestore.googleapis.com', auth: google('datastore'),
    lists: [list('Documents', '/v1/projects/{project}/databases/(default)/documents/{collection}?pageSize={size}', 'documents', token('nextPageToken', 'pageToken'), 'id,name,status,createTime,updateTime', { omitsEmpty: true, pageSize: 300, shape: (row) => {
      const plain = (value: Row): unknown => { const [kind, inner] = Object.entries(value || {})[0] || []; if (kind === 'mapValue') return Object.fromEntries(Object.entries(((inner as Row).fields || {}) as Record<string, Row>).map(([name, entry]) => [name, plain(entry)])); if (kind === 'arrayValue') return (((inner as Row).values || []) as Row[]).map(plain); return kind === 'nullValue' ? null : kind === 'integerValue' ? Number(inner) : inner; };
      return { id: String(row.name).split('/').at(-1), ...Object.fromEntries(Object.entries((row.fields || {}) as Record<string, Row>).map(([name, value]) => [name, plain(value)])), createTime: row.createTime, updateTime: row.updateTime };
    } })],
  }),
  tool('ClickHouse', {
    how: 'In ClickHouse, create a user with the readonly profile that can read the tables.', docs: 'https://clickhouse.com/docs/interfaces/http', fields: [address('https://acme.eu-central-1.aws.clickhouse.cloud:8443', 'The HTTPS address of ClickHouse.'), ...login, queryField], base: server, auth: basic(),
    lists: [queryList('/?default_format=JSON&readonly=1&max_result_rows=10000&result_overflow_mode=break', { items: 'data', body: (v) => query(v), note: 'Up to 10,000 rows are read.' })],
  }),
  tool('Confluent', {
    how: 'In Confluent Cloud, open API keys and create a Cloud resource management key.', docs: 'https://docs.confluent.io/cloud/current/api.html', fields: [text('key', 'API key'), hidden('secret', 'API secret')], base: 'https://api.confluent.cloud', auth: basic('key', 'secret'),
    lists: [list('Environments', '/org/v2/environments?page_size={size}', 'data', link('metadata.next'), 'id,display_name,metadata.created_at,metadata.updated_at'), list('Users', '/iam/v2/users?page_size={size}', 'data', link('metadata.next'), 'id,email,full_name,auth_type,metadata.created_at'), list('Service accounts', '/iam/v2/service-accounts?page_size={size}', 'data', link('metadata.next'), 'id,display_name,description,metadata.created_at')],
  }),
  tool('Fivetran', {
    how: 'In Fivetran, open your account menu, API key and generate one.', docs: 'https://fivetran.com/docs/rest-api/getting-started', fields: [text('key', 'API key'), hidden('secret', 'API secret')], base: 'https://api.fivetran.com', auth: basic('key', 'secret'),
    lists: ([['Connections', 'connections', 'id,service,schema,paused,status.sync_state,status.setup_state,succeeded_at,failed_at,created_at'], ['Groups', 'groups', 'id,name,created_at'], ['Users', 'users', 'id,email,given_name,family_name,role,logged_in_at,created_at']] as const).map(([label, name, fields]) => list(label, `/v1/${name}?limit={size}`, 'data.items', token('data.next_cursor', 'cursor'), fields)),
  }),
  tool('Airbyte', {
    how: 'In Airbyte Cloud, open User settings, Applications and create an application.', docs: 'https://docs.airbyte.com/platform/using-airbyte/configuring-api-access', fields: client, base: 'https://api.airbyte.com', auth: clientToken('https://api.airbyte.com/v1/applications/token', (v) => ({ client_id: v.clientId, client_secret: v.clientSecret, 'grant-type': 'client_credentials' }), { json: true }),
    lists: ([['Connections', 'connections', 'connectionId,name,status,sourceId,destinationId,schedule.scheduleType,createdAt'], ['Sources', 'sources', 'sourceId,name,sourceType,workspaceId,createdAt'], ['Jobs', 'jobs', 'jobId,status,jobType,connectionId,startTime,duration,rowsSynced']] as const).map(([label, name, fields]) => list(label, `/v1/${name}?limit={size}&offset=0`, 'data', offset(), fields)),
  }),
  tool('dbt', {
    how: 'In dbt, open Account settings, Service tokens and create a read-only token. The account ID is the number in the address.', docs: 'https://docs.getdbt.com/docs/dbt-cloud-apis/service-tokens', fields: [address('https://cloud.getdbt.com', addressOf('dbt')), part('account', 'Account ID', '12345'), apiKey('Service token')], base: server, auth: header('Authorization', 'apiKey', 'Token '),
    lists: ([['Jobs', 'jobs', 'id,name,description,project_id,environment_id,state,created_at'], ['Runs', 'runs', 'id,job_definition_id,status_humanized,duration_humanized,git_branch,created_at,finished_at'], ['Projects', 'projects', 'id,name,description,state,created_at']] as const).map(([label, name, fields]) => list(label, `/api/v2/accounts/{account}/${name}/?limit={size}&offset=0`, 'data', offset(), fields)),
  }),
  tool('Collibra', {
    how: 'Create a Collibra user for Topsqill with read access to the communities you need.', docs: 'https://developer.collibra.com/', fields: [site('.collibra.com'), ...login], base: (v) => `https://${v.site}.collibra.com`, auth: basic(),
    lists: ([['Assets', 'assets', 'id,name,displayName,type.name,status.name,domain.name,createdOn,lastModifiedOn'], ['Communities', 'communities', 'id,name,description,createdOn'], ['Users', 'users', 'id,userName,firstName,lastName,emailAddress,activated,createdOn']] as const).map(([label, name, fields]) => list(label, `/rest/2.0/${name}?limit={size}&offset=0`, 'results', offset(), fields, { pageSize: 1000 })),
  }),
  tool('Alation', {
    how: 'In Alation, open Account settings, Authentication and create an API access token.', docs: 'https://developer.alation.com/', fields: [address('https://acme.alationcloud.com', addressOf('Alation')), apiKey('API access token')], base: server, auth: header('Token'),
    lists: [list('Data sources', '/integration/v1/datasource/', '', none, 'id,title,description,dbtype,host,deployment_setup_complete'), list('Tables', '/integration/v2/table/?limit={size}&skip=0', '', offset('skip'), 'id,name,title,description,ds_id,schema_name,table_type'), list('Users', '/integration/v2/user/?limit={size}&skip=0', '', offset('skip'), 'id,display_name,email,profile_id')],
  }),
];
