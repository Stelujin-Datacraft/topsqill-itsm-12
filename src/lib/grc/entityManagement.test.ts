/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/grc/entityManagement.test.ts
 */
import assert from 'node:assert/strict';
import {
  ENTITY_CALCULATIONS,
  ENTITY_CHILD_LINKS,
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
    let limitCount: number | undefined;
    let rangeFrom: number | undefined;
    let rangeTo: number | undefined;
    const api: any = {
      select() { return api; },
      eq(column: string, value: unknown) {
        filters.push((row) => row[column] === value);
        return api;
      },
      order() { return api; },
      limit(count: number) {
        limitCount = count;
        return api;
      },
      range(from: number, to: number) {
        rangeFrom = from;
        rangeTo = to;
        return api;
      },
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
        let data = tables[table].filter((row) => filters.every((filter) => filter(row)));
        if (rangeFrom !== undefined && rangeTo !== undefined) data = data.slice(rangeFrom, rangeTo + 1);
        else data = data.slice(0, limitCount ?? 1000);
        return Promise.resolve({ data, error: null }).then(resolve);
      },
    };
    return api;
  }
  return { from, tables };
}

assert.equal(ENTITY_MANAGEMENT_FORMS.length, 6);
assert.equal(ENTITY_MANAGEMENT_REFERENCE_IDS.length, 6);
assert.equal(ENTITY_MANAGEMENT_FORMS.some((form) => form.name === 'Assessment Pack' || form.name === 'Scope Assignment' || form.name === 'Entity Filter' || form.name === 'Entity Relationship' || form.name === 'Entity Class' || form.name === 'Entity Tier' || form.name === 'Entity Type'), false);
assert.equal(isEntityManagementReference(ENTITY_REFERENCE_ID), true);
assert.equal(isEntityManagementReference('grc.entity-type'), true);
assert.equal(isEntityManagementReference('grc.entity-tier'), true);
assert.equal(ENTITY_ROLE_SPECS.length, 6);

const entity = ENTITY_MANAGEMENT_FORMS.find((form) => form.referenceId === ENTITY_REFERENCE_ID)!;
assert.equal(entity.fields.find((field) => field.label === 'Lifecycle Status')?.lifecycle, true);
assert.equal(entity.fields.find((field) => field.label === 'Entity Evidence')?.type, 'file');
assert.equal(entity.fields.find((field) => field.label === 'Downstream Entities')?.type, 'child-cross-reference');
assert.equal(entity.fields.find((field) => field.label === 'Downstream Entities')?.readOnly, true);
assert.equal(entity.fields.find((field) => field.label === 'Upstream Entity')?.page, 'Classification and Ownership');
assert.equal(entity.fields.find((field) => field.label === 'Downstream Entities')?.page, 'Classification and Ownership');
assert.equal(entity.pages.includes('Relationships'), false);
assert.equal(ENTITY_MANAGEMENT_FORMS.some((form) => form.fields.some((field) => field.key === 'filter_field' || field.key === 'filter_value' || field.key === 'filter_active')), false);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Entity Group')?.fields.find((field) => field.key === 'matching_entities')?.page, 'Entities');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Entity Group')?.fields.find((field) => field.key === 'matching_entities')?.type, 'child-cross-reference');
assert.equal(entity.fields.find((field) => field.label === 'Entity Groups')?.type, 'cross-reference');
assert.equal(entity.fields.find((field) => field.label === 'Entity Groups')?.required, true);
assert.equal(entity.fields.find((field) => field.label === 'Risk Assessment')?.type, 'cross-reference');
assert.equal(entity.fields.find((field) => field.label === 'Risk Assessment')?.required, true);
assert.equal(entity.fields.find((field) => field.label === 'Risk Assessment')?.page, 'Classification and Ownership');
assert.equal(entity.fields.find((field) => field.key === 'entity_record')?.visible, false);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Risk Assessment')?.fields.find((field) => field.key === 'matching_entities')?.type, 'child-cross-reference');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Risk Assessment')?.fields.find((field) => field.key === 'assessment_questions')?.type, 'child-cross-reference');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'risk_assessment')?.type, 'cross-reference');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Assessment')?.fields.find((field) => field.key === 'answers')?.type, 'child-cross-reference');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Assessment')?.fields.find((field) => field.key === 'risk_assessment')?.visible, false);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Assessment')?.fields.find((field) => field.key === 'questionnaire_record')?.visible, false);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Answer Library')?.fields.find((field) => field.key === 'answer_evidence')?.type, 'file');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'response_type')?.options?.includes('Custom Values'), true);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'custom_values')?.type, 'multi-select');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'rating_choices')?.type, 'textarea');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'value_weights')?.type, 'textarea');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'value_weights')?.readOnly, true);
assert.deepEqual(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'custom_values')?.optionPoints, [['Mitigate', 1], ['Transfer', 1], ['Avoid', 1], ['Accept', 1]]);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'custom_selection')?.type, 'select');
assert.deepEqual(ENTITY_CHILD_LINKS.find((link) => link.libraryKey === 'answers')?.displayKeys, ['question_id', 'question_text', 'answer_text', 'answer_yes_no', 'answer_rating', 'answer_custom']);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Answer Library')?.fields.find((field) => field.key === 'required_question')?.adminOnly, true);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Answer Library')?.fields.find((field) => field.key === 'required_question')?.readOnly, undefined);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Answer Library')?.fields.find((field) => field.key === 'answer_custom')?.type, 'select');
assert.deepEqual(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Answer Library')?.fields.find((field) => field.key === 'answer_custom')?.optionPoints, [['Mitigate', 1], ['Transfer', 1], ['Avoid', 1], ['Accept', 1]]);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Answer Library')?.fields.find((field) => field.key === 'custom_values')?.type, 'multi-select');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Answer Library')?.fields.find((field) => field.key === 'rating_choices')?.type, 'textarea');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Answer Library')?.fields.find((field) => field.key === 'value_weights')?.readOnly, true);
assert.equal(entity.fields.find((field) => field.key === 'questionnaires')?.type, 'child-cross-reference');
assert.equal(entity.fields.some((field) => field.key === 'entity_types' || field.key === 'entity_tier'), false);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Entity Group')?.fields.some((field) => field.key === 'entity_types'), false);
assert.equal(entity.fields.find((field) => field.label === 'Refers to Existing Record')?.type, 'select');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Entity Group')?.previousName, 'Entity Type');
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
assert.equal(db.tables.forms.length, 6);
assert.equal(db.tables.solutions[0].name, 'Entity Management');
assert.equal(db.tables.solution_forms.length, 6);
assert.equal(db.tables.roles.length, 6);
assert.equal(db.tables.groups.length, 6);
assert.equal(db.tables.workflows.length, 6);
assert.equal(db.tables.dashboards.length, 6);
assert.equal(db.tables.reports.length, 60);
assert.equal(db.tables.report_components.length, 60);
assert.equal(db.tables.form_submissions.filter((row) => row.form_id === db.tables.forms.find((form) => form.reference_id === 'grc.risk-assessment-question')?.id).length, 5000);
assert.equal(db.tables.forms.some((row) => row.reference_id === 'grc.entity-type' || row.reference_id === 'grc.entity-tier'), false);
assert.equal(db.tables.forms.find((row) => row.reference_id === 'grc.entity-group')?.name, 'Entity Group');
assert.equal(db.tables.forms.some((row) => row.reference_id === 'grc.asset-register'), false);
assert.equal(db.tables.workflows.every((row) => String(row.reference_id || '').startsWith('grc.entity.workflow.')), true);
assert.equal(db.tables.forms.some((row) => ['grc.entity-assessment-pack', 'grc.entity-scope-assignment', 'grc.entity-filter', 'grc.entity-relationship', 'grc.entity-type', 'grc.entity-tier'].includes(row.reference_id)), false);
assert.equal(db.tables.form_fields.some((row) => row.label === 'Assessment Packs' || row.label === 'Scope Assignments' || row.label === 'Entity Classes' || row.label === 'Entity Tier'), false);
assert.equal(db.tables.dashboards.every((row) => Boolean(row.form_id)), true);
assert.equal(db.tables.workflows.every((row) => Boolean(row.form_id)), true);

