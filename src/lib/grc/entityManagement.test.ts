/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/grc/entityManagement.test.ts
 */
import assert from 'node:assert/strict';
import {
  ENTITY_CALCULATIONS,
  ENTITY_MANAGEMENT_FORMS,
  ENTITY_MANAGEMENT_REFERENCE_IDS,
  ENTITY_REFERENCE_ID,
  ENTITY_ROLE_SPECS,
  isEntityManagementReference,
} from '@/lib/grc/entityManagementCatalog';
import { provisionEntityManagementIfMissing } from '@/lib/grc/provisionEntityManagement';
import { resolveCalculationQuery } from '@/lib/grc/assetScoring';

function memoryClient() {
  const tables: Record<string, any[]> = {
    forms: [],
    form_fields: [],
    solutions: [],
    solution_forms: [],
    roles: [],
    groups: [],
    role_permissions: [],
    workflows: [],
    workflow_nodes: [],
    workflow_connections: [],
    workflow_triggers: [],
    dashboards: [],
    reports: [],
    report_components: [],
    form_submissions: [],
  };
  function from(table: string) {
    if (!tables[table]) tables[table] = [];
    const filters: Array<(row: any) => boolean> = [];
    const api: any = {
      select() { return api; },
      eq(column: string, value: unknown) {
        filters.push((row) => row[column] === value);
        return api;
      },
      limit() { return api; },
      insert(payload: any) {
        const rows = (Array.isArray(payload) ? payload : [payload]).map((row) => ({
          ...row,
          id: row.id || crypto.randomUUID(),
        }));
        tables[table].push(...rows);
        const inserted = { data: rows, error: null };
        return {
          select() {
            return { single: async () => ({ data: rows[0], error: null }) };
          },
          then(resolve: (value: typeof inserted) => unknown) {
            return Promise.resolve(inserted).then(resolve);
          },
        };
      },
      upsert(payload: any) {
        const rows = Array.isArray(payload) ? payload : [payload];
        for (const row of rows) {
          const existing = tables[table].find((item) => item.form_id && item.form_id === row.form_id);
          if (existing) Object.assign(existing, row);
          else tables[table].push({ ...row, id: row.id || crypto.randomUUID() });
        }
        return Promise.resolve({ data: rows, error: null });
      },
      update(payload: any) {
        return {
          eq(column: string, value: unknown) {
            const row = tables[table].find((item) => item[column] === value);
            if (row) Object.assign(row, payload);
            return Promise.resolve({ data: row, error: null });
          },
        };
      },
      delete() {
        return {
          eq(column: string, value: unknown) {
            tables[table] = tables[table].filter((row) => row[column] !== value);
            return Promise.resolve({ error: null });
          },
        };
      },
      then(resolve: (value: { data: any[]; error: null }) => unknown) {
        const data = tables[table].filter((row) => filters.every((filter) => filter(row)));
        return Promise.resolve({ data, error: null }).then(resolve);
      },
    };
    return api;
  }
  return { from, tables };
}

assert.equal(ENTITY_MANAGEMENT_FORMS.length, 6);
assert.equal(ENTITY_MANAGEMENT_REFERENCE_IDS.length, 6);
assert.equal(ENTITY_MANAGEMENT_FORMS.some((form) => form.name === 'Assessment Pack' || form.name === 'Scope Assignment'), false);
assert.equal(isEntityManagementReference(ENTITY_REFERENCE_ID), true);
assert.equal(ENTITY_ROLE_SPECS.length, 6);

const entity = ENTITY_MANAGEMENT_FORMS.find((form) => form.referenceId === ENTITY_REFERENCE_ID)!;
assert.equal(entity.fields.find((field) => field.label === 'Lifecycle Status')?.lifecycle, true);
assert.equal(entity.fields.find((field) => field.label === 'Entity Evidence')?.type, 'file');
assert.equal(entity.fields.find((field) => field.label === 'Downstream Relationships')?.type, 'child-cross-reference');
assert.equal(entity.fields.find((field) => field.label === 'Entity Classes')?.type, 'cross-reference');
assert.equal(entity.fields.find((field) => field.label === 'Refers to Existing Record')?.type, 'select');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Entity Class')?.previousName, 'Entity Type');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Entity Type')?.previousName, 'Entity Group');
assert.ok(ENTITY_CALCULATIONS.some((calc) => calc.query.includes('LINKED(')));
assert.ok(ENTITY_CALCULATIONS.every((calc) => calc.query.includes('UPDATE FORM')));

for (const form of ENTITY_MANAGEMENT_FORMS) {
  assert.equal(form.fields.filter((field) => field.key === 'lifecycle_status').length, 1, form.name);
}

