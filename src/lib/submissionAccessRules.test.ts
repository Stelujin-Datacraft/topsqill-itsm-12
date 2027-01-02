/** Run: npx tsx --tsconfig tsconfig.app.json src/lib/submissionAccessRules.test.ts */
import assert from 'node:assert/strict';
import {
  accessLevelFromFilters,
  configuredAccessRules,
  evaluateAccessRule,
  submissionAccessRulesError,
  type SubmissionAccessFilterRule,
} from './submissionAccessRules';

const fields = [
  { id: 'status', type: 'select', label: 'Status' },
  { id: 'priority', type: 'select', label: 'Priority' },
  { id: 'title', type: 'text', label: 'Title' },
];

const rule = (
  accessLevel: SubmissionAccessFilterRule['accessLevel'],
  logicExpression: string,
  conditions: SubmissionAccessFilterRule['conditions'],
): SubmissionAccessFilterRule => ({
  id: logicExpression,
  accessLevel,
  logicExpression,
  conditions,
});

const typed = (fieldId: string, operator: string, value: string, fieldType = 'select') => ({
  id: `${fieldId}-${operator}`,
  fieldId,
  typed: true as const,
  fieldType,
  operator,
  value,
});

assert.deepEqual(configuredAccessRules({}), []);
assert.deepEqual(configuredAccessRules({ accessRules: [] }), []);

assert.equal(
  accessLevelFromFilters({ accessLevel: 'edit' }, { status: 'Open' }, fields),
  'edit',
);
assert.equal(
  accessLevelFromFilters({}, { status: 'Open' }, fields),
  'view',
);

const openView = rule('view', '1', [typed('status', 'equals', 'Open')]);
const highEdit = rule('edit', '1 AND 2', [
  typed('status', 'equals', 'Open'),
  typed('priority', 'equals', 'High'),
]);
const eitherAdmin = rule('admin', '1 OR 2', [
  typed('status', 'equals', 'Closed'),
  typed('priority', 'equals', 'High'),
]);

const openHigh = { status: 'Open', priority: 'High', title: 'Printer' };
const openLow = { status: 'Open', priority: 'Low', title: 'Printer' };
const closedHigh = { status: 'Closed', priority: 'High', title: 'Printer' };

assert.equal(evaluateAccessRule(highEdit, openHigh, fields), true);
assert.equal(evaluateAccessRule(highEdit, openLow, fields), false);
assert.equal(evaluateAccessRule(eitherAdmin, closedHigh, fields), true);
assert.equal(evaluateAccessRule(eitherAdmin, openLow, fields), false);

assert.equal(
  accessLevelFromFilters({ accessLevel: 'admin', accessRules: [openView, highEdit] }, openLow, fields),
  'view',
);
assert.equal(
  accessLevelFromFilters({ accessLevel: 'view', accessRules: [openView, highEdit] }, openHigh, fields),
  'edit',
);
assert.equal(
  accessLevelFromFilters({ accessLevel: 'edit', accessRules: [openView, eitherAdmin] }, closedHigh, fields),
  'admin',
);
assert.equal(
  accessLevelFromFilters({ accessLevel: 'admin', accessRules: [highEdit] }, openLow, fields),
  null,
);

const notHigh = rule('view', 'NOT 1', [typed('priority', 'equals', 'High')]);
assert.equal(evaluateAccessRule(notHigh, openLow, fields), true);
assert.equal(evaluateAccessRule(notHigh, openHigh, fields), false);

assert.equal(submissionAccessRulesError(undefined), null);
assert.equal(submissionAccessRulesError([openView], fields), null);
assert.match(submissionAccessRulesError([{ id: 'x', conditions: [], logicExpression: '1', accessLevel: 'view' }]) || '', /condition/);
assert.match(
  submissionAccessRulesError([{ ...openView, logicExpression: '1 AND' }]) || '',
  /operator|expression|end/i,
);

console.log('submissionAccessRules tests passed');