const entityForm = db.tables.forms.find((row) => row.reference_id === ENTITY_REFERENCE_ID);
const lifecycle = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Lifecycle Status');
assert.equal(JSON.parse(lifecycle.custom_config).displayAsLifecycle, true);
const child = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Downstream Entities');
const parentField = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Upstream Entity');
assert.equal(JSON.parse(child.custom_config).parentFieldId, parentField.id);
assert.equal(JSON.parse(child.custom_config).readOnly, true);
assert.equal(JSON.parse(entityForm.pages).some((page: { name: string }) => page.name === 'Relationships'), false);
assert.equal(JSON.parse(entityForm.pages).find((page: { name: string; fields: string[] }) => page.name === 'Classification and Ownership')?.fields.includes(parentField.id), true);
assert.equal(JSON.parse(entityForm.pages).find((page: { name: string; fields: string[] }) => page.name === 'Classification and Ownership')?.fields.includes(child.id), true);
const groupForm = db.tables.forms.find((row) => row.reference_id === 'grc.entity-group');
const groupEntities = db.tables.form_fields.find((row) => row.form_id === groupForm.id && row.label === 'Entities');
const entityGroupsField = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Entity Groups');
assert.equal(JSON.parse(groupEntities.custom_config).parentFieldId, entityGroupsField.id);
assert.equal(entityGroupsField.required, true);
const assessmentForm = db.tables.forms.find((row) => row.reference_id === 'grc.risk-assessment');
const riskAssessmentField = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Risk Assessment');
const assessmentEntities = db.tables.form_fields.find((row) => row.form_id === assessmentForm.id && row.label === 'Entities');
assert.equal(riskAssessmentField.required, true);
assert.equal(JSON.parse(riskAssessmentField.custom_config).targetFormId, assessmentForm.id);
assert.equal(JSON.parse(assessmentEntities.custom_config).parentFieldId, riskAssessmentField.id);
assert.deepEqual(JSON.parse(assessmentForm.pages).map((page: { name: string }) => page.name), ['Identification', 'Methodology', 'Questions', 'Entities', 'Lifecycle and Governance']);
const classificationFields = JSON.parse(entityForm.pages).find((page: { name: string }) => page.name === 'Classification and Ownership')?.fields || [];
assert.equal(classificationFields.indexOf(riskAssessmentField.id), classificationFields.indexOf(entityGroupsField.id) + 1);
assert.equal(db.tables.form_submissions.filter((row) => row.form_id === assessmentForm.id).length, 6);
const questionForm = db.tables.forms.find((row) => row.reference_id === 'grc.risk-assessment-question');
assert.equal(db.tables.form_submissions.filter((row) => row.form_id === db.tables.forms.find((form) => form.reference_id === 'grc.risk-assessment-question')?.id).length, 5000);
const opsAssessmentRow = db.tables.form_submissions.find((row) => {
  const codeField = db.tables.form_fields.find((field) => field.form_id === assessmentForm.id && JSON.parse(field.custom_config).libraryKey === 'risk_assessment_id');
  return row.form_id === assessmentForm.id && row.submission_data[codeField.id] === 'RAS-OPS';
});
const itAssessmentRow = db.tables.form_submissions.find((row) => {
  const codeField = db.tables.form_fields.find((field) => field.form_id === assessmentForm.id && JSON.parse(field.custom_config).libraryKey === 'risk_assessment_id');
  return row.form_id === assessmentForm.id && row.submission_data[codeField.id] === 'RAS-IT';
});
const standardField = db.tables.form_fields.find((field) => field.form_id === assessmentForm.id && JSON.parse(field.custom_config).libraryKey === 'methodology_standard');
assert.match(String(opsAssessmentRow.submission_data[standardField.id]), /Basel/);
assert.match(String(itAssessmentRow.submission_data[standardField.id]), /NIST/);
assert.notEqual(opsAssessmentRow.submission_data[standardField.id], itAssessmentRow.submission_data[standardField.id]);
const assessmentQuestions = db.tables.form_fields.find((row) => row.form_id === assessmentForm.id && row.label === 'Questions');
const questionAssessment = db.tables.form_fields.find((row) => row.form_id === questionForm.id && row.label === 'Risk Assessment');
assert.equal(JSON.parse(assessmentQuestions.custom_config).parentFieldId, questionAssessment.id);
const questionLinkField = questionAssessment.id;
const includeField = db.tables.form_fields.find((row) => row.form_id === questionForm.id && JSON.parse(row.custom_config).libraryKey === 'include_in_assessment');
const opsQuestions = db.tables.form_submissions.filter((row) => row.form_id === questionForm.id && row.submission_data[includeField.id] !== 'No' && Array.isArray(row.submission_data[questionLinkField]) && row.submission_data[questionLinkField][0]?.id === opsAssessmentRow.id);
const itQuestions = db.tables.form_submissions.filter((row) => row.form_id === questionForm.id && row.submission_data[includeField.id] !== 'No' && Array.isArray(row.submission_data[questionLinkField]) && row.submission_data[questionLinkField][0]?.id === itAssessmentRow.id);
assert.equal(opsQuestions.length, 8);
assert.equal(itQuestions.length, 8);
assert.notEqual(opsQuestions[0].submission_data[db.tables.form_fields.find((field) => field.form_id === questionForm.id && field.label === 'Question').id], itQuestions[0].submission_data[db.tables.form_fields.find((field) => field.form_id === questionForm.id && field.label === 'Question').id]);
assert.equal(db.tables.form_fields.some((row) => row.form_id === groupForm.id && JSON.parse(row.custom_config).libraryKey === 'filter_field'), false);
assert.equal(JSON.parse(groupForm.pages).some((page: { name: string }) => page.name === 'Filter'), false);
assert.equal(JSON.parse(groupForm.pages).some((page: { name: string }) => page.name === 'Entities'), true);
assert.equal(JSON.parse(groupForm.pages).some((page: { name: string }) => page.name === 'Group Identification'), true);
const scoreQuery = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Rolled-up Score Calculation');
assert.match(JSON.parse(scoreQuery.custom_config).query, /LINKED/);
assert.equal(JSON.parse(scoreQuery.custom_config).executeOn, 'linked-change');
const hierarchyField = db.tables.form_fields.find((row) => row.form_id === entityForm.id && row.label === 'Hierarchy Score');
assert.ok(hierarchyField);
assert.ok(JSON.parse(scoreQuery.custom_config).query.includes(hierarchyField.id));