const input = { organizationId: 'org-1', projectId: 'project-1', createdBy: 'user-1' };
const db = memoryClient();
const assetFormId = 'asset-form';
db.tables.forms.push({
  id: assetFormId,
  project_id: input.projectId,
  reference_id: 'grc.asset-register',
  name: 'Asset Register',
  pages: JSON.stringify([{ id: 'page-classification-and-location', name: 'Classification and Location', order: 0, fields: [] }]),
});
for (const [key, label] of [['asset_id', 'Asset ID'], ['asset_name', 'Asset Name'], ['asset_owner', 'Asset Owner'], ['asset_criticality', 'Asset Criticality']] as const) {
  db.tables.form_fields.push({
    id: `asset-${key}`,
    form_id: assetFormId,
    label,
    field_type: key === 'asset_criticality' ? 'select' : 'text',
    custom_config: JSON.stringify({ libraryKey: key }),
    field_order: db.tables.form_fields.length,
  });
}
const created = await provisionEntityManagementIfMissing(db, input);
assert.deepEqual(created.createdReferenceIds, ENTITY_MANAGEMENT_FORMS.map((form) => form.referenceId));
assert.equal(db.tables.forms.length, 7);
assert.equal(db.tables.solutions[0].name, 'Entity Management');
assert.equal(db.tables.solution_forms.length, 6);
assert.equal(db.tables.roles.length, 6);
assert.equal(db.tables.groups.length, 6);
assert.equal(db.tables.workflows.length, 14);
assert.equal(db.tables.dashboards.length, 6);
assert.equal(db.tables.reports.length, 60);
assert.equal(db.tables.report_components.length, 60);
assert.equal(db.tables.form_submissions.length, 16);
assert.equal(db.tables.forms.find((row) => row.reference_id === 'grc.entity-type')?.name, 'Entity Class');
assert.equal(db.tables.forms.find((row) => row.reference_id === 'grc.entity-group')?.name, 'Entity Type');
assert.ok(db.tables.form_fields.some((row) => row.form_id === assetFormId && row.label === 'Scoped Entities'));
assert.ok(db.tables.workflows.some((row) => row.reference_id === 'grc.entity.agent.critical-asset-daily'));
const submitAgent = db.tables.workflows.find((row) => row.reference_id === 'grc.entity.agent.critical-asset-submit');
const submitCondition = db.tables.workflow_nodes.find((row) => row.workflow_id === submitAgent.id && row.node_type === 'condition');
const submitConfig = typeof submitCondition.config === 'string' ? JSON.parse(submitCondition.config) : submitCondition.config;
assert.equal(submitConfig.enhancedCondition.conditions.length, 2);
assert.equal(submitConfig.enhancedCondition.conditions[1].fieldLevelCondition.operator, 'is_empty');
assert.equal(submitConfig.enhancedCondition.conditions[1].fieldLevelCondition.fieldLabel, 'Scoped Entities');
assert.equal(db.tables.forms.some((row) => row.reference_id === 'grc.entity-assessment-pack' || row.reference_id === 'grc.entity-scope-assignment'), false);
assert.equal(db.tables.form_fields.some((row) => row.label === 'Assessment Packs' || row.label === 'Scope Assignments'), false);
assert.equal(db.tables.dashboards.every((row) => Boolean(row.form_id)), true);
assert.equal(db.tables.workflows.every((row) => Boolean(row.form_id)), true);

const entityForm = db.tables.forms.find((row) => row.reference_id === ENTITY_REFERENCE_ID);
const lifecycle = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Lifecycle Status');
assert.equal(JSON.parse(lifecycle.custom_config).displayAsLifecycle, true);
const child = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Downstream Relationships');
assert.ok(JSON.parse(child.custom_config).parentFieldId);
const scoreQuery = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Rolled-up Score Calculation');
assert.match(JSON.parse(scoreQuery.custom_config).query, /LINKED/);
assert.equal(JSON.parse(scoreQuery.custom_config).executeOn, 'linked-change');
const relationshipForm = db.tables.forms.find((row) => row.reference_id === 'grc.entity-relationship');
const childScoreQuery = db.tables.form_fields.find((row) => row.form_id === relationshipForm.id && JSON.parse(row.custom_config).libraryKey === 'calc_child_entity_score');
const rolledUpField = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Rolled-up Score');
assert.ok(rolledUpField);
assert.ok(JSON.parse(childScoreQuery.custom_config).query.includes(rolledUpField.id));

