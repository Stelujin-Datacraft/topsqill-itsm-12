/**
 * Sample data for trying a catalogue tool without an account. Records use the tool's own field
 * names, so a mapping made with them also fits a real account. Nothing is sent to the tool.
 * The people, companies and devices are made up.
 */
import type { ToolDefinition, ToolList, ToolValues } from './tools';

type Row = Record<string, unknown>;

const COUNT = 12;
const GUID = '00000000-0000-4000-8000-000000000000';

const PEOPLE = [
  ['Asha', 'Rao', 'IT Manager', 'IT'], ['Ravi', 'Kumar', 'Support Engineer', 'IT'], ['Meera', 'Iyer', 'Security Analyst', 'Security'],
  ['John', 'Mathew', 'Accountant', 'Finance'], ['Priya', 'Nair', 'HR Partner', 'HR'], ['Daniel', 'Costa', 'Sales Manager', 'Sales'],
  ['Fatima', 'Khan', 'Buyer', 'Operations'], ['Chen', 'Wei', 'Developer', 'Engineering'], ['Sara', 'Lopez', 'Marketing Lead', 'Marketing'],
  ['Tom', 'Becker', 'Network Engineer', 'IT'], ['Anita', 'Desai', 'Legal Counsel', 'Legal'], ['Omar', 'Hassan', 'Site Manager', 'Operations'],
].map(([first, last, title, department]) => ({
  first, last, title, department, name: `${first} ${last}`, email: `${first}.${last}@example.com`.toLowerCase(),
}));
const COMPANIES = [
  ['Northwind Foods', 'Food & Beverage', 'Mumbai', 'India'], ['Blue Ridge Bank', 'Banking', 'London', 'United Kingdom'],
  ['Cedar Hospital', 'Healthcare', 'Chennai', 'India'], ['Orbit Logistics', 'Transportation', 'Dubai', 'United Arab Emirates'],
  ['Summit Retail', 'Retail', 'Singapore', 'Singapore'], ['Delta Power', 'Energy', 'Houston', 'United States'],
].map(([name, industry, city, country]) => ({ name, industry, city, country, website: `https://${name.split(' ').join('').toLowerCase()}.example.com` }));
const PROBLEMS = [
  'VPN drops every hour', 'Laptop will not start', 'Email not syncing on phone', 'Printer offline on floor 3', 'Access needed to the finance folder',
  'Screen flickers', 'Wi-Fi slow in the meeting room', 'Password reset link not arriving', 'Payroll report shows an error', 'New starter needs a laptop',
  'Shared drive is full', 'Video calls have no sound',
];
const DEVICES = [
  ['LAPTOP', 'Windows', '10.0.22631', 'Dell Inc.', 'Latitude 5440'], ['MACBOOK', 'macOS', '14.6.1', 'Apple', 'MacBook Pro'], ['SERVER', 'Windows', '10.0.20348', 'HPE', 'ProLiant DL380'],
];
const FLAWS = [
  ['CVE-2021-44228', 'Apache Log4j remote code execution', 'CRITICAL', 10], ['CVE-2023-4863', 'libwebp heap buffer overflow', 'HIGH', 8.8],
  ['CVE-2022-30190', 'Microsoft Support Diagnostic Tool remote code execution', 'HIGH', 7.8], ['CVE-2023-23397', 'Microsoft Outlook elevation of privilege', 'CRITICAL', 9.8],
] as const;

const pick = <T>(values: readonly T[], i: number): T => values[i % values.length];
const two = (n: number) => String(n).padStart(2, '0');
const guid = (kind: number, i: number) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
const day = (i: number) => `2026-12-${two(i + 1)}`;
const iso = (i: number) => `${day(i)}T09:15:00Z`;
const device = (i: number) => {
  const [prefix, os, version, maker, model] = pick(DEVICES, i);
  return { name: `${prefix}-${String(i + 1).padStart(3, '0')}`, os, version, maker, model, serial: `SN${String(4100 + i)}`, ip: `10.0.0.${20 + i}` };
};