const previousRollupQuery = ENTITY_CALCULATIONS.find((calc) => calc.key === 'calc_rolled_up_score')?.previousQuery;
db.tables.forms.push({ id: 'relationship-form', project_id: input.projectId, reference_id: 'grc.entity-relationship', name: 'Entity Relationship' });
db.tables.form_fields.push(
  { id: 'rel-child-score', form_id: 'relationship-form', label: 'Child Entity Score', custom_config: JSON.stringify({ libraryKey: 'child_entity_score' }) },
  { id: 'rel-rolls-up', form_id: 'relationship-form', label: 'Rolls up', custom_config: JSON.stringify({ libraryKey: 'rolls_up' }) },
);
const formsByReference = new Map(db.tables.forms.map((row) => [row.reference_id, row]));
const fieldId = (key: string, referenceId?: string) => {
  const formId = formsByReference.get(referenceId || ENTITY_REFERENCE_ID)?.id;
  const row = db.tables.form_fields.find((field) => field.form_id === formId && JSON.parse(field.custom_config || '{}').libraryKey === key);
  return row?.id;
};
const resolvedPrevious = resolveCalculationQuery(previousRollupQuery || '', {
  formId: (referenceId) => (referenceId ? formsByReference.get(referenceId)?.id : entityForm.id),
  fieldId,
});
assert.ok(resolvedPrevious);
scoreQuery.custom_config = JSON.stringify({ ...JSON.parse(scoreQuery.custom_config), query: resolvedPrevious });
await provisionEntityManagementIfMissing(db, input);
assert.ok(JSON.parse(scoreQuery.custom_config).query.includes(hierarchyField.id));
assert.equal(db.tables.forms.some((row) => row.reference_id === 'grc.entity-relationship'), false);
scoreQuery.custom_config = JSON.stringify({ ...JSON.parse(scoreQuery.custom_config), query: 'UPDATE FORM "kept"' });
await provisionEntityManagementIfMissing(db, input);
assert.equal(JSON.parse(scoreQuery.custom_config).query, 'UPDATE FORM "kept"');

db.tables.forms.push(
  { id: 'pack-form', project_id: input.projectId, reference_id: 'grc.entity-assessment-pack', name: 'Assessment Pack' },
  { id: 'scope-form', project_id: input.projectId, reference_id: 'grc.entity-scope-assignment', name: 'Scope Assignment' },
);
db.tables.forms.push(
  { id: 'class-form', project_id: input.projectId, reference_id: 'grc.entity-type', name: 'Entity Class' },
  { id: 'tier-form', project_id: input.projectId, reference_id: 'grc.entity-tier', name: 'Entity Tier' },
);
db.tables.form_fields.push(
  { id: 'pack-field', form_id: 'class-form', label: 'Assessment Packs', custom_config: JSON.stringify({ libraryKey: 'assessment_packs' }) },
  { id: 'old-filter-field', form_id: db.tables.forms.find((row) => row.reference_id === 'grc.entity-group')!.id, label: 'Filter Field', custom_config: JSON.stringify({ libraryKey: 'filter_field' }) },
  { id: 'old-class-field', form_id: entityForm.id, label: 'Entity Classes', required: true, custom_config: JSON.stringify({ libraryKey: 'entity_types' }) },
  { id: 'old-tier-field', form_id: entityForm.id, label: 'Entity Tier', required: false, custom_config: JSON.stringify({ libraryKey: 'entity_tier' }) },
  { id: 'old-group-class-field', form_id: db.tables.forms.find((row) => row.reference_id === 'grc.entity-group')!.id, label: 'Entity Classes', required: true, custom_config: JSON.stringify({ libraryKey: 'entity_types' }) },
);
const again = await provisionEntityManagementIfMissing(db, input);
assert.deepEqual(again.createdReferenceIds, []);
assert.equal(db.tables.forms.some((row) => row.name === 'Assessment Pack' || row.name === 'Scope Assignment' || row.name === 'Entity Class' || row.name === 'Entity Tier'), false);
assert.equal(db.tables.form_fields.some((row) => row.label === 'Assessment Packs'), false);
assert.equal(db.tables.form_fields.some((row) => row.label === 'Filter Field'), false);
assert.equal(db.tables.form_fields.some((row) => row.label === 'Entity Classes' || row.label === 'Entity Tier'), false);
assessmentForm.pages = JSON.stringify([
  { id: 'page-identification', name: 'Identification', order: 0, fields: [] },
  { id: 'page-entities', name: 'Entities', order: 1, fields: [] },
  { id: 'page-lifecycle-and-governance', name: 'Lifecycle and Governance', order: 2, fields: [] },
  { id: 'page-methodology', name: 'Methodology', order: 3, fields: [] },
  { id: 'page-questions', name: 'Questions', order: 4, fields: [] },
]);
await provisionEntityManagementIfMissing(db, input);
assert.deepEqual(JSON.parse(db.tables.forms.find((row) => row.reference_id === 'grc.risk-assessment').pages).map((page: { name: string }) => page.name), ['Identification', 'Methodology', 'Questions', 'Entities', 'Lifecycle and Governance']);
assert.equal(db.tables.forms.length, 6);
assert.equal(db.tables.workflows.length, 6);
assert.equal(db.tables.reports.length, 60);
assert.equal(db.tables.form_submissions.filter((row) => row.form_id === db.tables.forms.find((form) => form.reference_id === 'grc.risk-assessment-question')?.id).length, 5000);

