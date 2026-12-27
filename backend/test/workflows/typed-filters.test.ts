/** Run: npx tsx backend/test/workflows/typed-filters.test.ts */
import assert from 'node:assert/strict';
import { evaluateTypedFilter, operatorsForFieldType, areFilterFieldsCompatible } from '../../src/workflows/automation/typed-filters';
import { compileFilter, compileLinkedRecordFilter, WorkflowFilterCondition } from '../../src/workflows/automation/workflow-filters';
import { loadFilterIdentity } from '../../src/workflows/automation/filter-identity';

let count = 0;
const now = new Date('2026-12-27T10:00:00Z');
function check(actual: unknown, fieldType: string, operator: string, value: unknown, expected: boolean, extra: Record<string, unknown> = {}) {
  const result = evaluateTypedFilter(actual, { fieldType, operator, value, timezone: 'UTC', ...extra }, {
    now, userId: 'u1', groups: ['g1'], recordId: 'r1', recordRef: 'REC-1', recordSubmittedBy: 'u2',
    userGroups: { u1: ['g1'], u2: ['g1', 'g2'], u3: [] },
    groupMembers: { g1: ['u1', 'u2'], g2: ['u2'] },
  });
  assert.equal(result, expected, JSON.stringify({ actual, fieldType, operator, value, extra }));
  count++;
}

check('2026-12-27', 'date', 'equals', '2026-12-27', true);
check('2026-12-27', 'date', 'between', '2026-12-01', true, { valueTo: '2026-12-27' });
check('2026-11-30', 'date', 'not_between', '2026-12-01', true, { valueTo: '2026-12-27' });
check('2026-12-27', 'date', 'current_day', '', true);
check('2026-12-01', 'date', 'current_month', '', true);
check('2026-01-01', 'date', 'current_year', '', true);
check('2025-12-31', 'date', 'current_year', '', false);
check('2026-12-21', 'date', 'current_week', '', true);
check('2026-12-20', 'date', 'last_week', '', true);
check('2026-12-20', 'date', 'last_days', '7', true);
check('2026-12-19', 'date', 'last_days', '7', false);
check('2026-10-27', 'date', 'last_months', '2', true);
check('2025-12-27', 'date', 'last_years', '1', true);
check('2027-01-03', 'date', 'next_days', '7', true);
check('2027-02-27', 'date', 'next_months', '2', true);
check('2028-12-27', 'date', 'next_years', '2', true);
check('2026-12-27T20:00:00Z', 'datetime', 'current_day', '', false, { timezone: 'Asia/Kolkata' });
check('2026-12-27T23:30:00Z', 'datetime', 'between', '2026-12-27', true, { valueTo: '2026-12-27' });
check('2026-12-01', 'date', 'same_month', '2026-12-31', true);
check('09:30', 'time', 'between', '09:00', true, { valueTo: '10:00' });
check({ amount: 15, code: 'USD' }, 'currency', 'between', '10', true, { valueTo: '20' });
check(0, 'number', 'equals', '0', true);
check('hello@example.com', 'email', 'email_domain', 'example.com', true);
check('https://www.example.com/a', 'url', 'url_domain', 'example.com', true);
check(['a', 'b'], 'multi-select', 'contains_all', 'a,b', true);
check(['a'], 'multi-select', 'contains_none', 'b,c', true);
check(false, 'toggle-switch', 'is_false', '', true);
check('', 'toggle-switch', 'is_false', '', false);
check('u1', 'user-picker', 'is_current_user', '', true);
check('u2', 'user-picker', 'user_in_group', 'g2', true);
check('u3', 'user-picker', 'user_not_in_group', 'g2', true);
check('g1', 'group-picker', 'in_current_user_groups', '', true);
check('g2', 'group-picker', 'group_contains_user', 'u2', true);
check({ users: [], groups: ['g1'] }, 'submission-access', 'in_current_user_groups', '', true);
check({ users: [], groups: [] }, 'submission-access', 'is_empty', '', true);
check([{ id: 'r1', submission_ref_id: 'REC-1' }], 'cross-reference', 'equals', 'REC-1', true);
check([{ id: 'r1', submission_ref_id: 'REC-1' }], 'cross-reference', 'is_current_record', '', true);
check([{ name: 'report.PDF', url: 'x' }], 'file', 'file_extension', 'pdf', true);
check('u2', 'user-picker', 'is_record_submitter', '', true);

