/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/formDefaultReport.test.ts
 */
import assert from 'node:assert/strict';
import {
  canViewRecordMenuItem,
  isFormDefaultTableConfig,
  isRecordMenuComponentConfig,
  listFormSavedReports,
  orphanReportIdsNotOnRecordMenu,
  recordMenuReportIds,
  recordMenuViewFromConfig,
  pickFormDefaultReport,
  recordMenuAccessFromConfig,
  withFormRecordsConfig,
} from '@/lib/formDefaultReport';

assert.equal(isFormDefaultTableConfig({ formId: 'f-1', isFormDefault: true }, 'f-1'), true);
assert.equal(isFormDefaultTableConfig({ form_id: 'f-1', is_form_default: true }, 'f-1'), true);
assert.equal(isFormDefaultTableConfig({ formId: 'f-1', isFormDefault: true }, 'f-2'), false);
assert.equal(isFormDefaultTableConfig({ formId: 'f-1' }, 'f-1'), false);

const marked = withFormRecordsConfig({ title: 'Records' }, 'f-9', true);
assert.equal(marked.formId, 'f-9');
assert.equal(marked.isFormDefault, true);
assert.equal(marked.fromRecordsPage, true);
assert.deepEqual(marked.recordMenuAccess, { userIds: [], groupIds: [], roleIds: [] });

const userSave = withFormRecordsConfig({ title: 'Mine' }, 'f-9', false);
assert.equal(userSave.isFormDefault, false);

const reports = [
  { id: 'user-old', name: 'My view', created_by: 'u-1', updated_at: '2026-01-01T00:00:00Z' },
  { id: 'flagged', name: 'Admin default', created_by: 'admin', updated_at: '2026-02-01T00:00:00Z' },
  { id: 'user-new', name: 'Later view', created_by: 'u-1', updated_at: '2026-04-01T00:00:00Z' },
  { id: 'other-form', name: 'Other form', created_by: 'u-1', updated_at: '2026-05-01T00:00:00Z' },
];
const components = {
  'user-old': [{ type: 'table', config: { formId: 'f-1', fromRecordsPage: true } }],
  flagged: [{ type: 'table', config: { formId: 'f-1', isFormDefault: true, fromRecordsPage: true } }],
  'user-new': [{ type: 'table', config: { formId: 'f-1', fromRecordsPage: true } }],
  'other-form': [{ type: 'table', config: { formId: 'f-2', fromRecordsPage: true } }],
};

assert.equal(pickFormDefaultReport(reports, components, 'f-1')?.id, 'flagged');
assert.equal(pickFormDefaultReport(reports, components, 'f-1', 'user-new')?.id, 'user-new');
assert.equal(
  pickFormDefaultReport([reports[0], reports[2]], components, 'f-1'),
  null,
  'user-saved reports are not the form default',
);

const listed = listFormSavedReports(reports, components, 'f-1', 'u-1').map((row) => row.id);
assert.deepEqual(listed, ['user-new', 'user-old']);

const withDefault = listFormSavedReports(reports, components, 'f-1', 'u-1', { defaultReportId: 'flagged' }).map((row) => row.id);
assert.deepEqual(withDefault, ['flagged', 'user-new', 'user-old']);

const sharedOnly = listFormSavedReports(
  [...reports, { id: 'shared', name: 'Shared view', created_by: 'u-9', updated_at: '2026-06-01T00:00:00Z' }],
  {
    ...components,
    shared: [{ type: 'table', config: { formId: 'f-1', fromRecordsPage: true, recordMenuAccess: { userIds: ['u-1'], groupIds: [], roleIds: [] } } }],
  },
  'f-1',
  'u-1',
  { defaultReportId: 'flagged' },
).map((row) => row.id);
assert.deepEqual(sharedOnly, ['flagged', 'user-new', 'user-old']);

const asAdmin = listFormSavedReports(reports, components, 'f-1', 'u-1', { isAdmin: true, defaultReportId: 'flagged' }).map((row) => row.id);
assert.deepEqual(asAdmin, ['flagged', 'user-new', 'user-old']);

assert.deepEqual(recordMenuAccessFromConfig({ recordMenuAccess: { userIds: ['u-2'] } }).userIds, ['u-2']);
assert.equal(
  canViewRecordMenuItem({
    createdBy: 'u-9',
    currentUserId: 'u-2',
    isAdmin: false,
    access: { userIds: ['u-2'], groupIds: [], roleIds: [] },
  }),
  true,
);
assert.equal(
  canViewRecordMenuItem({
    createdBy: 'u-9',
    currentUserId: 'u-3',
    isAdmin: false,
    access: { userIds: ['u-2'], groupIds: ['g-1'], roleIds: [] },
    viewerGroupIds: ['g-1'],
  }),
  true,
);
assert.equal(
  canViewRecordMenuItem({
    createdBy: 'u-9',
    currentUserId: 'u-3',
    isAdmin: false,
    access: { userIds: [], groupIds: [], roleIds: [] },
  }),
  false,
);

assert.equal(isRecordMenuComponentConfig({ fromRecordsPage: true }), true);
assert.equal(isRecordMenuComponentConfig({ title: 'Chart' }), false);
assert.deepEqual(
  orphanReportIdsNotOnRecordMenu(
    ['menu', 'orphan', 'defaulted'],
    [
      { report_id: 'menu', config: { fromRecordsPage: true } },
      { report_id: 'orphan', config: { title: 'Chart' } },
      { report_id: 'defaulted', config: JSON.stringify({ isFormDefault: true }) },
    ],
  ),
  ['orphan'],
);
assert.deepEqual(
  recordMenuReportIds([
    { report_id: 'menu', config: { fromRecordsPage: true } },
    { report_id: 'orphan', config: { title: 'Chart' } },
    { report_id: 'menu', config: { isFormDefault: true } },
  ]).sort(),
  ['menu'],
);

assert.equal(recordMenuViewFromConfig({ fromRecordsPage: true }), null);
assert.deepEqual(
  recordMenuViewFromConfig({
    recordMenuView: {
      reportIds: ['servers', ''],
      chartLayouts: { servers: { x: 0, y: 0, w: 4, h: 3 }, bad: { x: 'nope' } },
    },
  }),
  { reportIds: ['servers'], chartLayouts: { servers: { x: 0, y: 0, w: 4, h: 3 } } },
);

console.log('formDefaultReport tests passed');