db.tables.forms.push({ id: 'legacy-class-form', project_id: input.projectId, reference_id: 'grc.entity-type', name: 'Entity Type' });
await provisionEntityManagementIfMissing(db, input);
assert.equal(db.tables.forms.some((row) => row.reference_id === 'grc.entity-type'), false);

db.tables.forms.push({ id: 'custom-class-form', project_id: input.projectId, reference_id: 'grc.entity-type', name: 'Custom classes' });
await provisionEntityManagementIfMissing(db, input);
assert.equal(db.tables.forms.find((row) => row.id === 'custom-class-form')?.name, 'Custom classes');
db.tables.forms = db.tables.forms.filter((row) => row.id !== 'custom-class-form');

const renamedGroup = db.tables.forms.find((row) => row.reference_id === 'grc.entity-group');
renamedGroup.name = 'Entity Type';
const groupIdField = db.tables.form_fields.find((row) => row.form_id === renamedGroup.id && JSON.parse(row.custom_config).libraryKey === 'entity_group_id');
groupIdField.label = 'Entity Type ID';
entityGroupsField.label = 'Entity Types';
entityGroupsField.required = false;
entityGroupsField.tooltip = 'Select every type that applies.';
await provisionEntityManagementIfMissing(db, input);
assert.equal(renamedGroup.name, 'Entity Group');
assert.equal(groupIdField.label, 'Entity Group ID');
assert.equal(entityGroupsField.label, 'Entity Groups');
assert.equal(entityGroupsField.required, true);
assert.equal(entityGroupsField.tooltip, 'Select every group that applies. An entity can belong to more than one group.');
renamedGroup.name = 'Custom groups';
groupIdField.label = 'Custom group id';
await provisionEntityManagementIfMissing(db, input);
assert.equal(renamedGroup.name, 'Custom groups');
assert.equal(groupIdField.label, 'Custom group id');

assert.equal(db.tables.forms.find((row) => row.reference_id === 'grc.entity-questionnaire')?.name, 'Assessment');
assert.equal(db.tables.forms.find((row) => row.reference_id === 'grc.risk-assessment-question')?.name, 'Question Library');
assert.equal(db.tables.forms.find((row) => row.reference_id === 'grc.questionnaire-answer')?.name, 'Answer Library');
db.tables.solutions.push({ id: 'other-solution', project_id: input.projectId, name: 'Asset Register' });
await provisionEntityManagementIfMissing(db, input);
assert.equal(db.tables.solutions.length, 1);
assert.equal(db.tables.solutions[0].name, 'Entity Management');

const relationshipPages = JSON.parse(entityForm.pages);
const classificationPage = relationshipPages.find((page: { name: string }) => page.name === 'Classification and Ownership');
classificationPage.fields = classificationPage.fields.filter((fieldId: string) => fieldId !== parentField.id && fieldId !== child.id);
relationshipPages.splice(2, 0, { id: 'page-relationships', name: 'Relationships', order: 2, fields: [parentField.id, child.id] });
entityForm.pages = JSON.stringify(relationshipPages);
const childConfig = JSON.parse(child.custom_config);
delete childConfig.readOnly;
child.custom_config = JSON.stringify(childConfig);
await provisionEntityManagementIfMissing(db, input);
const upgradedPages = JSON.parse(entityForm.pages);
assert.equal(upgradedPages.some((page: { name: string }) => page.name === 'Relationships'), false);
assert.equal(upgradedPages.find((page: { name: string }) => page.name === 'Classification and Ownership')?.fields.includes(parentField.id), true);
assert.equal(upgradedPages.find((page: { name: string }) => page.name === 'Classification and Ownership')?.fields.includes(child.id), true);
assert.equal(JSON.parse(child.custom_config).readOnly, true);
child.custom_config = JSON.stringify({ ...JSON.parse(child.custom_config), readOnly: false });
await provisionEntityManagementIfMissing(db, input);
assert.equal(JSON.parse(child.custom_config).readOnly, false);

const opsGroup = db.tables.form_submissions.find((row) => {
  const groupIdField = db.tables.form_fields.find((field) => field.form_id === groupForm.id && JSON.parse(field.custom_config).libraryKey === 'entity_group_id');
  return row.form_id === groupForm.id && row.submission_data[groupIdField.id] === 'GROUP-OPS';
});
db.tables.form_submissions.push({
  id: 'entity-hr',
  form_id: entityForm.id,
  submission_data: { [entityGroupsField.id]: [{ id: opsGroup.id, form_id: groupForm.id }] },
});
await provisionEntityManagementIfMissing(db, input);
const hrAssessment = db.tables.form_submissions.find((row) => row.id === 'entity-hr').submission_data[riskAssessmentField.id];
const opsAssessment = db.tables.form_submissions.find((row) => {
  const codeField = db.tables.form_fields.find((field) => field.form_id === assessmentForm.id && JSON.parse(field.custom_config).libraryKey === 'risk_assessment_id');
  return row.form_id === assessmentForm.id && row.submission_data[codeField.id] === 'RAS-OPS';
});
assert.equal(hrAssessment[0].id, opsAssessment.id);
const questionnaireForm = db.tables.forms.find((row) => row.reference_id === 'grc.entity-questionnaire');
const answerForm = db.tables.forms.find((row) => row.reference_id === 'grc.questionnaire-answer');
const hrQuestionnaires = db.tables.form_submissions.filter((row) => row.form_id === questionnaireForm.id);
assert.equal(hrQuestionnaires.length, 1);
const questionnaireEntity = db.tables.form_fields.find((row) => row.form_id === questionnaireForm.id && row.label === 'Entity');
assert.equal(hrQuestionnaires[0].submission_data[questionnaireEntity.id][0].id, 'entity-hr');
const answerRoleField = db.tables.form_fields.find((row) => row.form_id === answerForm.id && JSON.parse(row.custom_config).libraryKey === 'answer_role');
const hrAnswers = db.tables.form_submissions.filter((row) => row.form_id === answerForm.id && row.submission_data[answerRoleField.id] === 'Assessment');
assert.equal(hrAnswers.length, 8);
assert.equal(db.tables.form_submissions.filter((row) => row.form_id === answerForm.id && row.submission_data[answerRoleField.id] === 'Template').length, 5000);
const libraryAnswerField = db.tables.form_fields.find((row) => row.form_id === questionForm.id && JSON.parse(row.custom_config).libraryKey === 'library_answer');
const linkedQuestions = db.tables.form_submissions.filter((row) => row.form_id === questionForm.id && Array.isArray(row.submission_data[libraryAnswerField.id]) && row.submission_data[libraryAnswerField.id].length > 0);
assert.equal(linkedQuestions.length, 5000);
const questionText = db.tables.form_fields.find((row) => row.form_id === answerForm.id && row.label === 'Question');
assert.ok(hrAnswers.every((row) => String(row.submission_data[questionText.id] || '').length > 0));
const questionAnswerField = db.tables.form_fields.find((row) => row.form_id === questionForm.id && row.label === 'Question');
assert.equal(db.tables.form_fields.some((row) => row.form_id === questionForm.id && row.label === 'Text Answer'), false);
assert.ok(questionAnswerField);

