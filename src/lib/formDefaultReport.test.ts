/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/formDefaultReport.test.ts
 */
import assert from 'node:assert/strict';
import {
  isFormDefaultTableConfig,
  pickFormDefaultReport,
  withFormDefaultConfig,
} from '@/lib/formDefaultReport';

assert.equal(isFormDefaultTableConfig({ formId: 'f-1', isFormDefault: true }, 'f-1'), true);
assert.equal(isFormDefaultTableConfig({ form_id: 'f-1', is_form_default: true }, 'f-1'), true);
assert.equal(isFormDefaultTableConfig({ formId: 'f-1', isFormDefault: true }, 'f-2'), false);
assert.equal(isFormDefaultTableConfig({ formId: 'f-1' }, 'f-1'), false);

const marked = withFormDefaultConfig({ title: 'Records' }, 'f-9');
assert.equal(marked.formId, 'f-9');
assert.equal(marked.isFormDefault, true);
assert.equal(marked.title, 'Records');

const reports = [
  { id: 'old', name: 'Asset Type Data Table', updated_at: '2026-01-01T00:00:00Z' },
  { id: 'flagged', name: 'Asset Type Data Table', updated_at: '2026-02-01T00:00:00Z' },
  { id: 'custom', name: 'Custom analysis', updated_at: '2026-03-01T00:00:00Z' },
  { id: 'newer-table', name: 'Asset Type Data Table', updated_at: '2026-04-01T00:00:00Z' },
];
const components = {
  old: [{ type: 'table', config: { formId: 'f-1' } }],
  flagged: [{ type: 'table', config: { formId: 'f-1', isFormDefault: true } }],
  custom: [{ type: 'table', config: { formId: 'f-1' } }],
  'newer-table': [{ type: 'table', config: { formId: 'f-1' } }],
};

assert.equal(
  pickFormDefaultReport(reports, components, 'f-1')?.id,
  'flagged',
  'flagged default wins over a newer unflagged table report',
);
assert.equal(
  pickFormDefaultReport(reports, components, 'f-1', 'newer-table')?.id,
  'newer-table',
  'stored form default id wins',
);
assert.equal(
  pickFormDefaultReport(
    [reports[0], reports[3]],
    { old: components.old, 'newer-table': components['newer-table'] },
    'f-1',
  )?.id,
  'newer-table',
  'without a flag, use the most recently updated “Data Table” report for the form',
);
assert.equal(
  pickFormDefaultReport(
    [reports[2]],
    { custom: components.custom },
    'f-1',
  ),
  null,
  'do not treat an unrelated table report as the form default',
);
assert.equal(pickFormDefaultReport(reports, components, 'missing'), null);

console.log('formDefaultReport tests passed');
