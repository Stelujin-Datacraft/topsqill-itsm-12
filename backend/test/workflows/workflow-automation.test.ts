import assert from 'assert';
import { hasWorkflowSchedule, nextScheduleRun, withoutWorkflowSchedule, WorkflowSchedule } from '../../src/workflows/automation/workflow-schedule';
import { compileFilter } from '../../src/workflows/automation/workflow-filters';
import { executeWorkflowSql } from '../../src/workflows/automation/workflow-sql';

const after = new Date('2026-12-27T10:00:30Z');
const cases: Array<[WorkflowSchedule, string]> = [
  [{ frequency: 'minutely', interval: 5, timezone: 'UTC' }, '2026-12-27T10:05:00.000Z'],
  [{ frequency: 'hourly', interval: 2, minute: 15, timezone: 'UTC' }, '2026-12-27T10:15:00.000Z'],
  [{ frequency: 'daily', time: '09:00', timezone: 'Asia/Kolkata' }, '2026-12-28T03:30:00.000Z'],
  [{ frequency: 'monthly', dayOfMonth: -1, time: '09:00', timezone: 'UTC' }, '2026-12-31T09:00:00.000Z'],
  [{ frequency: 'quarterly', quarterMonth: 1, dayOfMonth: 1, time: '08:00', timezone: 'UTC' }, '2027-01-01T08:00:00.000Z'],
  [{ frequency: 'annually', month: 2, dayOfMonth: 29, time: '12:00', timezone: 'UTC' }, '2027-02-28T12:00:00.000Z'],
  [{ frequency: 'once', date: '2027-01-05', time: '14:30', timezone: 'Asia/Kolkata' }, '2027-01-05T09:00:00.000Z'],
];
for (const [schedule, expected] of cases) {
  assert.equal(nextScheduleRun(schedule, after)?.toISOString(), expected, JSON.stringify(schedule));
}
assert.equal(nextScheduleRun({ frequency: 'once', date: '2020-01-01', time: '09:00' }, after), null);
assert.equal(nextScheduleRun({ frequency: 'daily', time: '09:00', endDate: '2026-12-01' }, after), null);
assert.throws(() => nextScheduleRun({ frequency: 'minutely', interval: 0 }, after));

assert(hasWorkflowSchedule({ triggerType: 'schedule' }));
assert(hasWorkflowSchedule({ triggerType: 'form_submission', scheduleEnabled: true }));
assert(!hasWorkflowSchedule({ triggerType: 'form_submission', schedule: cases[0][0] }));
assert.deepEqual(withoutWorkflowSchedule({ triggerType: 'form_submission', triggerFormId: 'f', scheduleEnabled: true, schedule: cases[0][0], scheduleRunMode: 'records', scheduleFilter: {} }),
  { triggerType: 'form_submission', triggerFormId: 'f' });
assert.deepEqual(withoutWorkflowSchedule({ triggerType: 'schedule', schedule: cases[0][0] }), { triggerType: 'manual' });

const conditions = [
  { field: 'dept', operator: 'equals', value: 'IT' },
  { field: 'status', operator: 'equals', value: 'Open' },
  { field: 'dept', operator: 'equals', value: 'Finance' },
];
const match = compileFilter({ conditions, logic: '(1 AND 2) OR 3' });
const rec = (dept: string, status: string) => ({ submission_data: { dept, status } });
assert(match(rec('IT', 'Open')));
assert(!match(rec('IT', 'Closed')));
assert(match(rec('Finance', 'Closed')));
assert(compileFilter({ conditions: conditions.slice(0, 1), logic: 'NOT 1' })(rec('HR', 'Open')));
assert.throws(() => compileFilter({ conditions, logic: '1 AND (' }));
assert.throws(() => compileFilter({ conditions, logic: '4' }));

async function sqlTests() {
  const tables: Record<string, any[]> = {
    forms: [{ id: 'form-1', name: 'Assets', project_id: 'project-1' }],
    form_fields: [
      { id: 'title', form_id: 'form-1', label: 'Title', field_type: 'text' },
      { id: 'count', form_id: 'form-1', label: 'Count', field_type: 'number' },
    ],
    form_submissions: [
      { id: 'r1', form_id: 'form-1', submission_ref_id: 'A-1', submission_data: { title: 'Laptop', count: 2 } },
      { id: 'r2', form_id: 'form-1', submission_ref_id: 'A-2', submission_data: { title: 'Monitor', count: 3 } },
    ],
  };
  const db = {
    from(table: string) {
      let operation = 'select';
      let payload: any;
      const filters: Array<[string, any]> = [];
      const result = () => {
        let data = tables[table].filter(r => filters.every(([k, v]) => r[k] === v));
        if (operation === 'update') data.forEach(r => Object.assign(r, payload));
        if (operation === 'insert') {
          data = payload.map((p: any, i: number) => ({ id: `new-${i}`, submission_ref_id: `N-${i}`, ...p }));
          tables[table].push(...data);
        }
        return { data, error: null };
      };
      const q: any = {
        select: () => q,
        order: () => q,
        eq: (k: string, v: any) => { filters.push([k, v]); return q; },
        update: (p: any) => { operation = 'update'; payload = p; return q; },
        insert: (p: any) => { operation = 'insert'; payload = p; return q; },
        range: async (a: number, b: number) => { const r = result(); return { ...r, data: r.data.slice(a, b + 1) }; },
        then: (resolve: any, reject: any) => Promise.resolve(result()).then(resolve, reject),
      };
      return q;
    },
  };
  const ctx = { db, workflow: { id: 'w', project_id: 'project-1', created_by: 'u' }, record: tables.form_submissions[0] };
  const selected = await executeWorkflowSql('SELECT SUM("Count") AS total FROM "Assets"', ctx);
  assert.deepEqual(selected.rows, [[5]]);
  await executeWorkflowSql(`UPDATE FORM "Assets" SET "Title" = 'Changed' WHERE id = {{submission_id}}`, ctx);
  assert.equal(tables.form_submissions[0].submission_data.title, 'Changed');
  assert.equal(tables.form_submissions[1].submission_data.title, 'Monitor');
  await executeWorkflowSql(`INSERT INTO "Assets" ("Title", "Count") VALUES ('Printer', 1)`, ctx);
  assert.equal(tables.form_submissions.length, 3);
  await assert.rejects(() => executeWorkflowSql('UPDATE FORM "Assets" SET "Title" = \'All\'', ctx));
  await assert.rejects(() => executeWorkflowSql('DELETE FROM "Assets"', ctx));
  await assert.rejects(() => executeWorkflowSql('SELECT * FROM "Other project form"', ctx));
  console.log('Workflow automation tests passed');
}
sqlTests().catch(e => { console.error(e); process.exit(1); });