const questionnaireField = (key: string) => db.tables.form_fields.find(
  row => row.form_id === questionnaireForm.id && JSON.parse(row.custom_config).libraryKey === key,
);
const answerField = (key: string) => db.tables.form_fields.find(
  row => row.form_id === answerForm.id && JSON.parse(row.custom_config).libraryKey === key,
);
const sourceQuestions = questionnaireField('questions');
const answersGrid = questionnaireField('answers');
assert.equal(sourceQuestions.is_visible, false);
assert.equal(questionnaireField('risk_assessment').is_visible, false);
assert.equal(questionnaireField('questionnaire_record').is_visible, false);
const questionnairePages = () => JSON.parse(questionnaireForm.pages) as Array<{ name: string; fields: string[] }>;
const questionCategoryId = db.tables.form_fields.find((row) => row.form_id === questionForm.id && JSON.parse(row.custom_config).libraryKey === 'question_category').id;
const starterCategories: string[] = [];
const includeInAssessmentId = db.tables.form_fields.find((row) => row.form_id === questionForm.id && JSON.parse(row.custom_config).libraryKey === 'include_in_assessment').id;
for (const row of db.tables.form_submissions.filter((item) => item.form_id === questionForm.id && item.submission_data[includeInAssessmentId] !== 'No')) {
  const category = String(row.submission_data[questionCategoryId] || '').trim();
  if (category && !starterCategories.includes(category)) starterCategories.push(category);
}
assert.deepEqual(questionnairePages().map((page) => page.name), ['Assessment', ...starterCategories, 'Lifecycle']);
assert.equal(answersGrid.is_visible, false);
assert.equal(questionnairePages().find((page) => page.name === 'Assessment')?.fields.includes(answersGrid.id), true);
for (const category of starterCategories) {
  const page = questionnairePages().find((item) => item.name === category);
  assert.equal(page?.fields.length, 1);
  const grid = db.tables.form_fields.find((row) => row.id === page?.fields[0]);
  const config = JSON.parse(grid.custom_config);
  assert.equal(config.questionCategory, category);
  assert.equal(config.filters[0].value, category);
  assert.equal(config.filters[0].field, answerField('question_category').id);
  assert.deepEqual(config.displayColumns, ['question_id', 'question_text', 'answer_text', 'answer_yes_no', 'answer_rating', 'answer_custom'].map((key) => answerField(key).id));
  assert.deepEqual(config.responseEditor, JSON.parse(answersGrid.custom_config).responseEditor);
  assert.equal(config.showAnswer, true);
  assert.equal(config.showGuidance, true);
  assert.equal(config.showNotes, true);
  assert.equal(config.showEvidence, true);
}
const { responseEditor, ...oldConfig } = JSON.parse(answersGrid.custom_config);
assert.deepEqual(responseEditor, {
  questionFieldId: questionText.id,
  responseTypeFieldId: answerField('response_type').id,
  answerFieldIds: {
    Text: answerField('answer_text').id,
    'Yes or No': answerField('answer_yes_no').id,
    'Rating 1 to 5': answerField('answer_rating').id,
    'Custom Values': answerField('answer_custom').id,
  },
  notesFieldId: answerField('answer_notes').id,
  guidanceFieldId: answerField('guidance').id,
  customValuesFieldId: answerField('custom_values').id,
  customSelectionFieldId: answerField('custom_selection').id,
  evidenceFieldId: answerField('answer_evidence').id,
  ratingChoicesFieldId: answerField('rating_choices').id,
  questionWeightFieldId: answerField('question_weight').id,
  answerCompleteFieldId: answerField('answer_complete').id,
  answerScoreFieldId: answerField('answer_score').id,
  weightedScoreFieldId: answerField('weighted_score').id,
  requiredQuestionFieldId: answerField('required_question').id,
});
const itQuestionField = (key: string) => db.tables.form_fields.find(
  (row) => row.form_id === questionForm.id && JSON.parse(row.custom_config).libraryKey === key,
);
const itQuestion = db.tables.form_submissions.find((row) => row.form_id === questionForm.id && row.submission_data[itQuestionField('question_id').id] === 'Q-IT-08');
assert.equal(itQuestion.submission_data[itQuestionField('response_type').id], 'Custom Values');
assert.deepEqual(itQuestion.submission_data[itQuestionField('custom_values').id], ['Mitigate', 'Transfer', 'Avoid', 'Accept']);
assert.equal(itQuestion.submission_data[itQuestionField('custom_selection').id], 'One choice');
assert.deepEqual(JSON.parse(answersGrid.custom_config).displayColumns, ['question_id', 'question_text', 'answer_text', 'answer_yes_no', 'answer_rating', 'answer_custom'].map((key) => answerField(key).id));
assert.equal(JSON.parse(answersGrid.custom_config).showAnswer, true);
assert.equal(JSON.parse(answersGrid.custom_config).showGuidance, true);
assert.equal(JSON.parse(answersGrid.custom_config).showNotes, true);
assert.equal(JSON.parse(answersGrid.custom_config).showEvidence, true);
assert.equal(JSON.parse(answerField('required_question').custom_config).adminOnly, true);
assert.equal(JSON.parse(answerField('required_question').custom_config).readOnly, undefined);
assert.ok(hrAnswers.every((row) => row.submission_data[answerField('required_question').id] === 'Yes'));
const requiredAnswerId = answerField('required_question').id;
const questionRequiredId = itQuestionField('required_question').id;
const sourceQuestionLink = hrAnswers[0].submission_data[answerField('source_question').id];
const sourceQuestionId = Array.isArray(sourceQuestionLink) ? sourceQuestionLink[0]?.id : sourceQuestionLink;
const sourceQuestion = db.tables.form_submissions.find((row) => row.id === sourceQuestionId);
assert.ok(sourceQuestion);
hrAnswers[0].submission_data[requiredAnswerId] = 'No';
sourceQuestion.submission_data[questionRequiredId] = 'Yes';
delete hrAnswers[1].submission_data[requiredAnswerId];
const blankSourceLink = hrAnswers[1].submission_data[answerField('source_question').id];
const blankSourceId = Array.isArray(blankSourceLink) ? blankSourceLink[0]?.id : blankSourceLink;
const blankSource = db.tables.form_submissions.find((row) => row.id === blankSourceId);
assert.ok(blankSource);
blankSource.submission_data[questionRequiredId] = 'No';
await provisionEntityManagementIfMissing(db, input);
assert.equal(hrAnswers[0].submission_data[requiredAnswerId], 'No');
assert.equal(sourceQuestion.submission_data[questionRequiredId], 'Yes');
assert.equal(hrAnswers[1].submission_data[requiredAnswerId], 'No');
blankSource.submission_data[questionRequiredId] = 'Yes';
hrAnswers[0].submission_data[requiredAnswerId] = 'Yes';
hrAnswers[1].submission_data[requiredAnswerId] = 'Yes';
assert.equal(JSON.parse(answersGrid.custom_config).aiSummary, true);
assert.equal(JSON.parse(answersGrid.custom_config).aiAutofill, true);
assert.equal(JSON.parse(answersGrid.custom_config).showSelectRecords, false);
assert.equal(JSON.parse(answersGrid.custom_config).showCreateAndLink, false);
assert.ok(hrAnswers.every((row) => String(row.submission_data[answerField('guidance').id] || '').length > 0));
assert.equal(itQuestion.submission_data[itQuestionField('question_weight').id], 1);
assert.equal(itQuestion.submission_data[itQuestionField('value_weights').id], 'Mitigate = 1\nTransfer = 1\nAvoid = 1\nAccept = 1');
const likelihoodQuestion = db.tables.form_submissions.find((row) => row.form_id === questionForm.id && row.submission_data[itQuestionField('question_id').id] === 'Q-OPS-02');
assert.ok(String(likelihoodQuestion.submission_data[itQuestionField('rating_choices').id]).includes('4 Likely'));
assert.equal(Array.isArray(likelihoodQuestion.submission_data[itQuestionField('rating_choices').id]), false);
assert.equal(String(likelihoodQuestion.submission_data[itQuestionField('rating_choices').id]).includes('12 months'), false);
assert.equal(
  likelihoodQuestion.submission_data[itQuestionField('value_weights').id],
  String(likelihoodQuestion.submission_data[itQuestionField('rating_choices').id]).split('\n').map((choice) => `${choice} = ${choice.match(/^\d+/)?.[0]}`).join('\n'),
);
const yesNoQuestion = db.tables.form_submissions.find((row) => row.form_id === questionForm.id && row.submission_data[itQuestionField('question_id').id] === 'Q-VEN-05');
assert.equal(yesNoQuestion.submission_data[itQuestionField('response_type').id], 'Yes or No');
assert.equal(yesNoQuestion.submission_data[itQuestionField('value_weights').id], 'Yes = 1\nNo = 0');
const textQuestion = db.tables.form_submissions.find((row) => row.form_id === questionForm.id && row.submission_data[itQuestionField('question_id').id] === 'Q-OPS-01');
assert.equal(String(textQuestion.submission_data[itQuestionField('value_weights').id] ?? ''), '');
assert.deepEqual(JSON.parse(answerField('answer_yes_no').options).map((option: { label: string; value: string }) => [option.label, option.value]), [['Yes', '1'], ['No', '0']]);
assert.deepEqual(JSON.parse(answerField('answer_rating').options).map((option: { label: string; value: string }) => [option.label, option.value]), [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']]);
const likelihoodAnswer = hrAnswers.find((row) => row.submission_data[answerField('question_id').id] === 'Q-OPS-02');
assert.equal(likelihoodAnswer.submission_data[answerField('value_weights').id], likelihoodQuestion.submission_data[itQuestionField('value_weights').id]);
assert.equal(JSON.parse(questionnaireField('lifecycle_status').options).map((option: { value: string }) => option.value).join(','), 'Assigned,In Progress,Under Review,Completed');
assert.match(JSON.parse(questionnaireField('calc_questions_answered').custom_config).query, new RegExp(answerField('answer_text').id));
assert.match(JSON.parse(questionnaireField('calc_questions_answered').custom_config).query, /TRIM/);
assert.equal(JSON.parse(questionnaireField('calc_questions_answered').custom_config).query.includes(answerField('answer_complete').id), false);
assert.match(JSON.parse(questionnaireField('calc_questions_remaining').custom_config).query, new RegExp(answerField('answer_custom').id));
const answerCompleteQuery = db.tables.form_fields.find((row) => row.form_id === answerForm.id && JSON.parse(row.custom_config).libraryKey === 'calc_answer_complete');
assert.ok(answerCompleteQuery);
assert.match(JSON.parse(answerCompleteQuery.custom_config).query, new RegExp(answerField('answer_yes_no').id));
assert.equal(JSON.parse(answerCompleteQuery.custom_config).executeOn, 'load');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'required_question')?.defaultValue, 'Yes');
assert.equal(hrQuestionnaires[0].submission_data[questionnaireField('lifecycle_status').id], 'Assigned');
assert.ok(db.tables.workflows.some((row) => row.reference_id === 'grc.entity.workflow.answer-library' && row.name === 'Answer Library workflow'));
assert.ok(db.tables.workflows.some((row) => row.reference_id === 'grc.entity.workflow.assessment' && row.name === 'Assessment workflow'));
assert.equal(db.tables.workflows.filter((row) => row.form_id === questionnaireForm.id).length, 1);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'questionnaire_answers')?.type, 'child-cross-reference');
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'question_weight')?.adminOnly, true);
assert.equal(ENTITY_MANAGEMENT_FORMS.find((form) => form.name === 'Question Library')?.fields.find((field) => field.key === 'question_weight')?.readOnly, true);
assert.ok(JSON.parse(db.tables.form_fields.find((row) => row.form_id === questionForm.id && row.label === 'Response Type').options).some((option) => (option.value || option) === 'Custom Values'));

