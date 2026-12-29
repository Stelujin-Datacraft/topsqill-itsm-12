/** Databases, directories and folders. They are only reached through a MID server. */
import { address, choice, hidden, list, login, none, offset, text, tool } from '../define';
import type { ToolDefinition, ToolList } from '../tools';

const query = text('query', 'Query', 'SELECT id, name, status FROM customers', 'A single SELECT. The first column, or a column named id, tells records apart.', { multiline: true });
const page = (label: string, path: string, sample: string): ToolList => list(label, path, 'items', offset('offset'), sample, { pageSize: 100, access: 'A sign-in that can read these records.' });

const sql = (name: string, kind: string, port: string, docs: string): ToolDefinition => tool(name, {
  how: [`Enter the ${name} server that the MID server can reach, and a user that can only read.`, 'Write one SELECT. Topsqill never changes the database.'],
  docs, reach: 'mid',
  fields: [text('host', 'Host', 'db.internal'), text('port', 'Port', port, '', { pattern: /^\d{2,5}$/, patternHint: 'a port number' }), text('database', 'Database'), ...login, choice('ssl', 'Encrypted connection', { no: 'No', yes: 'Yes' }), query],
  base: () => `mid://${kind}`,
  auth: { kind: 'headers', headers: () => ({}) },
  lists: [page('Query results', `mid://${kind}/rows?size={size}&offset=0`, 'id,name,status')],
});

export const DATABASES = [
  sql('PostgreSQL', 'postgresql', '5432', 'https://www.postgresql.org/docs/current/libpq-connect.html'),
  sql('Amazon Redshift', 'redshift', '5439', 'https://docs.aws.amazon.com/redshift/latest/mgmt/connecting-to-cluster.html'),
  sql('MySQL', 'mysql', '3306', 'https://dev.mysql.com/doc/refman/8.4/en/connecting.html'),
  sql('MariaDB', 'mariadb', '3306', 'https://mariadb.com/kb/en/about-mariadb-connector-j/'),
  sql('Microsoft SQL Server', 'sqlserver', '1433', 'https://learn.microsoft.com/en-us/sql/connect/'),
  sql('Oracle Database', 'oracle', '1521', 'https://docs.oracle.com/en/database/oracle/oracle-database/'),
  sql('SAP HANA', 'hana', '30015', 'https://help.sap.com/docs/SAP_HANA_CLIENT'),
  tool('MongoDB', {
    how: ['Enter the MongoDB server the MID server can reach.', 'Write a filter as JSON, or leave it empty to read every document.'],
    docs: 'https://www.mongodb.com/docs/manual/reference/connection-string/', reach: 'mid',
    fields: [text('host', 'Host', 'db.internal'), text('port', 'Port', '27017', '', { pattern: /^\d{2,5}$/, patternHint: 'a port number' }), text('database', 'Database'), text('collection', 'Collection'), text('username', 'User name', '', '', { optional: true }), hidden('password', 'Password', '', { optional: true }), text('query', 'Filter', '{ "status": "open" }', 'JSON. Leave empty to read every document.', { optional: true, multiline: true })],
    base: () => 'mid://mongodb', auth: { kind: 'headers', headers: () => ({}) },
    lists: [page('Documents', 'mid://mongodb/rows?size={size}&offset=0', '_id,name,status')],
  }),
  tool('Active Directory', {
    how: ['Enter the directory server the MID server can reach, and a user that can search it.', 'The base is where the search starts, such as DC=company,DC=com.'],
    docs: 'https://learn.microsoft.com/en-us/windows/win32/adsi/search-filter-syntax', reach: 'mid',
    fields: [text('host', 'Host', 'dc.company.com'), text('port', 'Port', '389', '', { pattern: /^\d{2,5}$/, patternHint: 'a port number' }), choice('tls', 'Encrypted connection', { no: 'No', yes: 'Yes' }), ...login, text('base', 'Search base', 'DC=company,DC=com'), text('filter', 'Filter', '(&(objectClass=user)(objectCategory=person))', '', { optional: true }), text('attributes', 'Fields', 'cn,mail,sAMAccountName,department,title', '', { optional: true })],
    base: () => 'mid://directory', auth: { kind: 'headers', headers: () => ({}) },
    lists: [page('People', 'mid://directory/search?size={size}&offset=0', 'distinguishedName,cn,mail,sAMAccountName,department,title')],
  }),
];

export const FILES = tool('Files in a folder', {
  how: ['Choose a MID server that can see the folder.', 'Topsqill reads CSV, TSV, JSON and Excel files in that folder only.'],
  docs: 'https://www.rfc-editor.org/rfc/rfc4180', reach: 'mid',
  fields: [text('folder', 'Folder', '/data/exports', 'The full path on the MID server.'), text('file', 'File', 'assets.csv', 'Leave empty to list the files.', { optional: true }), text('sheet', 'Sheet', '', 'Only for Excel. The first sheet is used when this is empty.', { optional: true })],
  base: () => 'mid://files', auth: { kind: 'headers', headers: () => ({}) },
  lists: [list('Files', 'mid://files/list', 'items', none, 'id,name,bytes'), list('Rows', 'mid://files/rows', 'items', none, 'id,name,status')],
});
