/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/query-names.test.ts
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FieldDefinition, FormDefinition } from '@/services/schemaCache';
import { QUERY_SYSTEM_COLUMNS } from '@/lib/field-query-scope';
import { buildQueryNameCatalog, identityIds, queryNameLabels, readableMessage, readableQuery, resolveQueryNames } from '@/lib/query-names';

const field = (label: string, type = 'text', options?: unknown[]): FieldDefinition => ({ id: randomUUID(), label, type, options });
const form = (name: string, fields: FieldDefinition[]): FormDefinition =>
  ({ id: randomUUID(), name, fields: Object.fromEntries(fields.map(f => [f.id, f])), systemColumns: QUERY_SYSTEM_COLUMNS });

const env = field('Environment', 'select', [{ id: 'opt-production', value: 'prod', label: 'Production' }, { id: 'opt-dev', value: 'dev', label: 'Development' }]);
const name = field('Name');
const owner = field('Owner', 'user-picker');
const xref = field('Asset Type', 'cross-reference');
const typeName = field('Name');
const assets = form('Asset Register', [env, name, owner, xref]);
const types = form('Asset Type Register', [typeName]);
const hidden = form('Hidden', [field('Secret')]);
const user = { id: randomUUID(), name: 'Asha Rao', email: 'asha@example.com' };
const group = { id: randomUUID(), name: 'Admins' };

const catalog = buildQueryNameCatalog({
  forms: { [assets.id]: assets, [types.id]: types, [hidden.id]: hidden },
  writable: [assets, types],
  currentFormId: assets.id,
  users: [user],
  groups: [group],
});

const stored = `SELECT FIELD("${env.id}")\nFROM "${assets.id}"\nWHERE FIELD("${env.id}") = OPTION("${env.id}", "opt-production")`;
const readable = 'SELECT FIELD("Environment")\nFROM "Asset Register"\nWHERE FIELD("Environment") = OPTION("Environment", "Production")';
assert.equal(readableQuery(stored, catalog), readable);
assert.equal(resolveQueryNames(readable, catalog), stored);
assert.equal(resolveQueryNames(stored, catalog), stored);
assert.equal(resolveQueryNames('select field(\'environment\') from "asset register"', catalog), `select field('${env.id}') from "${assets.id}"`);

const joined = `SELECT FIELD("${name.id}"), linked.FIELD("${typeName.id}")\nFROM "${assets.id}"\nLEFT JOIN "${types.id}" AS linked ON FIELD("${xref.id}") = linked.submission_id`;
const joinedReadable = readableQuery(joined, catalog);
assert.match(joinedReadable, /linked\.FIELD\("Name"\)/);
assert.equal(resolveQueryNames(joinedReadable, catalog), joined);

const cross = `SELECT FIELD("${typeName.id}") FROM "${assets.id}"`;
assert.equal(readableQuery(cross, catalog), 'SELECT FIELD("Asset Type Register.Name") FROM "Asset Register"');
assert.equal(resolveQueryNames(readableQuery(cross, catalog), catalog), cross);

const linked = `SELECT * FROM "${types.id}" WHERE LINKED("${xref.id}") AND FIELD("${typeName.id}") = CURRENT("${name.id}")`;
assert.equal(resolveQueryNames(readableQuery(linked, catalog), catalog), linked);

const people = `SELECT * FROM "${assets.id}" WHERE FIELD("${owner.id}") IN (USER("${user.id}"), GROUP("${group.id}"))`;
assert.match(readableQuery(people, catalog), /USER\("Asha Rao"\), GROUP\("Admins"\)/);
assert.equal(resolveQueryNames(people.replace(user.id, 'asha@example.com'), catalog), people);
assert.deepEqual(identityIds(people, 'USER'), [user.id]);

const update = `UPDATE FORM "${assets.id}" SET FIELD("${env.id}") = OPTION("${env.id}", "opt-dev") WHERE submission_id = @submission_id`;
assert.equal(resolveQueryNames(readableQuery(update, catalog), catalog), update);

assert.equal(resolveQueryNames('SELECT * FROM "Hidden"', catalog), 'SELECT * FROM "Hidden"');
assert.equal(readableQuery(`SELECT * FROM "${hidden.id}"`, catalog), 'SELECT * FROM "Hidden"');
assert.equal(resolveQueryNames(`SELECT FIELD("Unknown") FROM "${assets.id}"`, catalog), `SELECT FIELD("Unknown") FROM "${assets.id}"`);
assert.equal(resolveQueryNames(`SELECT * FROM "${assets.id}" WHERE FIELD("${name.id}") = 'Name'`, catalog), `SELECT * FROM "${assets.id}" WHERE FIELD("${name.id}") = 'Name'`);
assert.equal(queryNameLabels(`"${assets.id}"`, catalog)[0].label, 'Asset Register');
assert.equal(readableMessage(`Field ${env.id} failed`, catalog), 'Field Environment failed');

console.log('query-names tests passed');