// Upgrade the previously provisioned layout in place without touching answer data or workflow IDs.
const textAnswer = answerField('answer_text').id;
hrAnswers[0].submission_data[textAnswer] = 'Existing response';
const originalLinks = hrQuestionnaires[0].submission_data[sourceQuestions.id];
const originalWorkflows = db.tables.workflows.map(row => row.id);
const categoryFieldIds = db.tables.form_fields
  .filter((row) => row.form_id === questionnaireForm.id && JSON.parse(row.custom_config).questionCategory)
  .map((row) => row.id);
db.tables.form_fields = db.tables.form_fields.filter((row) => !categoryFieldIds.includes(row.id));
const oldPages = JSON.parse(questionnaireForm.pages).filter((page: { name: string }) => page.name === 'Assessment' || page.name === 'Lifecycle');
oldPages.find((page: { name: string; fields: string[] }) => page.name === 'Assessment').fields =
  oldPages.find((page: { name: string; fields: string[] }) => page.name === 'Assessment').fields.filter((id: string) => id !== sourceQuestions.id && id !== answersGrid.id);
oldPages.splice(1, 0, { id: 'page-questions', name: 'Questions', order: 1, fields: [sourceQuestions.id] });
oldPages.splice(2, 0, { id: 'page-answers', name: 'Answers', order: 2, fields: [answersGrid.id] });
questionnaireForm.pages = JSON.stringify(oldPages.map((page: { name: string }, order: number) => ({ ...page, order })));
sourceQuestions.label = 'Questions';
sourceQuestions.is_visible = true;
answersGrid.label = 'Answers';
answersGrid.is_visible = true;
answersGrid.custom_config = JSON.stringify({
  ...oldConfig,
  displayColumns: [answerField('question_id').id, answerField('question_text').id],
  tableDisplayFields: [answerField('question_id').id, answerField('question_text').id],
});
await provisionEntityManagementIfMissing(db, input);
assert.deepEqual(questionnairePages().map((page) => page.name), ['Assessment', ...starterCategories, 'Lifecycle']);
assert.equal(questionnaireField('answers').is_visible, false);
assert.equal(questionnairePages().some((page) => page.name === 'Questions' || page.name === 'Answers'), false);
assert.equal(questionnaireField('questions').id, sourceQuestions.id);
assert.equal(questionnaireField('questions').is_visible, false);
assert.deepEqual(JSON.parse(questionnaireField('answers').custom_config).responseEditor, responseEditor);
assert.deepEqual(JSON.parse(questionnaireField('answers').custom_config).displayColumns, ['question_id', 'question_text', 'answer_text', 'answer_yes_no', 'answer_rating', 'answer_custom'].map((key) => answerField(key).id));
assert.equal(hrAnswers[0].submission_data[textAnswer], 'Existing response');
assert.deepEqual(hrQuestionnaires[0].submission_data[sourceQuestions.id], originalLinks);
assert.deepEqual(db.tables.workflows.map(row => row.id), originalWorkflows);
assert.equal(db.tables.form_submissions.filter((row) => row.form_id === questionnaireForm.id).length, 1);
assert.equal(db.tables.form_submissions.filter((row) => row.form_id === answerForm.id && row.submission_data[answerRoleField.id] === 'Assessment').length, 8);