/** One record of each list, in the shape the tool itself uses. */
const RECORDS: Record<string, Record<string, (i: number) => Row>> = {
  servicenow: (() => {
    const task = (prefix: string, i: number): Row => ({
      sys_id: `${prefix.toLowerCase()}${String(i + 1).padStart(29, '0')}`,
      number: `${prefix}${String(10001 + i).padStart(7, '0')}`,
      short_description: pick(PROBLEMS, i), description: `${pick(PROBLEMS, i)}. Reported by ${pick(PEOPLE, i + 3).name}.`,
      state: pick(['New', 'In Progress', 'On Hold', 'Resolved'], i), priority: pick(['2 - High', '3 - Moderate', '4 - Low'], i),
      assigned_to: pick(PEOPLE, i % 3).name, assignment_group: 'Service Desk', opened_by: pick(PEOPLE, i + 3).name,
      opened_at: `${day(i)} 09:15:00`, sys_updated_on: `${day(i)} 15:40:00`, active: 'true',
    });
    return {
      incidents: (i) => ({ ...task('INC', i), caller_id: pick(PEOPLE, i + 3).name, category: pick(['Network', 'Hardware', 'Software'], i), impact: '2 - Medium', urgency: '2 - Medium' }),
      requests: (i) => ({ ...task('RIT', i), short_description: pick(['New laptop', 'Software licence', 'Desk phone', 'Building access card'], i), stage: 'Fulfillment', quantity: '1' }),
      changes: (i) => ({ ...task('CHG', i), short_description: pick(['Update the firewall rules', 'Move mail to the new server', 'Install monthly patches'], i), type: pick(['Normal', 'Standard', 'Emergency'], i), risk: pick(['Moderate', 'Low', 'High'], i), start_date: `${day(i)} 20:00:00`, end_date: `${day(i)} 22:00:00` }),
      problems: (i) => ({ ...task('PRB', i), known_error: 'false' }),
      'configuration-items': (i) => ({ sys_id: `c1${String(i + 1).padStart(30, '0')}`, name: device(i).name, sys_class_name: device(i).name.startsWith('SERVER') ? 'Server' : 'Computer', serial_number: device(i).serial, manufacturer: device(i).maker, model_id: device(i).model, ip_address: device(i).ip, assigned_to: pick(PEOPLE, i).name, operational_status: 'Operational', sys_updated_on: `${day(i)} 15:40:00` }),
      users: (i) => ({ sys_id: `u1${String(i + 1).padStart(30, '0')}`, user_name: pick(PEOPLE, i).email.split('@')[0], name: pick(PEOPLE, i).name, first_name: pick(PEOPLE, i).first, last_name: pick(PEOPLE, i).last, email: pick(PEOPLE, i).email, title: pick(PEOPLE, i).title, department: pick(PEOPLE, i).department, active: 'true' }),
    };
  })(),
  jira: (() => {
    const user = (i: number) => ({ accountId: `sample-user-${i + 1}`, accountType: 'atlassian', displayName: pick(PEOPLE, i).name, emailAddress: pick(PEOPLE, i).email, active: true, timeZone: 'Asia/Kolkata' });
    const project = (i: number) => ({ id: String(10000 + i), key: pick(['WEB', 'APP', 'OPS'], i), name: pick(['Website', 'Mobile app', 'Operations'], i) });
    return {
      issues: (i) => ({
        id: String(20001 + i), key: `WEB-${i + 1}`,
        fields: {
          summary: pick(['Login page is slow', 'Add export to Excel', 'Update the privacy page', 'Fix broken links'], i), description: 'Sample issue for trying Topsqill.',
          status: { id: String(1 + (i % 3)), name: pick(['To Do', 'In Progress', 'Done'], i) }, priority: { id: String(2 + (i % 3)), name: pick(['High', 'Medium', 'Low'], i) },
          issuetype: { id: String(1 + (i % 2)), name: pick(['Task', 'Bug'], i), subtask: false }, project: project(0), assignee: user(i), reporter: user(i + 3),
          labels: ['sample'], created: `${day(i)}T09:15:00.000+0000`, updated: `${day(i)}T15:40:00.000+0000`, duedate: '2027-01-29',
        },
      }),
      projects: (i) => ({ ...project(i), projectTypeKey: 'software', style: 'classic', isPrivate: false }),
      users: user,
    };
  })(),
  'entra-id': {
    users: (i) => {
      const p = pick(PEOPLE, i);
      return { id: guid(1, i), displayName: p.name, givenName: p.first, surname: p.last, mail: p.email, userPrincipalName: p.email, jobTitle: p.title, department: p.department, officeLocation: pick(COMPANIES, i).city, mobilePhone: `+91 90000 000${two(i)}`, employeeId: `E${1001 + i}`, accountEnabled: true, createdDateTime: iso(i) };
    },
    groups: (i) => ({ id: guid(2, i), displayName: `${PEOPLE[i].department} ${i < 6 ? 'team' : 'projects'}`, description: `Sample group ${i + 1}`, mail: `group${i + 1}@example.com`, securityEnabled: true, visibility: 'Private', createdDateTime: iso(i) }),
    devices: (i) => ({ id: guid(3, i), deviceId: guid(4, i), displayName: device(i).name, operatingSystem: device(i).os, operatingSystemVersion: device(i).version, manufacturer: device(i).maker, model: device(i).model, accountEnabled: true, isCompliant: i % 4 !== 0, isManaged: true, approximateLastSignInDateTime: iso(i) }),
  },
  intune: {
    devices: (i) => ({ id: guid(5, i), deviceName: device(i).name, managedDeviceOwnerType: 'company', operatingSystem: device(i).os, osVersion: device(i).version, complianceState: i % 4 ? 'compliant' : 'noncompliant', manufacturer: device(i).maker, model: device(i).model, serialNumber: device(i).serial, userDisplayName: pick(PEOPLE, i).name, userPrincipalName: pick(PEOPLE, i).email, emailAddress: pick(PEOPLE, i).email, isEncrypted: true, enrolledDateTime: '2026-11-02T08:00:00Z', lastSyncDateTime: iso(i) }),
    apps: (i) => ({ id: `sample-app-${i + 1}`, displayName: pick(['Google Chrome', 'Microsoft Teams', '7-Zip', 'Zoom Workplace', 'Adobe Acrobat', 'Notepad++'], i), version: `${i + 1}.0.1`, sizeInByte: 1_000_000 * (i + 1), deviceCount: 3 + i, publisher: '' }),
  },
  azure: (() => {
    const group = (i: number) => pick(['rg-website', 'rg-data', 'rg-network'], i);
    const base = (i: number) => `/subscriptions/${GUID}/resourceGroups/${group(i)}`;
    const location = (i: number) => pick(['centralindia', 'uksouth', 'eastus'], i);
    return {
      resources: (i) => {
        const [type, name] = pick([['Microsoft.Storage/storageAccounts', 'files'], ['Microsoft.Web/sites', 'website'], ['Microsoft.Sql/servers', 'database'], ['Microsoft.Network/virtualNetworks', 'network']], i);
        return { id: `${base(i)}/providers/${type}/${name}${i + 1}`, name: `${name}${i + 1}`, type, location: location(i), tags: { owner: pick(PEOPLE, i).name } };
      },
      'virtual-machines': (i) => ({
        id: `${base(i)}/providers/Microsoft.Compute/virtualMachines/vm-${i + 1}`, name: `vm-${i + 1}`, type: 'Microsoft.Compute/virtualMachines', location: location(i),
        properties: { vmId: guid(6, i), provisioningState: 'Succeeded', hardwareProfile: { vmSize: pick(['Standard_B2s', 'Standard_D4s_v5'], i) }, storageProfile: { osDisk: { osType: pick(['Windows', 'Linux'], i), name: `vm-${i + 1}-disk` } }, osProfile: { computerName: `vm-${i + 1}` } },
      }),
      'resource-groups': (i) => ({ id: `/subscriptions/${GUID}/resourceGroups/rg-sample-${i + 1}`, name: `rg-sample-${i + 1}`, type: 'Microsoft.Resources/resourceGroups', location: location(i), properties: { provisioningState: 'Succeeded' } }),
    };
  })(),
  aws: (() => {
    const region = 'ap-south-1';
    const account = '000000000000';
    const purpose = (i: number) => pick(['website', 'payroll', 'reports', 'mail'], i);
    const tagged = (i: number, Name: string) => {
      const Tag = { owner: pick(PEOPLE, i).name, environment: pick(['production', 'test'], i) };
      return { Name, Tags: Object.entries({ Name, ...Tag }).map(([key, value]) => `${key}=${value}`), Tag };
    };
    const server = (i: number) => `i-${String(i + 1).padStart(17, '0')}`;
    const kinds = [['ec2', 'instance/', 'server'], ['rds', 'db:', 'database'], ['lambda', 'function:', 'function'], ['s3', '', 'files']] as const;
    return {
      servers: (i) => ({
        InstanceId: server(i), ...tagged(i, `${purpose(i)}-server-${i + 1}`), InstanceType: pick(['t3.medium', 'm6i.large'], i), State: { Code: i % 4 ? 16 : 80, Name: i % 4 ? 'running' : 'stopped' },
        PlatformDetails: pick(['Linux/UNIX', 'Windows'], i), PrivateIpAddress: device(i).ip, PublicIpAddress: i % 3 ? null : `203.0.113.${10 + i}`, Placement: { AvailabilityZone: `${region}${pick(['a', 'b'], i)}` },
        VpcId: 'vpc-00000000000000001', SecurityGroups: ['default'], LaunchTime: iso(i), Owner: account,
      }),
      databases: (i) => ({
        DBInstanceIdentifier: `${purpose(i)}-db-${i + 1}`, DBInstanceArn: `arn:aws:rds:${region}:${account}:db:${purpose(i)}-db-${i + 1}`, ...tagged(i, `${purpose(i)}-db-${i + 1}`), Engine: pick(['postgres', 'mysql'], i), EngineVersion: pick(['16.4', '8.0.39'], i),
        DBInstanceClass: 'db.t4g.medium', DBInstanceStatus: 'available', AllocatedStorage: 100 + i * 20, MultiAZ: i % 2 === 0, StorageEncrypted: true, PubliclyAccessible: false, InstanceCreateTime: iso(i),
      }),
      buckets: (i) => ({ Name: `sample-${purpose(i)}-files-${i + 1}`, CreationDate: iso(i), BucketRegion: region }),
      functions: (i) => ({
        FunctionName: `${purpose(i)}-task-${i + 1}`, FunctionArn: `arn:aws:lambda:${region}:${account}:function:${purpose(i)}-task-${i + 1}`, Runtime: pick(['nodejs22.x', 'python3.13'], i), Description: `Sample function ${i + 1}`,
        MemorySize: 256, Timeout: 30, CodeSize: 48_000 + i * 1000, LastModified: `${day(i)}T09:15:00.000+0000`,
      }),
      users: (i) => ({ UserName: pick(PEOPLE, i).email.split('@')[0], UserId: `SAMPLE${1001 + i}`, Arn: `arn:aws:iam::${account}:user/${pick(PEOPLE, i).email.split('@')[0]}`, Path: '/', CreateDate: iso(i), PasswordLastUsed: i % 3 ? iso(i) : null }),
      resources: (i) => {
        const [Service, prefix, name] = pick(kinds, i);
        const place = Service === 's3' ? '::' : `${region}:${account}:`;
        return { ResourceARN: `arn:aws:${Service}:${place}${prefix}${purpose(i)}-${name}-${i + 1}`, Service, Region: Service === 's3' ? null : region, Account: Service === 's3' ? null : account, ...tagged(i, `${purpose(i)}-${name}-${i + 1}`) };
      },
    };
  })(),
  crowdstrike: {
    hosts: (i) => ({ device_id: `d1${String(i + 1).padStart(30, '0')}`, hostname: device(i).name, platform_name: device(i).os === 'macOS' ? 'Mac' : device(i).os, os_version: device(i).os === 'macOS' ? 'Sonoma (14)' : device(i).name.startsWith('SERVER') ? 'Windows Server 2022' : 'Windows 11', local_ip: device(i).ip, serial_number: device(i).serial, system_manufacturer: device(i).maker, system_product_name: device(i).model, agent_version: '7.18.18604.0', status: 'normal', first_seen: '2026-11-02T08:00:00Z', last_seen: iso(i) }),
    vulnerabilities: (i) => {
      const [cve, description, severity, score] = pick(FLAWS, i);
      return { id: `sample_vulnerability_${i + 1}`, aid: `d1${String(i + 1).padStart(30, '0')}`, status: 'open', created_timestamp: iso(i), updated_timestamp: iso(i), cve: { id: cve, description, severity, base_score: score }, host_info: { hostname: device(i).name, local_ip: device(i).ip, os_version: 'Windows 11' } };
    },
  },
  tenable: {
    assets: (i) => ({ id: guid(7, i), has_agent: true, last_seen: iso(i), ipv4: [device(i).ip], fqdn: [`${device(i).name.toLowerCase()}.example.com`], netbios_name: [device(i).name], operating_system: [device(i).os], exposure_score: 300 + i * 40, acr_score: 3 + (i % 6) }),
    vulnerabilities: (i) => {
      const [cve, description, , score] = pick(FLAWS, i);
      return { plugin_id: 150001 + i, plugin_name: `${description} (${cve})`, plugin_family: pick(['Windows', 'Misc.', 'Web Servers'], i), count: 1 + (i % 5), severity: score >= 9 ? 4 : 3, vulnerability_state: 'Active', vpr_score: score, accepted_count: 0, recasted_count: 0 };
    },
  },
  salesforce: (() => {
    const row = (object: string, prefix: string, i: number, fields: Row): Row => {
      const Id = `${prefix}${String(i + 1).padStart(15, '0')}`;
      return { attributes: { type: object, url: `/services/data/v62.0/sobjects/${object}/${Id}` }, Id, ...fields, CreatedDate: `${day(i)}T09:15:00.000+0000`, LastModifiedDate: `${day(i)}T15:40:00.000+0000` };
    };
    const person = (i: number) => ({ Email: pick(PEOPLE, i).email, Phone: `+91 90000 000${two(i)}`, Title: pick(PEOPLE, i).title });
    const named = (type: string, Name: string) => ({ attributes: { type }, Name });
    const company = (i: number) => pick(COMPANIES, i);
    const owner = (i: number) => named('User', pick(PEOPLE, 5 + (i % 2)).name);
    return {
      account: (i) => row('Account', '001', i, { Name: company(i).name + (i < COMPANIES.length ? '' : ' Services'), Type: pick(['Customer', 'Prospect'], i), Industry: company(i).industry, Phone: `+91 22 4000 00${two(i)}`, Website: company(i).website, BillingCity: company(i).city, BillingCountry: company(i).country, Owner: owner(i) }),
      contact: (i) => row('Contact', '003', i, { Name: PEOPLE[i].name, FirstName: PEOPLE[i].first, LastName: PEOPLE[i].last, ...person(i), Account: named('Account', company(i).name), Owner: owner(i) }),
      lead: (i) => row('Lead', '00Q', i, { Name: PEOPLE[i].name, Company: company(i).name, ...person(i), Status: pick(['Open - Not Contacted', 'Working - Contacted', 'Closed - Converted'], i), LeadSource: pick(['Web', 'Phone Inquiry', 'Partner Referral'], i) }),
      opportunity: (i) => row('Opportunity', '006', i, { Name: `${company(i).name} - ${pick(['New licences', 'Renewal'], i)}`, StageName: pick(['Prospecting', 'Proposal/Price Quote', 'Closed Won'], i), Amount: 50_000 + i * 12_500, CloseDate: '2027-01-29', Probability: pick([10, 75, 100], i), Account: named('Account', company(i).name), Owner: owner(i) }),
      case: (i) => row('Case', '500', i, { CaseNumber: String(1001 + i).padStart(8, '0'), Subject: pick(PROBLEMS, i), Description: 'Sample case for trying Topsqill.', Status: pick(['New', 'Working', 'Closed'], i), Priority: pick(['High', 'Medium', 'Low'], i), Origin: pick(['Email', 'Phone', 'Web'], i), Account: named('Account', company(i).name), Contact: named('Contact', pick(PEOPLE, i).name) }),
    };
  })(),
  'zoho-crm': (() => {
    const row = (kind: number, i: number, fields: Row): Row => ({
      id: `${kind}${String(i + 1).padStart(17, '0')}`, ...fields,
      Owner: { name: pick(PEOPLE, 5 + (i % 2)).name, id: `90000000000000000${i % 2}`, email: pick(PEOPLE, 5 + (i % 2)).email }, Created_Time: `${day(i)}T09:15:00+05:30`, Modified_Time: `${day(i)}T15:40:00+05:30`,
    });
    const person = (i: number) => ({ First_Name: PEOPLE[i].first, Last_Name: PEOPLE[i].last, Email: PEOPLE[i].email, Phone: `+91 22 4000 00${two(i)}`, Mobile: `+91 90000 000${two(i)}` });
    const account = (i: number) => ({ name: pick(COMPANIES, i).name, id: `80000000000000000${i % COMPANIES.length}` });
    return {
      leads: (i) => row(1, i, { ...person(i), Company: pick(COMPANIES, i).name, Lead_Status: pick(['Not Contacted', 'Contacted', 'Pre-Qualified'], i), Lead_Source: pick(['Advertisement', 'Web Download', 'Partner'], i) }),
      contacts: (i) => row(2, i, { ...person(i), Account_Name: account(i), Title: PEOPLE[i].title }),
      accounts: (i) => row(3, i, { Account_Name: pick(COMPANIES, i).name + (i < COMPANIES.length ? '' : ' Services'), Industry: pick(COMPANIES, i).industry, Phone: `+91 22 4000 00${two(i)}`, Website: pick(COMPANIES, i).website, Billing_City: pick(COMPANIES, i).city, Billing_Country: pick(COMPANIES, i).country }),
      deals: (i) => row(4, i, { Deal_Name: `${pick(COMPANIES, i).name} - ${pick(['New licences', 'Renewal'], i)}`, Stage: pick(['Qualification', 'Proposal/Price Quote', 'Closed Won'], i), Amount: 50_000 + i * 12_500, Closing_Date: '2027-01-29', Account_Name: account(i), Contact_Name: { name: pick(PEOPLE, i).name, id: `70000000000000000${i % 10}` } }),
    };
  })(),
};

