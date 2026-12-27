/* eslint-disable @typescript-eslint/no-explicit-any -- Test fixtures for form data. */
/** Run: npx tsx --tsconfig tsconfig.app.json src/lib/form-conditions.test.ts */
import assert from 'node:assert/strict';
import { RuleProcessor } from '../utils/ruleProcessor';
import {
  compatibleConditionFields, conditionOperators, evaluateFormCondition, formConditionError,
} from './form-conditions';
import { isLifecycleFieldVisible } from './lifecycleVisibility';
import { evaluateQueryCondition, inferQueryColumnType } from './query-result-filters';

const identity = {
  userId: 'u1', groups: ['g1'], userGroups: { u1: ['g1'] }, groupMembers: { g1: ['u1'] },
  now: new Date('2026-06-15T12:00:00Z'),
};
const data = {
  text: 'Printer issue', email: 'a@example.com', url: 'https://example.com/help',
  number: 0, date: '2026-06-15', otherDate: '2026-06-15', time: '09:30',
  select: 'open', multi: ['a', 'b'], flag: false, user: 'u1', group: 'g1',
  access: { users: ['u1'], groups: [] }, ref: 'r1', file: [{ name: 'report.pdf' }],
};
const types: Record<string, string> = {
  text: 'text', email: 'email', url: 'url', number: 'number', date: 'date', otherDate: 'date',
  time: 'time', select: 'select', multi: 'multi-select', flag: 'toggle-switch',
  user: 'user-picker', group: 'group-picker', access: 'submission-access',
  ref: 'cross-reference', file: 'file',
};
const fields: any[] = Object.entries(types).map(([id, type]) => ({ id, type, label: id }));
const c = (fieldId: string, operator: string, value: any = '', extra: Record<string, any> = {}): any => ({
  type: 'single', typed: true, fieldId, fieldType: types[fieldId], operator, value, timezone: 'UTC', ...extra,
});

const cases: any[] = [
  c('text', 'contains', 'printer'),
  c('email', 'email_domain', 'example.com'),
  c('url', 'url_domain', 'example.com'),
  c('number', 'equals', '0'),
  c('date', 'current_day'),
  c('date', 'current_month'),
  c('date', 'current_year'),
  c('date', 'between', '2026-06-01', { valueTo: '2026-06-30' }),
  c('date', 'last_days', '3'),
  c('date', 'next_months', '1'),
  c('date', 'equals', '', { compareToField: 'otherDate' }),
  c('time', 'less_than', '10:00'),
  c('select', 'in', 'open,closed'),
  c('multi', 'contains_all', 'a,b'),
  c('flag', 'is_false'),
  c('user', 'is_current_user'),
  c('user', 'user_in_group', 'g1'),
  c('group', 'in_current_user_groups'),
  c('group', 'group_contains_user', 'u1'),
  c('access', 'is_current_user'),
  c('ref', 'equals', 'r1'),
  c('file', 'file_extension', 'pdf'),
];

for (const condition of cases) {
  assert.ok(conditionOperators(condition.fieldType).some(o => o.value === condition.operator),
    `${condition.fieldType} offers ${condition.operator}`);
  assert.equal(evaluateFormCondition(condition, (data as any)[condition.fieldId], data, identity), true,
    JSON.stringify(condition));
  const rule: any = { id: 'r', isActive: true, action: 'preventSubmit', actionValue: 'Blocked',
    conditions: [condition], logicExpression: '1' };
  assert.equal(RuleProcessor.preventSubmitMessages([rule], data, fields, identity).length, 1,
    `form rule: ${JSON.stringify(condition)}`);
  const fieldRule: any = { id: 'f', isActive: true, conditions: [condition], logicExpression: '1' };
  assert.equal(RuleProcessor.evaluateFieldRuleExpression(fieldRule, data, fields, identity), true,
    `field rule: ${JSON.stringify(condition)}`);
}

const legacy: any = {
  id: 'legacy', isActive: true, action: 'preventSubmit',
  conditions: [{ type: 'single', fieldId: 'text', operator: '==', value: 'Printer issue' }],
};
assert.equal(RuleProcessor.preventSubmitMessages([legacy], data, fields, identity).length, 1);
assert.equal(formConditionError([c('date', 'between', '2026-06-01')]) !== null, true);
assert.equal(formConditionError([c('date', 'current_day')]), null);
assert.deepEqual(compatibleConditionFields(fields, 'date', 'equals', 'date').map(f => f.id), ['otherDate']);

const lifecycle: any = {
  id: 'life', label: 'Lifecycle', type: 'select',
  customConfig: { displayAsLifecycle: true, showWithoutCondition: false, lifecycleVisibilityCondition: c('user', 'is_current_user') },
};
assert.equal(isLifecycleFieldVisible(lifecycle, data, identity, fields), true);
assert.equal(isLifecycleFieldVisible(lifecycle, { ...data, user: 'u2' }, identity, fields), false);
lifecycle.customConfig.lifecycleVisibilityCondition = { fieldId: 'select', operator: '==', value: 'open' };
assert.equal(isLifecycleFieldVisible(lifecycle, data, identity, fields), true);

assert.equal(inferQueryColumnType('created', ['2026-01-01']), 'date');
assert.equal(inferQueryColumnType('amount', [1, 2]), 'number');
assert.equal(inferQueryColumnType('assigned_to', ['u1']), 'user-picker');
assert.equal(inferQueryColumnType('title', ['123abc']), 'text');
assert.equal(evaluateQueryCondition(
  { typed: true, field: 'date', fieldType: 'date', operator: 'current_month' },
  { date: '2026-06-01' }, {}, identity,
), true);
assert.equal(evaluateQueryCondition(
  { typed: true, field: 'title', fieldType: 'text', operator: 'equals', compareToField: 'form:text' },
  { title: 'Printer issue' }, data, identity,
), true);
assert.equal(evaluateQueryCondition(
  { typed: true, field: 'a', fieldType: 'number', operator: 'equals', compareToField: 'column:b' },
  { a: 1, b: 2 }, {}, identity,
), false);
assert.equal(evaluateQueryCondition(
  { typed: true, field: 'a', fieldType: 'number', operator: 'equals', value: '' },
  { a: 1 }, {}, identity,
), true);

console.log(`Form conditions: ${cases.length} field-type cases, legacy rules, lifecycle and query filters passed`);