const customizedColumns = [answerField('question_text').id, answerField('guidance').id];
const customizedConfig = JSON.parse(questionnaireField('answers').custom_config);
questionnaireField('answers').custom_config = JSON.stringify({ ...customizedConfig, displayColumns: customizedColumns, tableDisplayFields: customizedColumns });
await provisionEntityManagementIfMissing(db, input);
assert.deepEqual(JSON.parse(questionnaireField('answers').custom_config).displayColumns, customizedColumns);
const scopeGrid = db.tables.form_fields.find((row) => row.form_id === questionnaireForm.id && JSON.parse(row.custom_config).questionCategory === 'Scope');
const scopeColumns = [answerField('question_text').id];
scopeGrid.custom_config = JSON.stringify({ ...JSON.parse(scopeGrid.custom_config), displayColumns: scopeColumns, tableDisplayFields: scopeColumns });
await provisionEntityManagementIfMissing(db, input);
assert.deepEqual(JSON.parse(scopeGrid.custom_config).displayColumns, scopeColumns);

const previousRequiredColumns = [answerField('question_id').id, answerField('question_text').id, answerField('required_question').id];
questionnaireField('answers').custom_config = JSON.stringify({
  ...JSON.parse(questionnaireField('answers').custom_config),
  displayColumns: previousRequiredColumns,
  tableDisplayFields: previousRequiredColumns,
});
scopeGrid.custom_config = JSON.stringify({
  ...JSON.parse(scopeGrid.custom_config),
  displayColumns: previousRequiredColumns,
  tableDisplayFields: previousRequiredColumns,
});
answerField('required_question').custom_config = JSON.stringify({ libraryKey: 'required_question', readOnly: true });
answerField('required_question').tooltip = '';
await provisionEntityManagementIfMissing(db, input);
assert.deepEqual(JSON.parse(questionnaireField('answers').custom_config).displayColumns, ['question_id', 'question_text', 'answer_text', 'answer_yes_no', 'answer_rating', 'answer_custom'].map((key) => answerField(key).id));
assert.deepEqual(JSON.parse(scopeGrid.custom_config).displayColumns, ['question_id', 'question_text', 'answer_text', 'answer_yes_no', 'answer_rating', 'answer_custom'].map((key) => answerField(key).id));
assert.equal(JSON.parse(answerField('required_question').custom_config).adminOnly, true);
assert.equal(JSON.parse(answerField('required_question').custom_config).readOnly, undefined);
assert.match(answerField('required_question').tooltip, /Only an administrator sees this field/);

const notesOff = JSON.parse(scopeGrid.custom_config);
scopeGrid.custom_config = JSON.stringify({ ...notesOff, showNotes: false });
await provisionEntityManagementIfMissing(db, input);
assert.equal(JSON.parse(scopeGrid.custom_config).showNotes, false);
assert.equal(JSON.parse(scopeGrid.custom_config).showAnswer, true);