/** Stand-ins for what a person would type into the setup form. */
export function sampleValues(tool: ToolDefinition): ToolValues {
  return Object.fromEntries(tool.fields.map((field) => {
    const candidates = [field.options?.[0].value, 'sample', GUID, 'sample@example.com', 'https://sample.example.com', 'sample.example.com', '1'];
    return [field.key, candidates.find((value) => value && (!field.pattern || field.pattern.test(value))) ?? 'sample'];
  }));
}

/** A believable value for a field, worked out from its name. */
function guess(name: string, i: number, label: string): unknown {
  const person = pick(PEOPLE, i);
  const company = pick(COMPANIES, i);
  const last = name.split('.').at(-1)!;
  const word = last.replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z\d]+/g, '_').replace(/^_|_$/g, '');
  const about = `${name} ${label}`.toLowerCase();
  const has = (pattern: RegExp) => pattern.test(word);
  const people = /user|people|person|employee|member|contact|customer|candidate|agent|staff|assignee|owner|requester|reporter|author|patient|student|learner|driver|lead|donor|constituent|guest|worker|applicant|buyer|technician|manager|recipient|creator|assigned/;

  if (has(/(^|_)(email|mail|e_mail|upn|login|user_principal_name|username|user_name)(_|$)|email/)) return has(/user_?name|login/) && !has(/mail/) ? person.email.split('@')[0] : person.email;
  if (has(/^(first|given)_?name|firstname|^given|^fname/)) return person.first;
  if (has(/^(last|family|sur)_?name|lastname|surname|^family|^lname/)) return person.last;
  if (has(/phone|mobile|(^|_)tel/)) return `+91 90000 000${two(i)}`;
  if (has(/(_|^)(at|on|date|time|created|updated|modified|timestamp|datetime|since|until|due|start|end|seen|expires?|expiry|birthday|day|when|started|ended|closed|opened|timein|clock)$|date|_time|time_|timestamp|_ts$/)) return has(/date$/) || last === 'day' ? day(i) : iso(i);
  if (has(/currency/)) return 'INR';
  if (has(/amount|total|price|balance|cost|revenue|salary|value|spend|subtotal|charge|premium|_due|worth|budget/)) return 1500 + i * 725;
  if (has(/^(is|has|are)_|active$|enabled|disabled|verified|archived|encrypted|deleted|^up$|private|completed$|online|compliant|managed|suspended|paid$|billable|published$|^on$|^hidden|^muted|^cancelled$/)) return i % 4 !== 3;
  if (has(/percent|score|rating|progress|probability/)) return 60 + i * 3;
  if (has(/count|quantity|qty|size|number_of|hours|minutes|duration|days|memory|ram|cpu|cores|storage|disk|stock|clicks|views|sent|opens|impressions|sessions|seats|on_hand|downloads|likes|distance|odometer|latitude|longitude|temp|humidity|speed|port$/)) return 2 + i * 3;
  if (has(/severity|risk|criticality/)) return pick(['High', 'Medium', 'Low', 'Critical'], i);
  if (has(/priority|urgency|impact/)) return pick(['High', 'Medium', 'Low'], i);
  if (has(/status|state|stage|phase|lifecycle|result$|health|outcome/)) {
    if (/invoice|payment|charge|transaction|payout|bill|order|settlement|refund/.test(about)) return pick(['Paid', 'Pending', 'Completed'], i);
    if (/device|server|host|computer|machine|vm|instance|node|monitor|sensor|asset|equipment|vehicle/.test(about)) return pick(['Active', 'Active', 'Inactive'], i);
    return pick(['Open', 'In progress', 'Closed'], i);
  }
  if (has(/^(country|country_code)$|country/)) return company.country;
  if (has(/^city$|city|town|location|site|region|zone|address|place|area|office/)) return has(/ip|mac/) ? device(i).ip : company.city;
  if (has(/department|division|team|group|organi[sz]ation_unit|category|class$|section/)) return person.department;
  if (has(/(^|_)(company|account|organi[sz]ation|customer|client|vendor|supplier|employer|merchant|tenant|business|partner|payee)(_name)?$|company|vendor|supplier/) && !has(/(^|_)id$/)) return company.name;
  if (has(/^(job_)?title$/) && people.test(about)) return person.title;
  if (has(/job_title|position|role|designation|occupation/)) return person.title;
  if (has(/ip$|^ip|ip_address|ipaddress|_ip/)) return device(i).ip;
  if (has(/^mac|mac_/)) return `00:00:5E:00:53:${two(10 + i)}`;
  if (has(/serial/)) return device(i).serial;
  if (has(/manufacturer|vendor|make$|maker/)) return device(i).maker;
  if (has(/model/)) return device(i).model;
  if (has(/^os|os_|operating|platform/)) return device(i).os;
  if (has(/version|release/)) return `${1 + (i % 4)}.${i}.0`;
  if (has(/url|link|website|href|domain|uri$/)) return has(/domain/) ? `site${i + 1}.example.com` : `https://example.com/${word}/${i + 1}`;
  if (has(/host|computer|device_name|machine|netbios|dns/) && !has(/id$/)) return device(i).name;
  if (has(/cve/)) return pick(FLAWS, i)[0];
  if (has(/language|locale/)) return 'en';
  if (has(/colou?r/)) return pick(['Blue', 'White', 'Black'], i);
  if (has(/^(type|kind|channel|source|method|mode|direction|event|action)$|_type$|_kind$|_source$|_method$/)) return pick(['Standard', 'Internal', 'External'], i);
  if (has(/tags|labels|scopes/)) return pick(['sample', 'important'], i);
  if (has(/(^|_)(id|uuid|guid|key|gid|sid|uid|urn|arn|code|ref|reference|identifier|no|number|num|pk|token|iid|sku|recid|slug|handle|index|barcode)$|^(id|ref)_|number$|_id_|^doc_?(entry|num)|hash/)) return `${(label.replace(/[^A-Za-z]/g, '').slice(0, 3) || 'REC').toUpperCase()}-${1001 + i}`;
  if (has(/subject|title|summary|headline|question|topic|problem|issue|reason|short_desc/)) return /vulnerab|finding|alert|threat|detection|incident|offense|security/.test(about) ? pick(FLAWS, i)[1] : pick(PROBLEMS, i);
  if (has(/description|body|content|comment|note|message|text|details|bio|snippet|memo|remarks/)) return `${pick(PROBLEMS, i)}. Sample record for trying Topsqill.`;
  if (has(/^(name|display_?name|full_?name|label|real_?name)$|name$/)) {
    if (people.test(about)) return person.name;
    if (/device|server|host|computer|machine|vm|virtual|instance|node|endpoint|equipment/.test(about)) return device(i).name;
    if (/account|compan|organi|vendor|supplier|tenant|partner|business|client/.test(about)) return company.name + (i < COMPANIES.length ? '' : ' Services');
    if (/vulnerab|finding|alert|threat|detection|offense/.test(about)) return pick(FLAWS, i)[1];
    return `${label.replace(/s$/, '')} ${i + 1}`;
  }
  if (people.test(word)) return person.name;
  return `Sample ${i + 1}`;
}

function madeUp(list: ToolList, i: number): Row {
  const names = (list.sample || 'id,name,status,created_at').split(',');
  const row = Object.fromEntries(names.map((name) => [name, guess(name, i, list.label)]));
  // Records are told apart by this field, so no two may be the same.
  const id = row[list.idField];
  const unique = typeof id === 'string' && id.includes(String(1001 + i));
  return unique ? row : { ...row, [list.idField]: `${String(id ?? 'sample').split('@')[0].replace(/\s+/g, '-').toLowerCase()}-${i + 1}` };
}

export function sampleRecords(tool: ToolDefinition, list: ToolList): Row[] {
  const known = RECORDS[tool.key]?.[list.key];
  const count = tool.key === 'jira' && list.key === 'projects' ? 3 : COUNT;
  return Array.from({ length: count }, (_, i) => (known ? known(i) : madeUp(list, i)));
}