const previousChildQuery = ENTITY_CALCULATIONS.find((calc) => calc.key === 'calc_child_entity_score')?.previousQuery;
const formsByReference = new Map(db.tables.forms.map((row) => [row.reference_id, row]));
const fieldId = (key: string, referenceId?: string) => {
  const formId = formsByReference.get(referenceId || 'grc.entity-relationship')?.id;
  const row = db.tables.form_fields.find((field) => field.form_id === formId && JSON.parse(field.custom_config).libraryKey === key);
  return row?.id;
};
const resolvedPrevious = resolveCalculationQuery(previousChildQuery || '', {
  formId: (referenceId) => (referenceId ? formsByReference.get(referenceId)?.id : relationshipForm.id),
  fieldId,
});
const childScoreConfig = JSON.parse(childScoreQuery.custom_config);
childScoreQuery.custom_config = JSON.stringify({ ...childScoreConfig, query: resolvedPrevious });
await provisionEntityManagementIfMissing(db, input);
assert.ok(JSON.parse(childScoreQuery.custom_config).query.includes(rolledUpField.id));
childScoreQuery.custom_config = JSON.stringify({ ...JSON.parse(childScoreQuery.custom_config), query: 'UPDATE FORM "kept"' });
await provisionEntityManagementIfMissing(db, input);
assert.equal(JSON.parse(childScoreQuery.custom_config).query, 'UPDATE FORM "kept"');

db.tables.forms.push(
  { id: 'pack-form', project_id: input.projectId, reference_id: 'grc.entity-assessment-pack', name: 'Assessment Pack' },
  { id: 'scope-form', project_id: input.projectId, reference_id: 'grc.entity-scope-assignment', name: 'Scope Assignment' },
);
db.tables.form_fields.push(
  { id: 'pack-field', form_id: classFormIdForRetire(), label: 'Assessment Packs', custom_config: JSON.stringify({ libraryKey: 'assessment_packs' }) },
);
function classFormIdForRetire() {
  return db.tables.forms.find((row) => row.reference_id === 'grc.entity-type')!.id;
}
const again = await provisionEntityManagementIfMissing(db, input);
assert.deepEqual(again.createdReferenceIds, []);
assert.equal(db.tables.forms.some((row) => row.name === 'Assessment Pack' || row.name === 'Scope Assignment'), false);
assert.equal(db.tables.form_fields.some((row) => row.label === 'Assessment Packs'), false);
assert.equal(db.tables.forms.length, 7);
assert.equal(db.tables.workflows.length, 14);
assert.equal(db.tables.reports.length, 60);
assert.equal(db.tables.form_submissions.length, 16);

const classForm = db.tables.forms.find((row) => row.reference_id === 'grc.entity-type');
classForm.name = 'Entity Type';
const classIdField = db.tables.form_fields.find((row) => row.form_id === classForm.id && JSON.parse(row.custom_config).libraryKey === 'entity_type_id');
classIdField.label = 'Entity Type ID';
const tierField = db.tables.form_fields.find((row) => row.form_id === classForm.id && JSON.parse(row.custom_config).libraryKey === 'entity_tier');
db.tables.form_fields = db.tables.form_fields.filter((row) => row.id !== tierField.id);
await provisionEntityManagementIfMissing(db, input);
assert.equal(classForm.name, 'Entity Class');
assert.equal(classIdField.label, 'Entity Class ID');
assert.ok(db.tables.form_fields.some((row) => row.form_id === classForm.id && JSON.parse(row.custom_config).libraryKey === 'entity_tier'));
classForm.name = 'Custom classes';
classIdField.label = 'Custom class id';
await provisionEntityManagementIfMissing(db, input);
assert.equal(classForm.name, 'Custom classes');
assert.equal(classIdField.label, 'Custom class id');

submitCondition.label = 'Asset Criticality is Critical';
submitCondition.config = {
  formId: submitConfig.formId,
  fieldId: submitConfig.fieldId,
  fieldLabel: 'Asset Criticality',
  fieldType: 'select',
  operator: '==',
  value: 'Critical',
  enhancedCondition: {
    systemType: 'field_level',
    logicalOperator: 'AND',
    conditions: [submitConfig.enhancedCondition.conditions[0]],
  },
};
submitAgent.description = 'When an Asset Register record is submitted with Asset Criticality Critical, creates one entity that refers to that asset. An administrator can change the filter later.';
await provisionEntityManagementIfMissing(db, input);
const upgradedConfig = typeof submitCondition.config === 'string' ? JSON.parse(submitCondition.config) : submitCondition.config;
assert.equal(submitCondition.label, 'Critical asset is not yet scoped');
assert.equal(upgradedConfig.enhancedCondition.conditions.length, 2);
assert.match(submitAgent.description, /Scoped Entities is empty/);
submitCondition.label = 'Custom critical check';
submitCondition.config = { custom: true };
await provisionEntityManagementIfMissing(db, input);
assert.equal(submitCondition.label, 'Custom critical check');
assert.deepEqual(submitCondition.config, { custom: true });

console.log('Entity Management checks passed');