const customValuesField = itQuestionField('custom_values');
const customAnswerField = answerField('answer_custom');
assert.equal(customValuesField.field_type, 'multi-select');
assert.equal(itQuestionField('rating_choices').field_type, 'textarea');
assert.equal(customAnswerField.field_type, 'select');
assert.equal(itQuestionField('value_weights').field_type, 'textarea');
assert.equal(JSON.parse(itQuestionField('value_weights').custom_config).readOnly, true);
customValuesField.field_type = 'textarea';
customValuesField.options = null;
itQuestionField('rating_choices').field_type = 'multi-select';
customAnswerField.field_type = 'text';
customAnswerField.options = null;
itQuestion.submission_data[customValuesField.id] = 'Mitigate\nTransfer\nAvoid\nAccept';
const ratingQuestion = db.tables.form_submissions.find((row) => row.form_id === questionForm.id && row.submission_data[itQuestionField('question_id').id] === 'Q-OPS-02');
assert.ok(ratingQuestion);
ratingQuestion.submission_data[itQuestionField('rating_choices').id] = ['1 Rare', '2 Unlikely', '3 Possible', '4 Likely', '5 Almost Certain'];
await provisionEntityManagementIfMissing(db, input);
assert.equal(itQuestionField('custom_values').field_type, 'multi-select');
assert.equal(itQuestionField('rating_choices').field_type, 'textarea');
assert.equal(answerField('answer_custom').field_type, 'select');
assert.deepEqual(JSON.parse(itQuestionField('custom_values').options), [
  { id: 'opt-mitigate', value: '1', label: 'Mitigate' },
  { id: 'opt-transfer', value: '1', label: 'Transfer' },
  { id: 'opt-avoid', value: '1', label: 'Avoid' },
  { id: 'opt-accept', value: '1', label: 'Accept' },
]);
assert.deepEqual(JSON.parse(answerField('answer_custom').options), [
  { id: 'opt-mitigate', value: '1', label: 'Mitigate' },
  { id: 'opt-transfer', value: '1', label: 'Transfer' },
  { id: 'opt-avoid', value: '1', label: 'Avoid' },
  { id: 'opt-accept', value: '1', label: 'Accept' },
]);
itQuestionField('custom_values').options = JSON.stringify([
  { id: 'opt-mitigate', value: 'Mitigate', label: 'Mitigate' },
  { id: 'opt-transfer', value: 'Transfer', label: 'Transfer' },
  { id: 'opt-avoid', value: 'Avoid', label: 'Avoid' },
  { id: 'opt-accept', value: 'Accept', label: 'Accept' },
]);
answerField('answer_custom').options = JSON.stringify([
  { id: 'opt-mitigate', value: 'Mitigate', label: 'Mitigate' },
  { id: 'opt-transfer', value: 'Transfer', label: 'Transfer' },
  { id: 'opt-avoid', value: 'Avoid', label: 'Avoid' },
  { id: 'opt-accept', value: 'Accept', label: 'Accept' },
]);
await provisionEntityManagementIfMissing(db, input);
assert.equal(JSON.parse(itQuestionField('custom_values').options)[0].value, '1');
assert.equal(JSON.parse(itQuestionField('custom_values').options)[0].label, 'Mitigate');
assert.equal(JSON.parse(answerField('answer_custom').options)[0].value, '1');
assert.equal(JSON.parse(answerField('answer_custom').options)[0].label, 'Mitigate');
assert.deepEqual(itQuestion.submission_data[itQuestionField('custom_values').id], ['Mitigate', 'Transfer', 'Avoid', 'Accept']);
assert.equal(ratingQuestion.submission_data[itQuestionField('rating_choices').id], '1 Rare\n2 Unlikely\n3 Possible\n4 Likely\n5 Almost certain');
assert.equal(itQuestion.submission_data[itQuestionField('value_weights').id], 'Mitigate = 1\nTransfer = 1\nAvoid = 1\nAccept = 1');
assert.equal(ratingQuestion.submission_data[itQuestionField('value_weights').id], '1 Rare = 1\n2 Unlikely = 2\n3 Possible = 3\n4 Likely = 4\n5 Almost certain = 5');
answerField('answer_yes_no').options = JSON.stringify([
  { id: 'opt-yes', value: 'Yes', label: 'Yes' },
  { id: 'opt-no', value: 'No', label: 'No' },
]);
answerField('answer_rating').options = JSON.stringify([
  { id: 'opt-1', value: '1', label: '1' },
  { id: 'opt-2', value: '2', label: '2' },
  { id: 'opt-3', value: '3', label: '3' },
  { id: 'opt-4', value: '4', label: '4' },
  { id: 'opt-5', value: '5', label: '5' },
]);
await provisionEntityManagementIfMissing(db, input);
assert.equal(JSON.parse(answerField('answer_yes_no').options)[0].value, '1');
assert.equal(JSON.parse(answerField('answer_yes_no').options)[1].value, '0');
assert.equal(JSON.parse(answerField('answer_rating').options)[3].value, '4');
assert.equal(db.tables.form_fields.some((row) => row.label === 'Value Weights' && row.field_type === 'textarea'), true);
assert.equal(JSON.parse(itQuestionField('question_weight').custom_config).readOnly, true);
const customValuesConfig = JSON.parse(itQuestionField('custom_values').custom_config);
itQuestionField('custom_values').custom_config = JSON.stringify({ ...customValuesConfig, weightage: 3 });
await provisionEntityManagementIfMissing(db, input);
assert.equal(itQuestion.submission_data[itQuestionField('question_weight').id], 3);
itQuestionField('custom_values').custom_config = JSON.stringify({ ...customValuesConfig, weightage: 1 });
await provisionEntityManagementIfMissing(db, input);
assert.equal(itQuestion.submission_data[itQuestionField('question_weight').id], 1);
const ratingChoicesConfig = JSON.parse(itQuestionField('rating_choices').custom_config);
itQuestionField('rating_choices').custom_config = JSON.stringify({ ...ratingChoicesConfig, weightage: 4 });
await provisionEntityManagementIfMissing(db, input);
assert.equal(likelihoodQuestion.submission_data[itQuestionField('question_weight').id], 4);
assert.equal(itQuestion.submission_data[itQuestionField('question_weight').id], 1);
itQuestionField('rating_choices').custom_config = JSON.stringify({ ...ratingChoicesConfig, weightage: 1 });
await provisionEntityManagementIfMissing(db, input);
assert.equal(likelihoodQuestion.submission_data[itQuestionField('question_weight').id], 1);
const yesNoWeightOptions = JSON.parse(answerField('answer_yes_no').options);
yesNoWeightOptions[0].value = '2';
answerField('answer_yes_no').options = JSON.stringify(yesNoWeightOptions);
const ratingWeightOptions = JSON.parse(answerField('answer_rating').options);
ratingWeightOptions[3].value = '8';
answerField('answer_rating').options = JSON.stringify(ratingWeightOptions);
await provisionEntityManagementIfMissing(db, input);
assert.equal(yesNoQuestion.submission_data[itQuestionField('value_weights').id], 'Yes = 2\nNo = 0');
assert.equal(String(likelihoodQuestion.submission_data[itQuestionField('value_weights').id]).includes('4 Likely = 8'), true);
assert.equal(itQuestion.submission_data[itQuestionField('value_weights').id], 'Mitigate = 1\nTransfer = 1\nAvoid = 1\nAccept = 1');

console.log('Entity Management checks passed');
