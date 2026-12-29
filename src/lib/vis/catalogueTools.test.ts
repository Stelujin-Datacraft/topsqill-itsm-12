import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { CATALOGUE_NAMES } from '../../../backend/src/vis/catalogue/catalogue-names';
import { CATALOGUE_TOOLS, logoOf } from './catalogueTools';

const names = CATALOGUE_TOOLS.map((tool) => tool.name);
assert.equal(names.length, 1325);
assert.equal(new Set(names.map((name) => name.toLowerCase())).size, names.length, 'a tool is listed twice');
assert.equal(new Set(CATALOGUE_TOOLS.map((tool) => tool.slug)).size, names.length, 'two tools share a logo file name');

const setupNames = CATALOGUE_NAMES.map((tool) => tool.name);
for (const name of names) assert.ok(setupNames.includes(name), `${name} is in the catalogue but has no setup`);
for (const name of setupNames) assert.ok(names.includes(name), `${name} can be connected but is not in the catalogue`);

const used = new Set(names.map(logoOf).filter(Boolean));
for (const logo of used) assert.ok(existsSync(`public${logo}`), `${logo} is missing`);
for (const file of readdirSync('public/integration-logos')) {
  assert.ok(used.has(`/integration-logos/${file}`), `${file} is not used`);
  assert.doesNotMatch(readFileSync(`public/integration-logos/${file}`, 'utf8'), /<script|\son\w+=|href="http/i, `${file} is not a plain image`);
}
// Their owners ask for permission first.
for (const name of ['ServiceNow', 'CrowdStrike Falcon', 'Salesforce', 'Slack', 'Tableau', 'Microsoft Teams', 'Microsoft Azure', 'Amazon Web Services']) {
  assert.equal(logoOf(name), null, `${name} needs permission before its logo is shown`);
}
console.log(`catalogue tools: ${names.length} tools, ${used.size} logos`);