const records = [
  { id: '1', submission_data: { user: 'u1', date: '2026-12-27' } },
  { id: '2', submission_data: { user: 'u2', date: '2026-12-01' } },
];
const conditions: WorkflowFilterCondition[] = [
  { field: 'user', fieldType: 'user-picker', operator: 'contains_any', valueType: 'parent', parentField: 'owner' },
  { field: 'date', fieldType: 'date', operator: 'between', valueType: 'parent', parentField: 'start', parentFieldTo: 'end' },
];
const match = compileLinkedRecordFilter(
  { conditions, logic: '1 AND 2' },
  { owner: { users: ['u1'], groups: [] }, start: '2026-12-20', end: '2026-12-31' },
);
assert.deepEqual(records.filter(match).map(r => r.id), ['1']);
count++;

const emptySource = compileLinkedRecordFilter(
  { conditions: [{ field: 'user', fieldType: 'user-picker', operator: 'not_equals', valueType: 'parent', parentField: 'owner' }] },
  { owner: '' },
);
assert.equal(records.filter(emptySource).length, 0);
count++;

assert.throws(() => compileFilter({ conditions: [{ field: 'date', fieldType: 'date', operator: 'between', value: '2026-12-31', valueTo: '2026-12-01' }] }));
assert.throws(() => compileFilter({ conditions: [{ field: 'date', fieldType: 'date', operator: 'last_days', value: '-1' }] }));
count += 2;

for (const type of ['text', 'email', 'number', 'date', 'datetime', 'time', 'select', 'multi-select', 'toggle-switch', 'user-picker', 'group-picker', 'submission-access', 'cross-reference', 'file', 'signature', 'checkbox']) {
  const operators = operatorsForFieldType(type);
  assert.equal(new Set(operators.map(o => o.value)).size, operators.length, type);
  for (const o of operators) compileFilter({ conditions: [{ field: 'x', fieldType: type, operator: o.value, value: '' }] });
}
assert.equal(areFilterFieldsCompatible('date', 'number'), false);
assert.equal(areFilterFieldsCompatible('date', 'datetime'), true);
count++;

async function identityTest() {
  const tables: Record<string, any[]> = {
    workflows: [{ id: 'w', organization_id: 'org', created_by: 'u1' }],
    groups: [{ id: 'g1', organization_id: 'org' }, { id: 'g2', organization_id: 'org' }, { id: 'other', organization_id: 'else' }],
    group_memberships: [
      { id: '1', group_id: 'g1', member_id: 'g2', member_type: 'group' },
      { id: '2', group_id: 'g2', member_id: 'u1', member_type: 'user' },
      { id: '3', group_id: 'other', member_id: 'u1', member_type: 'user' },
    ],
  };
  const db = {
    from(table: string) {
      let rows = [...(tables[table] || [])];
      const q: any = {
        select: () => q,
        eq: (k: string, v: unknown) => { rows = rows.filter(r => r[k] === v); return q; },
        in: (k: string, v: unknown[]) => { rows = rows.filter(r => v.includes(r[k])); return q; },
        order: () => q,
        range: (a: number, b: number) => { rows = rows.slice(a, b + 1); return q; },
        maybeSingle: async () => ({ data: rows[0] || null, error: null }),
        then: (resolve: any, reject: any) => Promise.resolve({ data: rows, error: null }).then(resolve, reject),
      };
      return q;
    },
  };
  const identity = await loadFilterIdentity(db, { conditions: [{ field: 'x', operator: 'in_current_user_groups' }] }, { workflowId: 'w' });
  assert.deepEqual((identity.groups || []).sort(), ['g1', 'g2']);
  count++;
}

identityTest().then(() => console.log(`Passed ${count} typed filter checks.`)).catch(error => {
  console.error(error);
  process.exit(1);
});
