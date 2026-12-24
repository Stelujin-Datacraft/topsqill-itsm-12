/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/solutions/objectHierarchy.test.ts
 */
import assert from 'node:assert/strict';
import {
  dashboardFormId,
  formIdFromReportConfig,
  groupChildrenByForm,
  uniqueOwner,
  workflowFormId,
} from '@/lib/solutions/objectHierarchy';

assert.equal(uniqueOwner(['a', 'a']), 'a');
assert.equal(uniqueOwner(['a', 'b']), null);
assert.equal(uniqueOwner([null, 'a']), 'a');
assert.equal(uniqueOwner([]), null);

assert.equal(formIdFromReportConfig({ formId: 'f-1' }), 'f-1');
assert.equal(formIdFromReportConfig({ form_id: 'f-2' }), 'f-2');
assert.equal(formIdFromReportConfig({}), null);

assert.equal(
  workflowFormId({ id: 'w-owned', formId: 'f-owned' }, new Map([['w-owned', ['f-other']]])),
  'f-owned',
  'stored form_id wins over triggers',
);
assert.equal(
  workflowFormId({ id: 'w-one', formId: null }, new Map([['w-one', ['f-1', 'f-1']]])),
  'f-1',
);
assert.equal(
  workflowFormId({ id: 'w-two', formId: null }, new Map([['w-two', ['f-1', 'f-2']]])),
  null,
  'do not guess when a workflow triggers from two forms',
);

assert.equal(dashboardFormId({ id: 'd-owned', formId: 'f-d' }, new Map()), 'f-d');
assert.equal(dashboardFormId({ id: 'd-mix', formId: null }, new Map([['d-mix', ['f-1', 'f-2']]])), null);

const tree = groupChildrenByForm({
  formIds: ['f-incident', 'f-change'],
  workflows: [
    { id: 'w-inc', name: 'Incident flow', formId: 'f-incident' },
    { id: 'w-project', name: 'Project-only flow', formId: null },
  ],
  triggers: [{ workflowId: 'w-project', formId: null }],
  dashboards: [
    { id: 'd-inc', name: 'Incident ops', formId: null },
    { id: 'd-shared', name: 'Mixed', formId: null },
  ],
  reports: [
    { id: 'r-open', name: 'Open incidents', dashboardId: 'd-inc' },
    { id: 'r-a', name: 'A', dashboardId: 'd-shared' },
    { id: 'r-b', name: 'B', dashboardId: 'd-shared' },
    { id: 'r-menu', name: 'Incident records', dashboardId: null },
  ],
  componentFormIds: [
    { reportId: 'r-open', formId: 'f-incident' },
    { reportId: 'r-a', formId: 'f-incident' },
    { reportId: 'r-b', formId: 'f-change' },
    { reportId: 'r-menu', formId: 'f-incident' },
  ],
});

const incident = tree.get('f-incident')!;
assert.equal(incident.workflows.length, 1);
assert.equal(incident.workflows[0].name, 'Incident flow');
assert.equal(incident.dashboards.length, 1);
assert.equal(incident.dashboards[0].name, 'Incident ops');
assert.equal(incident.dashboards[0].reports[0].name, 'Open incidents');
assert.equal(incident.recordMenus.length, 1);
assert.equal(incident.recordMenus[0].name, 'Incident records');

const change = tree.get('f-change')!;
assert.equal(change.workflows.length, 0);
assert.equal(change.dashboards.length, 0, 'ambiguous dashboards stay on the project Reports page');

console.log('object hierarchy tests passed');
