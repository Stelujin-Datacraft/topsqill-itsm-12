import { randomUUID } from 'crypto';
import catalog from './entity-management.catalog.json';
import { extraLibraryQuestions } from './libraryQuestionBank';

const LIBRARY_QUESTION_COUNT = 5000;

const ASSET_REGISTER_REFERENCE_ID = 'grc.asset-register';
const ENTITY_MANAGEMENT_FORMS = catalog.forms as EntityFormSpec[];
const ENTITY_CROSS_LINKS = catalog.links;
const ENTITY_CHILD_LINKS = catalog.childLinks;
const ENTITY_CALCULATIONS = catalog.calculations as Array<{
  formReferenceId: string;
  key: string;
  label: string;
  outputKey: string;
  executeOn: string;
  watchKey?: string;
  dailyRefresh?: boolean;
  query: string;
  previousQuery?: string;
  previousLabel?: string;
  tooltip: string;
}>;
const ENTITY_ROLE_SPECS = catalog.roles;
const ENTITY_SOLUTION_NAME = 'Entity Management';
const ENTITY_STARTER_GROUPS = catalog.groups;
const ENTITY_STARTER_ASSESSMENTS = catalog.assessments as Array<Record<string, string>>;
const ENTITY_STARTER_QUESTIONS = catalog.questions as Array<Record<string, string>>;
const PREVIOUS_ASSESSMENT_DESCRIPTIONS = catalog.previousAssessmentDescriptions as Record<string, string>;
const ENTITY_GROUP_ASSESSMENTS = catalog.groupAssessments as Array<{ groupId: string; assessmentId: string }>;
const PREVIOUS_ENTITY_PAGE_NAMES = catalog.previousPages as Record<string, string>;
const RETIRED_ENTITY_FORMS = catalog.retiredForms as Array<{ referenceId: string; name: string; previousNames?: string[]; workflowReferenceIds: string[] }>;
const RETIRED_ENTITY_FIELDS = catalog.retiredFields as Array<{ formReferenceId: string; key: string; label: string }>;
const PREVIOUS_ROLLUP_METHOD_OPTIONS = catalog.previousRollupOptions as readonly string[];
const PREVIOUS_QUESTION_RESPONSE_OPTIONS = (catalog as { previousQuestionResponseOptions?: readonly string[] }).previousQuestionResponseOptions || ['Yes or No', 'Rating 1 to 5', 'Text'];
const ENTITY_REFERENCE_ID = 'grc.entity';
const ENTITY_GROUP_REFERENCE_ID = 'grc.entity-group';
const RISK_ASSESSMENT_REFERENCE_ID = 'grc.risk-assessment';
const RISK_ASSESSMENT_QUESTION_REFERENCE_ID = 'grc.risk-assessment-question';
const ENTITY_QUESTIONNAIRE_REFERENCE_ID = 'grc.entity-questionnaire';
const QUESTIONNAIRE_ANSWER_REFERENCE_ID = 'grc.questionnaire-answer';
const ENTITY_RELATIONSHIP_REFERENCE_ID = 'grc.entity-relationship';
const ENTITY_MANAGEMENT_REFERENCE_IDS = ENTITY_MANAGEMENT_FORMS.map((form) => form.referenceId);

function newRegulatoryId(): string {
  return randomUUID();
}

function regulatoryFormPermissionsJson(): string {
  return JSON.stringify({ view: ['*'], submit: ['*'], edit: ['admin'] });
}

async function ensureRegulatoryFormFillAccess(
  client: DbClient,
  formId: string,
  currentPermissions: unknown,
): Promise<void> {
  const parsed = typeof currentPermissions === 'string'
    ? (() => { try { return JSON.parse(currentPermissions); } catch { return {}; } })()
    : (currentPermissions && typeof currentPermissions === 'object' ? currentPermissions as { submit?: unknown } : {});
  const submit = Array.isArray(parsed.submit) ? parsed.submit : [];
  if (submit.includes('*')) return;
  const { error } = await client.from('forms').update({ permissions: regulatoryFormPermissionsJson() }).eq('id', formId);
  if (error) throw new Error(error.message || 'Failed to open the Entity Management form');
}

function pageIdForName(name: string): string {
  return `page-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
}

function optionList(labels: readonly string[]) {
  return labels.map((label) => ({
    id: `opt-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
    value: label,
    label,
  }));
}

function scoredOptionList(points: ReadonlyArray<readonly [string, number]>) {
  return points.map(([label, value]) => ({
    id: `opt-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
    value: String(value),
    label,
  }));
}

function fieldOptionList(item: { options?: readonly string[]; optionPoints?: ReadonlyArray<readonly [string, number]> }) {
  if (item.optionPoints) return scoredOptionList(item.optionPoints);
  if (item.options) return optionList(item.options);
  return undefined;
}

function starterChoiceOptions(raw: unknown, labels: readonly string[]): boolean {
  const parsed = typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return []; } })() : raw;
  if (!Array.isArray(parsed) || parsed.length !== labels.length) return false;
  return parsed.every((item, index) => {
    const label = typeof item === 'string' ? item : String(item?.label || item?.value || '');
    const value = typeof item === 'string' ? item : String(item?.value || item?.label || '');
    return label === labels[index] && value === labels[index];
  });
}

function resolveCalculationQuery(
  template: string,
  lookup: {
    formId: (referenceId?: string) => string | undefined;
    fieldId: (key: string, referenceId?: string) => string | undefined;
  },
): string | null {
  let missing = false;
  const resolved = template.replace(/\{\{(form|field)(?::([^}]+))?\}\}/g, (_token, kind: string, body?: string) => {
    const parts = (body || '').split(':');
    const id = kind === 'form'
      ? lookup.formId(body)
      : parts.length > 1 ? lookup.fieldId(parts[1], parts[0]) : lookup.fieldId(parts[0]);
    if (!id) missing = true;
    return id || '';
  });
  return missing ? null : resolved;
}

interface EntityFormSpec {
  referenceId: string;
  name: string;
  description: string;
  submissionPrefix: string;
  pages: readonly string[];
  previousName?: string;
  previousDescription?: string;
  fields: ReadonlyArray<{
    key: string;
    label: string;
    type: string;
    required: boolean;
    page: string;
    options?: readonly string[];
    optionPoints?: ReadonlyArray<readonly [string, number]>;
    defaultValue?: string;
    placeholder?: string;
    tooltip?: string;
    validation?: { unique?: boolean; trim?: boolean; min?: number; message?: string };
    enabled?: boolean;
    visible?: boolean;
    lifecycle?: boolean;
    readOnly?: boolean;
    previousLabel?: string;
    previousTooltip?: string;
    previousType?: string;
    adminOnly?: boolean;
  }>;
}

type DbError = { message?: string } | null;
type DbClient = { from: (table: string) => any };

export interface ProvisionEntityInput {
  organizationId: string;
  projectId: string;
  createdBy: string;
}

export interface ProvisionEntityResult {
  createdReferenceIds: string[];
  forms: Array<{ id: string; reference_id?: string; name?: string } & Record<string, unknown>>;
}

/**
 * Creates the Entity Management solution when it is missing.
 * Existing starter names and missing fields are upgraded.
 * An administrator's renamed forms, edited queries, and filled records are kept.
 */
export async function provisionEntityManagementIfMissing(
  client: DbClient,
  input: ProvisionEntityInput,
): Promise<ProvisionEntityResult> {
  const createdReferenceIds: string[] = [];
  const forms: ProvisionEntityResult['forms'] = [];

  await migrateRelationshipParents(client, input.projectId);

  for (const spec of ENTITY_MANAGEMENT_FORMS) {
    let form = await findForm(client, input.projectId, spec.referenceId);
    if (form) {
      await ensureRegulatoryFormFillAccess(client, form.id, form.permissions);
      form = await upgradeExistingForm(client, form, spec);
    } else {
      form = await insertForm(client, input, spec);
      createdReferenceIds.push(spec.referenceId);
    }
    forms.push(form);
  }

  const formsByReference = new Map<string, { id: string } & Record<string, unknown>>();
  for (const form of forms) {
    if (form.reference_id) formsByReference.set(String(form.reference_id), form);
  }
  await wireCrossLinks(client, formsByReference);
  await wireChildLinks(client, formsByReference);
  const calculationForms = new Map(formsByReference);
  for (const retired of RETIRED_ENTITY_FORMS) {
    const retiredForm = await findForm(client, input.projectId, retired.referenceId);
    if (retiredForm) calculationForms.set(retired.referenceId, retiredForm);
  }
  await wireCalculations(client, calculationForms);
  await retireRemovedForms(client, input.projectId);
  const solutionId = await ensureSolution(client, input, forms);
  await removeOtherSolutions(client, input.projectId, solutionId);
  await seedStarterRecords(client, input, formsByReference);
  await fillEmptyRiskAssessments(client, formsByReference);
  await ensureEntityQuestionnaires(client, input, formsByReference);
  await storeCustomValuesAsChoices(client, formsByReference);
  await ensureQuestionnaireCategoryPages(client, input, formsByReference);
  await ensureWorkflows(client, input, formsByReference);
  await ensureReports(client, input, formsByReference);
  await ensureAccess(client, input, forms, solutionId);

  return { createdReferenceIds, forms };
}

export { ENTITY_MANAGEMENT_REFERENCE_IDS };

function firstReference(value: unknown): { id?: string; submission_ref_id?: string } | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const item = value[0];
  if (typeof item === 'string') return { id: item, submission_ref_id: item };
  if (item && typeof item === 'object') return item as { id?: string; submission_ref_id?: string };
  return null;
}

/** Copies Entity Relationship parents onto Upstream Entity before that form is retired. */
async function migrateRelationshipParents(client: DbClient, projectId: string) {
  const relationship = await findForm(client, projectId, ENTITY_RELATIONSHIP_REFERENCE_ID);
  const entity = await findForm(client, projectId, ENTITY_REFERENCE_ID);
  if (!relationship || relationship.name !== 'Entity Relationship' || !entity) return;

  const relationshipFields = await fieldsForForm(client, relationship.id);
  const entityFields = await fieldsForForm(client, entity.id);
  const childField = relationshipFields.find((row) => libraryKeyOf(row) === 'child_entity')?.id;
  const parentField = relationshipFields.find((row) => libraryKeyOf(row) === 'parent_entity')?.id;
  const upstreamField = entityFields.find((row) => libraryKeyOf(row) === 'parent_entity')?.id;
  if (!childField || !parentField || !upstreamField) return;

  const entities = await submissionsFor(client, entity.id);
  const byId = new Map(entities.map((row) => [row.id, row]));
  const byRef = new Map(entities.filter((row) => row.submission_ref_id).map((row) => [String(row.submission_ref_id), row]));
  const relationships = await submissionsFor(client, relationship.id);

  for (const relationshipRow of relationships) {
    const data = parseSubmission(relationshipRow.submission_data);
    const childRef = firstReference(data[childField]);
    const parentRef = firstReference(data[parentField]);
    if (!childRef || !parentRef) continue;
    const child = (childRef.id && byId.get(childRef.id)) || (childRef.submission_ref_id && byRef.get(childRef.submission_ref_id)) || null;
    const parent = (parentRef.id && byId.get(parentRef.id)) || (parentRef.submission_ref_id && byRef.get(parentRef.submission_ref_id)) || null;
    if (!child || !parent || child.id === parent.id) continue;
    const current = parseSubmission(child.submission_data);
    if (Array.isArray(current[upstreamField]) && (current[upstreamField] as unknown[]).length > 0) continue;
    const next = { ...current, [upstreamField]: crossRefValue([parent], entity.id) };
    const { error } = await client.from('form_submissions').update({ submission_data: next }).eq('id', child.id);
    if (error) throw new Error(error.message || 'Failed to copy the upstream entity');
    child.submission_data = next;
  }
}

async function removeOtherSolutions(client: DbClient, projectId: string, keepSolutionId: string) {
  const { data, error } = await client.from('solutions').select('id, name').eq('project_id', projectId);
  if (error) throw new Error(error.message || 'Failed to load solutions');
  for (const solution of data || []) {
    if (String(solution.id) === keepSolutionId) continue;
    await client.from('solution_forms').delete().eq('solution_id', solution.id);
    const { error: deleteError } = await client.from('solutions').delete().eq('id', solution.id);
    if (deleteError) throw new Error(deleteError.message || `Failed to remove ${solution.name}`);
  }
}

async function retireRemovedForms(client: DbClient, projectId: string) {
  for (const retired of RETIRED_ENTITY_FORMS) {
    for (const workflowRef of retired.workflowReferenceIds) {
      const workflow = await findByReference(client, 'workflows', projectId, workflowRef);
      if (!workflow) continue;
      await client.from('workflow_triggers').delete().eq('target_workflow_id', workflow.id);
      await client.from('workflow_connections').delete().eq('workflow_id', workflow.id);
      await client.from('workflow_nodes').delete().eq('workflow_id', workflow.id);
      const { error } = await client.from('workflows').delete().eq('id', workflow.id);
      if (error) throw new Error(error.message || `Failed to remove ${retired.name} workflow`);
    }

    const dashboard = await findByReference(client, 'dashboards', projectId, `grc.entity.dashboard.${retired.referenceId}`);
    if (dashboard) {
      const { data: reports } = await client.from('reports').select('id').eq('dashboard_id', dashboard.id);
      for (const report of reports || []) {
        await client.from('report_components').delete().eq('report_id', report.id);
        await client.from('reports').delete().eq('id', report.id);
      }
      const { error } = await client.from('dashboards').delete().eq('id', dashboard.id);
      if (error) throw new Error(error.message || `Failed to remove ${retired.name} dashboard`);
    }

    const form = await findForm(client, projectId, retired.referenceId);
    const retiredNames = [retired.name, ...(retired.previousNames || [])];
    if (!form || !retiredNames.includes(String(form.name || ''))) continue;
    const { data: formWorkflows } = await client.from('workflows').select('id').eq('form_id', form.id);
    for (const workflow of formWorkflows || []) {
      await client.from('workflow_triggers').delete().eq('target_workflow_id', workflow.id);
      await client.from('workflow_connections').delete().eq('workflow_id', workflow.id);
      await client.from('workflow_nodes').delete().eq('workflow_id', workflow.id);
      await client.from('workflows').delete().eq('id', workflow.id);
    }
    await client.from('solution_forms').delete().eq('form_id', form.id);
    await client.from('form_submissions').delete().eq('form_id', form.id);
    await client.from('form_fields').delete().eq('form_id', form.id);
    const { error } = await client.from('forms').delete().eq('id', form.id);
    if (error) throw new Error(error.message || `Failed to remove ${retired.name}`);
  }
}

async function findForm(client: DbClient, projectId: string, referenceId: string) {
  const { data, error } = await client.from('forms').select('*').eq('project_id', projectId).eq('reference_id', referenceId).limit(1);
  if (error) throw new Error(error.message || `Failed to look up ${referenceId}`);
  const row = Array.isArray(data) ? data[0] : data;
  return (row || null) as ({ id: string; reference_id?: string; permissions?: unknown } & Record<string, unknown>) | null;
}

async function placeFieldAfter(
  client: DbClient,
  field: Record<string, any>,
  anchor: Record<string, any> | undefined,
  fields: Array<Record<string, any>>,
) {
  if (!anchor || field.label === undefined) return;
  const anchorOrder = Number(anchor.field_order) || 0;
  const current = Number(field.field_order) || 0;
  if (current <= anchorOrder + 1) return;
  for (const row of fields) {
    const order = Number(row.field_order) || 0;
    if (row.id === field.id || order <= anchorOrder) continue;
    const { error } = await client.from('form_fields').update({ field_order: order + 1 }).eq('id', row.id);
    if (error) throw new Error(error.message || 'Failed to place the field');
    row.field_order = order + 1;
  }
  const { error } = await client.from('form_fields').update({ field_order: anchorOrder + 1 }).eq('id', field.id);
  if (error) throw new Error(error.message || 'Failed to place the field');
  field.field_order = anchorOrder + 1;
}

async function fieldsForForm(client: DbClient, formId: string) {
  const { data, error } = await client.from('form_fields').select('id, form_id, label, field_type, custom_config, field_order, options, tooltip, required, is_visible, placeholder').eq('form_id', formId);
  if (error) throw new Error(error.message || 'Failed to load form fields');
  return (data || []) as Array<Record<string, any>>;
}

function parseConfig(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object') return raw as Record<string, any>;
  return {};
}

function libraryKeyOf(row: Record<string, any>): string | undefined {
  const key = parseConfig(row.custom_config).libraryKey;
  return typeof key === 'string' ? key : undefined;
}

function fieldRow(formId: string, item: EntityFormSpec['fields'][number], id: string, order: number) {
  return {
    id,
    form_id: formId,
    field_type: item.type,
    label: item.label,
    placeholder: item.placeholder || '',
    required: item.required,
    default_value: item.defaultValue ?? null,
    options: fieldOptionList(item) ? JSON.stringify(fieldOptionList(item)) : null,
    validation: item.validation ? JSON.stringify(item.validation) : null,
    permissions: JSON.stringify({ read: ['*'], write: ['*'] }),
    triggers: JSON.stringify([]),
    is_visible: item.visible !== false,
    is_enabled: item.enabled !== false,
    current_value: '',
    tooltip: item.tooltip || '',
    error_message: '',
    field_order: order,
    custom_config: JSON.stringify({
      libraryKey: item.key,
      ...(item.lifecycle ? { displayAsLifecycle: true, requireCommentOnChange: true, slaWarningHours: 48 } : {}),
      ...(item.type === 'file' ? { maxFiles: 5, maxFileSizeMB: 10, acceptedTypes: '' } : {}),
      ...(item.readOnly ? { readOnly: true } : {}),
      ...(item.adminOnly ? { adminOnly: true } : {}),
    }),
  };
}

function optionValues(raw: unknown): string[] {
  const parsed = typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return []; } })() : raw;
  if (!Array.isArray(parsed)) return [];
  return parsed.map((item) => (typeof item === 'string' ? item : String(item?.value || item?.label || ''))).filter(Boolean);
}

async function upgradeExistingForm(
  client: DbClient,
  form: { id: string; reference_id?: string; name?: string; description?: string; pages?: unknown } & Record<string, unknown>,
  spec: EntityFormSpec,
) {
  const patch: Record<string, unknown> = {};
  if (spec.previousName && form.name === spec.previousName) patch.name = spec.name;
  if (spec.previousDescription && form.description === spec.previousDescription) patch.description = spec.description;

  let pages = parsePages(form.pages);
  let pagesChanged = false;
  for (const page of pages) {
    const previous = page.name ? Object.entries(PREVIOUS_ENTITY_PAGE_NAMES).find(([, oldName]) => oldName === page.name) : undefined;
    if (previous && spec.pages.includes(previous[0]) && !pages.some((item) => item.name === previous[0])) {
      page.name = previous[0];
      pagesChanged = true;
    }
  }

  const fields = await fieldsForForm(client, form.id);
  const byKey = new Map(fields.map((row) => [libraryKeyOf(row), row]));
  let nextOrder = fields.reduce((max, row) => Math.max(max, Number(row.field_order) || 0), 0);

  for (const item of spec.fields) {
    const existing = byKey.get(item.key);
    if (existing) {
      const fieldPatch: Record<string, unknown> = {};
      if (item.previousLabel && existing.label === item.previousLabel) fieldPatch.label = item.label;
      if (item.visible === false && existing.is_visible !== false) fieldPatch.is_visible = false;
      if (item.previousTooltip && existing.tooltip === item.previousTooltip) fieldPatch.tooltip = item.tooltip || '';
      if (item.key === 'entity_groups' && item.required && existing.required !== true && [item.label, item.previousLabel].includes(existing.label)) {
        fieldPatch.required = true;
      }
      if (item.key === 'questionnaire' && item.required === false && existing.required !== false) fieldPatch.required = false;
      if (item.readOnly && [item.label, item.previousLabel].includes(existing.label)) {
        const config = parseConfig(existing.custom_config);
        if (config.readOnly === undefined) {
          fieldPatch.custom_config = JSON.stringify({ ...config, readOnly: true });
        }
      }
      if (item.adminOnly) {
        const config = parseConfig(fieldPatch.custom_config ?? existing.custom_config);
        if (config.adminOnly !== true) fieldPatch.custom_config = JSON.stringify({ ...config, adminOnly: true });
      }
      if (spec.referenceId === QUESTIONNAIRE_ANSWER_REFERENCE_ID && item.key === 'required_question') {
        const original = parseConfig(existing.custom_config);
        const config = parseConfig(fieldPatch.custom_config ?? existing.custom_config);
        const previousTooltips = [
          item.previousTooltip,
          'Copied from the question. Yes means this question must be answered before the questionnaire is submitted.',
        ];
        if ((!existing.tooltip || previousTooltips.includes(existing.tooltip)) && existing.tooltip !== item.tooltip) fieldPatch.tooltip = item.tooltip || '';
        if (original.adminOnly !== true) {
          const next: Record<string, unknown> = { ...config, adminOnly: true };
          if (original.readOnly === true) delete next.readOnly;
          fieldPatch.custom_config = JSON.stringify(next);
        }
      }
      if (spec.referenceId === ENTITY_QUESTIONNAIRE_REFERENCE_ID && item.key === 'lifecycle_status' && item.options) {
        const current = optionValues(existing.options);
        const previous = ['Draft', 'Active', 'Under Review', 'Suspended', 'Retired'];
        if (current.length === previous.length && previous.every((option, index) => current[index] === option)) {
          fieldPatch.options = JSON.stringify(optionList(item.options));
          fieldPatch.default_value = item.defaultValue || 'Assigned';
        }
      }
      if (item.key === 'rollup_method') {
        const current = optionValues(existing.options);
        if (current.length === PREVIOUS_ROLLUP_METHOD_OPTIONS.length && PREVIOUS_ROLLUP_METHOD_OPTIONS.every((option, index) => current[index] === option)) {
          fieldPatch.options = JSON.stringify(optionList(item.options || []));
        }
      }
      if (item.key === 'source_form') {
        const current = optionValues(existing.options);
        if (current.length === 2 && current[0] === 'Asset Register' && current[1] === 'None') {
          fieldPatch.options = JSON.stringify(optionList(item.options || []));
        }
      }
      if (item.key === 'response_type') {
        const current = optionValues(existing.options);
        if (current.length === PREVIOUS_QUESTION_RESPONSE_OPTIONS.length && PREVIOUS_QUESTION_RESPONSE_OPTIONS.every((option, index) => current[index] === option)) {
          fieldPatch.options = JSON.stringify(optionList(item.options || []));
        }
      }
      if ((item.key === 'answer_custom' || item.key === 'custom_values' || item.key === 'answer_yes_no' || item.key === 'answer_rating') && item.optionPoints && starterChoiceOptions(existing.options, item.optionPoints.map(([label]) => label))) {
        fieldPatch.options = JSON.stringify(fieldOptionList(item));
      }
      if (item.previousType && existing.field_type === item.previousType && [item.label, item.previousLabel].includes(existing.label)) {
        fieldPatch.field_type = item.type;
        if ((item.options || item.optionPoints) && optionValues(existing.options).length === 0) fieldPatch.options = JSON.stringify(fieldOptionList(item));
        if (item.placeholder && (!existing.placeholder || existing.placeholder === 'One value per line' || existing.placeholder === 'One choice=weight per line')) {
          fieldPatch.placeholder = item.placeholder;
        }
        existing.field_type = item.type;
      }
      if (Object.keys(fieldPatch).length > 0) {
        const { error } = await client.from('form_fields').update(fieldPatch).eq('id', existing.id);
        if (error) throw new Error(error.message || `Failed to update ${item.label}`);
      }
      const labels = [item.label, item.previousLabel].filter(Boolean);
      if (labels.includes(existing.label)) {
        const currentPage = pages.find((page) => (page.fields || []).includes(existing.id));
        if (currentPage?.name !== item.page) {
          if (currentPage) currentPage.fields = currentPage.fields.filter((fieldId) => fieldId !== existing.id);
          let target = pages.find((page) => page.name === item.page);
          if (!target) {
            target = { id: pageIdForName(item.page), name: item.page, order: pages.length, fields: [] };
            pages.push(target);
          }
          if (!target.fields.includes(existing.id)) target.fields.push(existing.id);
          pagesChanged = true;
        }
      }
      if ((item.key === 'custom_values' || item.key === 'value_weights' || item.key === 'custom_selection' || item.key === 'answer_custom') && existing.label === item.label) {
        const anchorKey = item.key === 'custom_values' ? 'response_type' : item.key === 'value_weights' ? 'custom_values' : item.key === 'custom_selection' ? 'value_weights' : 'answer_text';
        await placeFieldAfter(client, existing, byKey.get(anchorKey), fields);
      }
      continue;
    }
    nextOrder += 1;
    const id = newRegulatoryId();
    const insertedField = fieldRow(form.id, item, id, nextOrder);
    const { error } = await client.from('form_fields').insert(insertedField);
    if (error) throw new Error(error.message || `Failed to add ${item.label}`);
    byKey.set(item.key, insertedField as typeof fields[number]);
    let page = pages.find((entry) => entry.name === item.page);
    if (!page) {
      page = { id: pageIdForName(item.page), name: item.page, order: pages.length, fields: [] };
      pages.push(page);
    }
    page.fields.push(id);
    if (item.key === 'risk_assessments') {
      const groupField = byKey.get('entity_groups');
      if (groupField && page.fields.includes(groupField.id)) {
        page.fields = page.fields.filter((fieldId) => fieldId !== id);
        const groupIndex = page.fields.indexOf(groupField.id);
        page.fields.splice(groupIndex + 1, 0, id);
      }
    }
    const anchorKey = item.key === 'custom_values' ? 'response_type' : item.key === 'value_weights' ? 'custom_values' : item.key === 'custom_selection' ? 'value_weights' : item.key === 'answer_custom' ? 'answer_text' : '';
    const anchor = anchorKey ? byKey.get(anchorKey) : undefined;
    if (anchor && page.fields.includes(anchor.id)) {
      page.fields = page.fields.filter((fieldId) => fieldId !== id);
      page.fields.splice(page.fields.indexOf(anchor.id) + 1, 0, id);
    }
    if (anchor) await placeFieldAfter(client, { id, field_order: nextOrder, label: item.label }, anchor, [...fields, { id, field_order: nextOrder }]);
    pagesChanged = true;
  }

  const retired = RETIRED_ENTITY_FIELDS.filter((item) => item.formReferenceId === spec.referenceId);
  for (const item of retired) {
    const existing = byKey.get(item.key);
    if (!existing || existing.label !== item.label) continue;
    const { error } = await client.from('form_fields').delete().eq('id', existing.id);
    if (error) throw new Error(error.message || `Failed to remove ${item.label}`);
    for (const page of pages) page.fields = (page.fields || []).filter((fieldId) => fieldId !== existing.id);
    pagesChanged = true;
  }

  const keptPages = pages.filter((page) => (page.fields || []).length > 0 || spec.pages.includes(page.name || ''));
  if (keptPages.length !== pages.length) {
    pages = keptPages;
    pagesChanged = true;
  }

  const starterPageNames = new Set(spec.pages);
  if (pages.length === spec.pages.length && pages.every((page) => starterPageNames.has(page.name || ''))) {
    const ordered = spec.pages.map((name, order) => {
      const page = pages.find((item) => item.name === name)!;
      return { ...page, order };
    });
    if (ordered.some((page, index) => page.name !== pages[index]?.name)) {
      pages = ordered;
      pagesChanged = true;
    }
  }

  if (pagesChanged) patch.pages = JSON.stringify(pages);
  if (Object.keys(patch).length === 0) return form;
  const { error } = await client.from('forms').update(patch).eq('id', form.id);
  if (error) throw new Error(error.message || `Failed to upgrade ${spec.name}`);
  return { ...form, ...patch };
}

async function ensureAssetScopedEntitiesField(
  client: DbClient,
  form: { id: string; pages?: unknown } & Record<string, unknown>,
) {
  const fields = await fieldsForForm(client, form.id);
  if (fields.some((row) => libraryKeyOf(row) === 'scoped_entities')) return form;
  const id = newRegulatoryId();
  const order = fields.reduce((max, row) => Math.max(max, Number(row.field_order) || 0), 0) + 1;
  const { error } = await client.from('form_fields').insert(fieldRow(form.id, {
    key: 'scoped_entities',
    label: 'Scoped Entities',
    type: 'cross-reference',
    required: false,
    page: 'Classification and Location',
    tooltip: 'Entities generated from this asset. The critical-asset filter writes this link and does not change the other asset fields.',
  }, id, order));
  if (error) throw new Error(error.message || 'Failed to add Scoped Entities');
  const pages = parsePages(form.pages);
  const page = pages.find((entry) => entry.name === 'Classification and Location') || pages[pages.length - 1];
  if (page) {
    page.fields.push(id);
    const { error: pageError } = await client.from('forms').update({ pages: JSON.stringify(pages) }).eq('id', form.id);
    if (pageError) throw new Error(pageError.message || 'Failed to place Scoped Entities');
    return { ...form, pages: JSON.stringify(pages) };
  }
  return form;
}

async function insertForm(client: DbClient, input: ProvisionEntityInput, spec: EntityFormSpec) {
  const idByKey = new Map(spec.fields.map((item) => [item.key, newRegulatoryId()]));
  const fields = spec.fields.map((item) => ({
    id: idByKey.get(item.key)!,
    type: item.type,
    label: item.label,
    placeholder: item.placeholder || '',
    required: item.required,
    defaultValue: item.defaultValue,
    options: fieldOptionList(item),
    validation: item.validation,
    enabled: item.enabled !== false,
    tooltip: item.tooltip || '',
    pageId: pageIdForName(item.page),
    customConfig: {
      libraryKey: item.key,
      ...(item.lifecycle ? { displayAsLifecycle: true, requireCommentOnChange: true, slaWarningHours: 48 } : {}),
      ...(item.type === 'file' ? { maxFiles: 5, maxFileSizeMB: 10, acceptedTypes: '' } : {}),
      ...(item.readOnly ? { readOnly: true } : {}),
      ...(item.adminOnly ? { adminOnly: true } : {}),
    },
  }));
  const pages = spec.pages.map((name, order) => ({
    id: pageIdForName(name),
    name,
    order,
    fields: spec.fields.filter((item) => item.page === name).map((item) => idByKey.get(item.key)!),
  }));

  const { data: formRow, error: formError } = await client.from('forms').insert({
    name: spec.name,
    description: spec.description,
    organization_id: input.organizationId,
    project_id: input.projectId,
    status: 'active',
    created_by: input.createdBy,
    is_public: false,
    reference_id: spec.referenceId,
    submission_prefix: spec.submissionPrefix,
    permissions: regulatoryFormPermissionsJson(),
    share_settings: JSON.stringify({ allowPublicAccess: false, sharedUsers: [] }),
    field_rules: JSON.stringify([]),
    form_rules: JSON.stringify([]),
    layout: JSON.stringify({ columns: 2 }),
    pages: JSON.stringify(pages),
  }).select().single();
  if (formError || !formRow) throw new Error(formError?.message || `Failed to create ${spec.name}`);

  const fieldRows = fields.map((item, index) => ({
    id: item.id,
    form_id: formRow.id,
    field_type: item.type,
    label: item.label,
    placeholder: item.placeholder,
    required: item.required,
    default_value: item.defaultValue ?? null,
    options: item.options ? JSON.stringify(item.options) : null,
    validation: item.validation ? JSON.stringify(item.validation) : null,
    permissions: JSON.stringify({ read: ['*'], write: ['*'] }),
    triggers: JSON.stringify([]),
    is_visible: true,
    is_enabled: item.enabled,
    current_value: '',
    tooltip: item.tooltip,
    error_message: '',
    field_order: index,
    custom_config: JSON.stringify(item.customConfig),
  }));
  const { error: fieldError } = await client.from('form_fields').insert(fieldRows) as { error: DbError };
  if (fieldError) {
    await client.from('forms').delete().eq('id', formRow.id);
    throw new Error(fieldError.message || `Failed to create ${spec.name} fields`);
  }
  return formRow as { id: string; reference_id?: string } & Record<string, unknown>;
}

async function displayColumnIds(client: DbClient, formId: string, keys: readonly string[]) {
  const fields = await fieldsForForm(client, formId);
  return keys.flatMap((key) => {
    const match = fields.find((row) => libraryKeyOf(row) === key);
    return match?.id ? [String(match.id)] : [];
  });
}

async function wireCrossLinks(client: DbClient, forms: Map<string, { id: string } & Record<string, unknown>>) {
  for (const link of ENTITY_CROSS_LINKS) {
    const source = forms.get(link.sourceReferenceId);
    const target = forms.get(link.targetReferenceId);
    if (!source || !target) continue;
    const fields = await fieldsForForm(client, source.id);
    const row = fields.find((item) => libraryKeyOf(item) === link.libraryKey);
    if (!row) continue;
    const displayColumns = await displayColumnIds(client, target.id, link.displayKeys);
    if (displayColumns.length !== link.displayKeys.length) continue;
    const config = parseConfig(row.custom_config);
    const starterTargetNames = new Set([link.targetFormName, 'Entity Type', 'Entity Group']);
    if (
      config.targetFormId === target.id
      && Array.isArray(config.displayColumns)
      && config.displayColumns.length === displayColumns.length
      && (!config.targetFormName || config.targetFormName === link.targetFormName || !starterTargetNames.has(String(config.targetFormName)))
    ) continue;
    const { error } = await client.from('form_fields').update({
      custom_config: JSON.stringify({
        ...config,
        libraryKey: link.libraryKey,
        targetFormId: target.id,
        targetFormName: link.targetFormName,
        displayColumns,
        tableDisplayFields: displayColumns,
        hyperlinkField: displayColumns[0],
        enableSorting: true,
        enableSearch: true,
        pageSize: 10,
      }),
    }).eq('id', row.id);
    if (error) throw new Error(error.message || 'Failed to configure cross-reference');
  }
}

async function wireChildLinks(client: DbClient, forms: Map<string, { id: string } & Record<string, unknown>>) {
  for (const link of ENTITY_CHILD_LINKS) {
    const form = forms.get(link.formReferenceId);
    const parent = forms.get(link.parentReferenceId);
    if (!form || !parent) continue;
    const parentFields = await fieldsForForm(client, parent.id);
    const parentField = parentFields.find((item) => libraryKeyOf(item) === link.parentLibraryKey);
    if (!parentField) continue;
    const fields = await fieldsForForm(client, form.id);
    const row = fields.find((item) => libraryKeyOf(item) === link.libraryKey);
    if (!row) continue;
    const displayColumns = await displayColumnIds(client, parent.id, link.displayKeys);
    const config = parseConfig(row.custom_config);
    const alreadyLinked = config.parentFormId === parent.id && config.parentFieldId === parentField.id;
    const editor = link.responseEditor;
    const currentEditor = config.responseEditor && typeof config.responseEditor === 'object'
      ? config.responseEditor as { notesFieldId?: string; guidanceFieldId?: string; customValuesFieldId?: string; customSelectionFieldId?: string; evidenceFieldId?: string; ratingChoicesFieldId?: string; weightedScoreFieldId?: string; requiredQuestionFieldId?: string; answerFieldIds?: Record<string, string> }
      : null;
    const missingEditorKey = Boolean(currentEditor && (
      (editor?.notesKey && !currentEditor.notesFieldId)
      || (editor?.customValuesKey && !currentEditor.customValuesFieldId)
      || (editor?.customSelectionKey && !currentEditor.customSelectionFieldId)
      || (editor?.guidanceKey && !currentEditor.guidanceFieldId)
      || (editor?.evidenceKey && !currentEditor.evidenceFieldId)
      || (editor?.ratingChoicesKey && !currentEditor.ratingChoicesFieldId)
      || (editor?.weightedScoreKey && !currentEditor.weightedScoreFieldId)
      || (editor?.requiredQuestionKey && !currentEditor.requiredQuestionFieldId)
      || (editor?.answerKeys?.['Custom Values'] && !currentEditor.answerFieldIds?.['Custom Values'])
    ));
    const installEditor = Boolean(editor && (!('responseEditor' in config) || missingEditorKey));
    const currentColumns = Array.isArray(config.displayColumns) ? config.displayColumns.map(String) : [];
    const idsFor = (keys: readonly string[]) => keys.map((key) => parentFields.find((item) => libraryKeyOf(item) === key)?.id).filter((id): id is string => Boolean(id));
    const sameColumns = (left: string[], right: string[]) => left.length === right.length && left.every((id, index) => id === right[index]);
    const starterColumns = [
      idsFor(link.displayKeys),
      idsFor(link.displayKeys.filter((key: string) => key !== 'guidance')),
      idsFor([...link.displayKeys.filter((key: string) => key !== 'guidance'), 'response_type']),
      ...(link.libraryKey === 'answers' ? [idsFor(['question_id', 'question_text']), idsFor(['question_id', 'question_text', 'required_question'])] : []),
    ];
    const usingStarterColumns = currentColumns.length === 0 || starterColumns.some((columns) => sameColumns(currentColumns, columns));
    const columnsChanged = displayColumns.length > 0 && usingStarterColumns && !sameColumns(currentColumns, displayColumns);
    const needsGridDefaults = Boolean(alreadyLinked && (
      (link.aiSummary && config.aiSummary === undefined)
      || (link.aiAutofill && config.aiAutofill === undefined)
      || (link.hideRecordActions && config.showSelectRecords === undefined)
      || (editor && (config.showAnswer === undefined || config.showGuidance === undefined || config.showNotes === undefined || config.showEvidence === undefined))
    ));
    if (alreadyLinked && !installEditor && !columnsChanged && !needsGridDefaults) continue;
    const columnFor = (key: string) => parentFields.find((item) => libraryKeyOf(item) === key)?.id;
    const responseEditor = installEditor && editor ? {
      ...(currentEditor || {}),
      questionFieldId: columnFor(editor.questionKey),
      responseTypeFieldId: columnFor(editor.responseTypeKey),
      answerFieldIds: Object.fromEntries(Object.entries(editor.answerKeys).map(([type, key]) => [type, columnFor(key)])),
      ...(editor.notesKey ? { notesFieldId: columnFor(editor.notesKey) } : {}),
      ...(editor.guidanceKey ? { guidanceFieldId: columnFor(editor.guidanceKey) } : {}),
      ...(editor.customValuesKey ? { customValuesFieldId: columnFor(editor.customValuesKey) } : {}),
      ...(editor.customSelectionKey ? { customSelectionFieldId: columnFor(editor.customSelectionKey) } : {}),
      ...(editor.evidenceKey ? { evidenceFieldId: columnFor(editor.evidenceKey) } : {}),
      ...(editor.ratingChoicesKey ? { ratingChoicesFieldId: columnFor(editor.ratingChoicesKey) } : {}),
      ...(editor.questionWeightKey ? { questionWeightFieldId: columnFor(editor.questionWeightKey) } : {}),
      ...(editor.answerCompleteKey ? { answerCompleteFieldId: columnFor(editor.answerCompleteKey) } : {}),
      ...(editor.answerScoreKey ? { answerScoreFieldId: columnFor(editor.answerScoreKey) } : {}),
      ...(editor.weightedScoreKey ? { weightedScoreFieldId: columnFor(editor.weightedScoreKey) } : {}),
      ...(editor.requiredQuestionKey ? { requiredQuestionFieldId: columnFor(editor.requiredQuestionKey) } : {}),
    } : undefined;
    const { error } = await client.from('form_fields').update({
      custom_config: JSON.stringify({
        ...config,
        ...(!alreadyLinked && {
          libraryKey: link.libraryKey,
          parentFormId: parent.id,
          parentFieldId: parentField.id,
          targetFormId: parent.id,
          enableSorting: true,
          enableSearch: true,
        }),
        ...((!alreadyLinked || columnsChanged) && {
          displayColumns,
          tableDisplayFields: displayColumns,
        }),
        ...(responseEditor && { responseEditor }),
        ...(link.aiSummary && config.aiSummary === undefined ? { aiSummary: true } : {}),
        ...(link.aiAutofill && config.aiAutofill === undefined ? { aiAutofill: true } : {}),
        ...(link.hideRecordActions && config.showSelectRecords === undefined ? { showSelectRecords: false, showCreateAndLink: false } : {}),
        ...(editor && config.showAnswer === undefined ? { showAnswer: true } : {}),
        ...(editor && config.showGuidance === undefined ? { showGuidance: true } : {}),
        ...(editor && config.showNotes === undefined ? { showNotes: true } : {}),
        ...(editor && config.showEvidence === undefined ? { showEvidence: true } : {}),
      }),
    }).eq('id', row.id);
    if (error) throw new Error(error.message || 'Failed to configure child cross-reference');
  }
}

async function wireCalculations(client: DbClient, forms: Map<string, { id: string } & Record<string, unknown>>) {
  for (const calc of ENTITY_CALCULATIONS) {
    const form = forms.get(calc.formReferenceId);
    if (!form) continue;
    const fields = await fieldsForForm(client, form.id);
    const existing = fields.find((row) => libraryKeyOf(row) === calc.key);
    const idByKey = new Map<string, string>();
    for (const [referenceId, item] of forms) {
      const itemFields = referenceId === calc.formReferenceId ? fields : await fieldsForForm(client, item.id);
      for (const row of itemFields) {
        const key = libraryKeyOf(row);
        if (!key) continue;
        idByKey.set(key, row.id);
        idByKey.set(`${referenceId}:${key}`, row.id);
      }
    }
    const lookup = {
      formId: (referenceId?: string) => (referenceId ? forms.get(referenceId)?.id : form.id),
      fieldId: (key: string, referenceId?: string) => (referenceId ? idByKey.get(`${referenceId}:${key}`) : idByKey.get(key)),
    };
    const query = resolveCalculationQuery(calc.query, lookup);
    if (!query) continue;
    if (existing) {
      const config = parseConfig(existing.custom_config);
      const previous = calc.previousQuery ? resolveCalculationQuery(calc.previousQuery, lookup) : null;
      const fieldPatch: Record<string, unknown> = {};
      if (calc.previousLabel && existing.label === calc.previousLabel) fieldPatch.label = calc.label;
      if (previous && config.query === previous && config.query !== query) {
        fieldPatch.tooltip = calc.tooltip;
        fieldPatch.custom_config = JSON.stringify({ ...config, query });
      }
      if (Object.keys(fieldPatch).length > 0) {
        const { error } = await client.from('form_fields').update(fieldPatch).eq('id', existing.id);
        if (error) throw new Error(error.message || `Failed to update ${calc.label}`);
      }
      continue;
    }
    const output = fields.find((row) => libraryKeyOf(row) === calc.outputKey);
    const watch = calc.watchKey ? fields.find((row) => libraryKeyOf(row) === calc.watchKey) : output;
    const id = newRegulatoryId();
    const nextOrder = fields.reduce((max, row) => Math.max(max, Number(row.field_order) || 0), 0) + 1;
    const { error } = await client.from('form_fields').insert({
      id,
      form_id: form.id,
      field_type: 'query-field',
      label: calc.label,
      placeholder: '',
      required: false,
      default_value: null,
      options: null,
      validation: null,
      permissions: JSON.stringify({ read: ['*'], write: ['*'] }),
      triggers: JSON.stringify([]),
      is_visible: true,
      is_enabled: true,
      current_value: '',
      tooltip: calc.tooltip,
      error_message: '',
      field_order: nextOrder,
      custom_config: JSON.stringify({
        libraryKey: calc.key,
        query,
        executeOn: calc.executeOn,
        targetFieldId: watch?.id || output?.id,
        displayMode: 'data',
        showResults: true,
        maxResults: 10,
        refreshInterval: 0,
        enableValidation: true,
        dailyRefresh: calc.dailyRefresh === true,
      }),
    });
    if (error) throw new Error(error.message || `Failed to add ${calc.label}`);
    const pages = parsePages(form.pages);
    const page = pages.find((item) => output && item.fields.includes(output.id)) || pages[pages.length - 1];
    if (page) {
      const after = output ? page.fields.indexOf(output.id) : -1;
      page.fields.splice(after === -1 ? page.fields.length : after + 1, 0, id);
      const { error: pageError } = await client.from('forms').update({ pages: JSON.stringify(pages) }).eq('id', form.id);
      if (pageError) throw new Error(pageError.message || 'Failed to place calculation field');
      form.pages = JSON.stringify(pages);
    }
  }
}

function parsePages(raw: unknown): Array<{ id: string; name?: string; order?: number; fields: string[] }> {
  if (Array.isArray(raw)) return raw as Array<{ id: string; fields: string[] }>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function ensureSolution(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Array<{ id: string }>,
) {
  const { data, error } = await client.from('solutions').select('id, name, description').eq('project_id', input.projectId).eq('name', ENTITY_SOLUTION_NAME).limit(1);
  if (error) throw new Error(error.message || 'Failed to look up Entity Management');
  let solution = Array.isArray(data) ? data[0] : data;
  const solutionDescription = 'Backbone scope for GRC. Entity groups, risk assessments, and entities.';
  const previousSolutionDescriptions = [
    'Backbone scope for GRC. Entity groups and entities.',
    'Backbone scope for GRC. Entity classes, types, tiers, and entities.',
    'Backbone scope for GRC. Entity classes, types, tiers, filters, entities, and relationships.',
    'Backbone scope for GRC. Entity classes, types, tiers, filters, entities, relationships, assessment packs, and scope assignments.',
    'Backbone scope for GRC. Entities, types, groups, relationships, assessment packs, and scope assignments.',
  ];
  if (!solution) {
    const inserted = await client.from('solutions').insert({
      organization_id: input.organizationId,
      project_id: input.projectId,
      name: ENTITY_SOLUTION_NAME,
      description: solutionDescription,
      color: 'teal',
      created_by: input.createdBy,
    }).select().single();
    if (inserted.error || !inserted.data) throw new Error(inserted.error?.message || 'Failed to create Entity Management');
    solution = inserted.data;
  } else if (previousSolutionDescriptions.includes(String(solution.description || ''))) {
    const { error: descriptionError } = await client.from('solutions').update({ description: solutionDescription }).eq('id', solution.id);
    if (descriptionError) throw new Error(descriptionError.message || 'Failed to update Entity Management');
  }
  for (const form of forms) {
    const { error: linkError } = await client.from('solution_forms').upsert(
      { solution_id: solution.id, form_id: form.id, added_by: input.createdBy },
      { onConflict: 'form_id' },
    );
    if (linkError) throw new Error(linkError.message || 'Failed to place form in Entity Management');
  }
  return String(solution.id);
}

async function ensureAccess(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Array<{ id: string }>,
  _solutionId: string,
) {
  const resources: Array<{ type: string; id: string }> = forms.map((form) => ({ type: 'form', id: form.id }));
  const workflows = await listByProject(client, 'workflows', input.projectId, 'grc.entity.');
  const dashboards = await listByProject(client, 'dashboards', input.projectId, 'grc.entity.');
  const reports = await listByProject(client, 'reports', input.projectId, 'grc.entity.');
  for (const row of workflows) resources.push({ type: 'workflow', id: row.id });
  for (const row of dashboards) resources.push({ type: 'dashboard', id: row.id });
  for (const row of reports) resources.push({ type: 'report', id: row.id });

  for (const spec of ENTITY_ROLE_SPECS) {
    const { data, error } = await client.from('roles').select('id, name').eq('organization_id', input.organizationId).eq('name', spec.name).limit(1);
    if (error) throw new Error(error.message || `Failed to look up ${spec.name}`);
    let role = Array.isArray(data) ? data[0] : data;
    if (!role) {
      const inserted = await client.from('roles').insert({
        organization_id: input.organizationId,
        name: spec.name,
        description: `${spec.name} for Entity Management. An administrator can change these permissions in Roles and Access.`,
        created_by: input.createdBy,
        top_level_access: 'no_access',
      }).select().single();
      if (inserted.error || !inserted.data) throw new Error(inserted.error?.message || `Failed to create ${spec.name}`);
      role = inserted.data;
    }
    const { data: groups, error: groupError } = await client.from('groups').select('id, name').eq('organization_id', input.organizationId).eq('name', spec.name).limit(1);
    if (groupError) throw new Error(groupError.message || `Failed to look up group ${spec.name}`);
    if (!Array.isArray(groups) || groups.length === 0) {
      const insertedGroup = await client.from('groups').insert({
        organization_id: input.organizationId,
        name: spec.name,
        role_id: role.id,
        created_by: input.createdBy,
      });
      if (insertedGroup.error) throw new Error(insertedGroup.error.message || `Failed to create group ${spec.name}`);
    }
    const { data: existingPerms, error: permError } = await client.from('role_permissions').select('resource_type, resource_id, permission_type').eq('role_id', role.id);
    if (permError) throw new Error(permError.message || 'Failed to load role permissions');
    const have = new Set((existingPerms || []).map((row: any) => `${row.resource_type}:${row.resource_id}:${row.permission_type}`));
    const rows = [];
    for (const resource of resources) {
      for (const permission of spec.access) {
        const key = `${resource.type}:${resource.id}:${permission}`;
        if (have.has(key)) continue;
        rows.push({ role_id: role.id, resource_type: resource.type, resource_id: resource.id, permission_type: permission });
      }
    }
    if (rows.length > 0) {
      const { error: insertError } = await client.from('role_permissions').insert(rows);
      if (insertError) throw new Error(insertError.message || 'Failed to save role permissions');
    }
  }
}

async function listByProject(client: DbClient, table: string, projectId: string, prefix: string) {
  const { data, error } = await client.from(table).select('id, reference_id').eq('project_id', projectId);
  if (error) throw new Error(error.message || `Failed to load ${table}`);
  return ((data || []) as Array<{ id: string; reference_id?: string | null }>).filter((row) => String(row.reference_id || '').startsWith(prefix));
}

let pendingAssessmentActions: {
  questionnaireAction: Record<string, unknown>;
  linkQuestionsAction: Record<string, unknown>;
  answerAction: Record<string, unknown>;
} | null = null;

async function ensureWorkflows(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  pendingAssessmentActions = null;
  await ensureQuestionnaireWorkflows(client, input, forms);
  await ensureOneWorkflowPerForm(client, input, forms);
  const question = forms.get(RISK_ASSESSMENT_QUESTION_REFERENCE_ID);
  const answer = forms.get(QUESTIONNAIRE_ANSWER_REFERENCE_ID);
  if (question && answer) {
    const questionKeys = keyMap(await fieldsForForm(client, question.id));
    const answerKeys = keyMap(await fieldsForForm(client, answer.id));
    await addMissingAnswerMapping(client, input.projectId, questionKeys.get('custom_values'), answerKeys.get('custom_values'));
    await addMissingAnswerMapping(client, input.projectId, questionKeys.get('value_weights'), answerKeys.get('value_weights'));
    await addMissingAnswerMapping(client, input.projectId, questionKeys.get('custom_selection'), answerKeys.get('custom_selection'));
    await addMissingAnswerMapping(client, input.projectId, questionKeys.get('rating_choices'), answerKeys.get('rating_choices'));
    await addMissingAnswerMapping(client, input.projectId, questionKeys.get('question_weight'), answerKeys.get('question_weight'));
    await removeStaleAnswerMappings(client, input.projectId, answerKeys);
  }
  await removeStarterAgentWorkflows(client, input.projectId);
}

async function ensureWorkflowsLegacy(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  const entity = forms.get(ENTITY_REFERENCE_ID);
  if (!entity) return;
  const entityFields = await fieldsForForm(client, entity.id);
  const owner = entityFields.find((row) => libraryKeyOf(row) === 'entity_owner');
  const lifecycle = entityFields.find((row) => libraryKeyOf(row) === 'lifecycle_status');
  const standing = entityFields.find((row) => libraryKeyOf(row) === 'review_standing');
  if (!owner || !lifecycle) return;

  await ensureNotifyWorkflow(client, input, {
    referenceId: 'grc.entity.agent.activated',
    name: 'Entity activation agent',
    description: 'Notifies the submitter when an entity is submitted. An administrator can change the recipient later.',
    formId: entity.id,
    formName: 'Entity',
    ownerFieldId: owner.id,
    subject: 'Entity submitted',
    message: 'An entity record was submitted. Review the owner, groups, and next review date.',
  });
  await ensureNotifyWorkflow(client, input, {
    referenceId: 'grc.entity.agent.active',
    name: 'Entity active agent',
    description: 'Notifies the submitter when Lifecycle Status is Active.',
    formId: entity.id,
    formName: 'Entity',
    ownerFieldId: owner.id,
    conditionFieldId: lifecycle.id,
    conditionLabel: 'Lifecycle Status',
    conditionValue: 'Active',
    subject: 'Entity is active',
    message: 'This entity is Active. Confirm the owner, groups, and review date.',
  });
  if (standing) {
    await ensureScheduleWorkflow(client, input, {
      referenceId: 'grc.entity.agent.review-due',
      name: 'Entity review agent',
      description: 'Each day, notifies the submitter when Review Standing is Overdue. An administrator can change the filter and the recipient later.',
      formId: entity.id,
      formName: 'Entity',
      standingFieldId: standing.id,
    });
  }

  const reviewAgents = [
    { referenceId: ENTITY_GROUP_REFERENCE_ID, slug: 'group', name: 'Entity Group', ownerKey: 'group_owner' },
    { referenceId: RISK_ASSESSMENT_REFERENCE_ID, slug: 'assessment', name: 'Risk Assessment', ownerKey: 'assessment_owner' },
  ];
  for (const item of reviewAgents) {
    const form = forms.get(item.referenceId);
    if (!form) continue;
    const fields = await fieldsForForm(client, form.id);
    const owner = fields.find((row) => libraryKeyOf(row) === item.ownerKey);
    const standing = fields.find((row) => libraryKeyOf(row) === 'review_standing');
    if (owner) {
      await ensureNotifyWorkflow(client, input, {
        referenceId: `grc.entity.agent.${item.slug}-submitted`,
        name: `${item.name} agent`,
        description: `Notifies the submitter when a ${item.name.toLowerCase()} is submitted.`,
        formId: form.id,
        formName: item.name,
        ownerFieldId: owner.id,
        subject: `${item.name} submitted`,
        message: `A ${item.name.toLowerCase()} was submitted. Review the owner and the next review date.`,
      });
    }
    if (standing) {
      await ensureScheduleWorkflow(client, input, {
        referenceId: `grc.entity.agent.${item.slug}-review-due`,
        name: `${item.name} review agent`,
        description: `Each day, notifies the submitter when ${item.name} Review Standing is Overdue.`,
        formId: form.id,
        formName: item.name,
        standingFieldId: standing.id,
      });
    }
  }

  await ensureCriticalAssetWorkflows(client, input, forms);
  await ensureQuestionnaireWorkflows(client, input, forms);
  await renameStarterWorkflows(client, input.projectId);
}

async function renameStarterWorkflows(client: DbClient, projectId: string) {
  const renames = [
    { referenceId: 'grc.entity.agent.group-submitted', from: 'Entity Type agent', to: 'Entity Group agent', previousDescription: 'Notifies the submitter when a entity type is submitted.', description: 'Notifies the submitter when a entity group is submitted.' },
    { referenceId: 'grc.entity.agent.group-review-due', from: 'Entity Type review agent', to: 'Entity Group review agent', previousDescription: 'Each day, notifies the submitter when Entity Type Review Standing is Overdue.', description: 'Each day, notifies the submitter when Entity Group Review Standing is Overdue.' },
  ];
  for (const item of renames) {
    const { data, error } = await client.from('workflows').select('id, name, description').eq('project_id', projectId).eq('reference_id', item.referenceId).limit(1);
    if (error) throw new Error(error.message || `Failed to look up ${item.referenceId}`);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) continue;
    const patch: Record<string, string> = {};
    if (row.name === item.from) patch.name = item.to;
    if (row.description === item.previousDescription && (row.name === item.from || row.name === item.to)) patch.description = item.description;
    if (Object.keys(patch).length === 0) continue;
    const { error: updateError } = await client.from('workflows').update(patch).eq('id', row.id);
    if (updateError) throw new Error(updateError.message || `Failed to rename ${item.to}`);
  }
}

async function findWorkflow(client: DbClient, projectId: string, referenceId: string) {
  const { data, error } = await client.from('workflows').select('id, reference_id').eq('project_id', projectId).eq('reference_id', referenceId).limit(1);
  if (error) throw new Error(error.message || `Failed to look up ${referenceId}`);
  const row = Array.isArray(data) ? data[0] : data;
  return row || null;
}

async function ensureNotifyWorkflow(
  client: DbClient,
  input: ProvisionEntityInput,
  spec: {
    referenceId: string;
    name: string;
    description: string;
    formId: string;
    formName: string;
    ownerFieldId: string;
    subject: string;
    message: string;
    conditionFieldId?: string;
    conditionLabel?: string;
    conditionValue?: string;
    recipientFieldId?: string;
  },
) {
  if (await findWorkflow(client, input.projectId, spec.referenceId)) return;
  const { data: workflow, error } = await client.from('workflows').insert({
    name: spec.name,
    description: spec.description,
    organization_id: input.organizationId,
    project_id: input.projectId,
    created_by: input.createdBy,
    status: 'active',
    reference_id: spec.referenceId,
    form_id: spec.formId,
    enrollment_mode: 'allow_always',
    notify_on_failure: true,
  }).select().single();
  if (error || !workflow) throw new Error(error?.message || `Failed to create ${spec.name}`);

  const startId = newRegulatoryId();
  const conditionId = newRegulatoryId();
  const actionId = newRegulatoryId();
  const endId = newRegulatoryId();
  const skipId = newRegulatoryId();
  const hasCondition = Boolean(spec.conditionFieldId && spec.conditionValue);
  const nodes = [
    { id: startId, workflow_id: workflow.id, node_type: 'start', label: 'Start', position_x: 80, position_y: 40, config: { triggerType: 'form_submission', triggerFormId: spec.formId, triggerFormName: spec.formName } },
    ...(hasCondition ? [{
      id: conditionId, workflow_id: workflow.id, node_type: 'condition', label: 'Lifecycle is Active', position_x: 80, position_y: 160,
      config: {
        formId: spec.formId,
        fieldId: spec.conditionFieldId,
        fieldLabel: spec.conditionLabel,
        fieldType: 'select',
        operator: '==',
        value: spec.conditionValue,
        enhancedCondition: {
          systemType: 'field_level',
          logicalOperator: 'AND',
          conditions: [{
            id: 'cond_main',
            systemType: 'field_level',
            fieldLevelCondition: {
              formId: spec.formId,
              fieldId: spec.conditionFieldId,
              fieldLabel: spec.conditionLabel,
              fieldType: 'select',
              operator: '==',
              value: spec.conditionValue,
            },
          }],
        },
      },
    }] : []),
    {
      id: actionId, workflow_id: workflow.id, node_type: 'action', label: 'Notify owner', position_x: 80, position_y: 280,
      config: {
        actionType: 'send_notification',
        notificationConfig: {
          type: 'in_app',
          subject: spec.subject,
          message: spec.message,
          recipientConfig: spec.recipientFieldId
            ? { type: 'dynamic', emails: [], dynamicFieldPath: spec.recipientFieldId }
            : { type: 'form_submitter', emails: [] },
        },
      },
    },
    { id: endId, workflow_id: workflow.id, node_type: 'end', label: 'Complete', position_x: 80, position_y: 400, config: {} },
    ...(hasCondition ? [{ id: skipId, workflow_id: workflow.id, node_type: 'end', label: 'Skipped', position_x: 280, position_y: 280, config: {} }] : []),
  ];
  const { error: nodeError } = await client.from('workflow_nodes').insert(nodes);
  if (nodeError) throw new Error(nodeError.message || `Failed to create ${spec.name} steps`);
  const connections = hasCondition
    ? [
      { workflow_id: workflow.id, source_node_id: startId, target_node_id: conditionId },
      { workflow_id: workflow.id, source_node_id: conditionId, target_node_id: actionId, condition_type: 'true', source_handle: 'true' },
      { workflow_id: workflow.id, source_node_id: conditionId, target_node_id: skipId, condition_type: 'false', source_handle: 'false' },
      { workflow_id: workflow.id, source_node_id: actionId, target_node_id: endId },
    ]
    : [
      { workflow_id: workflow.id, source_node_id: startId, target_node_id: actionId },
      { workflow_id: workflow.id, source_node_id: actionId, target_node_id: endId },
    ];
  const { error: connectionError } = await client.from('workflow_connections').insert(connections);
  if (connectionError) throw new Error(connectionError.message || `Failed to connect ${spec.name}`);
  const { error: triggerError } = await client.from('workflow_triggers').insert({
    organization_id: input.organizationId,
    trigger_id: `${workflow.id}_onFormSubmit_${spec.formId}`,
    target_workflow_id: workflow.id,
    trigger_type: 'onFormSubmit',
    source_form_id: spec.formId,
    is_active: true,
    created_by: input.createdBy,
    metadata: { nodeId: startId, nodeType: 'start' },
  });
  if (triggerError) throw new Error(triggerError.message || `Failed to trigger ${spec.name}`);
}

async function ensureScheduleWorkflow(
  client: DbClient,
  input: ProvisionEntityInput,
  spec: { referenceId: string; name: string; description: string; formId: string; formName: string; standingFieldId: string },
) {
  if (await findWorkflow(client, input.projectId, spec.referenceId)) return;
  const { data: workflow, error } = await client.from('workflows').insert({
    name: spec.name,
    description: spec.description,
    organization_id: input.organizationId,
    project_id: input.projectId,
    created_by: input.createdBy,
    status: 'active',
    reference_id: spec.referenceId,
    form_id: spec.formId,
    enrollment_mode: 'allow_always',
    notify_on_failure: true,
  }).select().single();
  if (error || !workflow) throw new Error(error?.message || `Failed to create ${spec.name}`);
  const startId = newRegulatoryId();
  const actionId = newRegulatoryId();
  const endId = newRegulatoryId();
  const { error: nodeError } = await client.from('workflow_nodes').insert([
    {
      id: startId, workflow_id: workflow.id, node_type: 'start', label: 'Daily review check', position_x: 80, position_y: 40,
      config: {
        triggerType: 'schedule',
        triggerFormId: spec.formId,
        triggerFormName: spec.formName,
        scheduleRunMode: 'records',
        schedule: { frequency: 'daily', time: '08:00', interval: 1, timezone: 'Asia/Kolkata' },
        scheduleFilter: {
          conditions: [{ field: spec.standingFieldId, operator: 'equals', value: 'Overdue', fieldType: 'select' }],
        },
      },
    },
    {
      id: actionId, workflow_id: workflow.id, node_type: 'action', label: 'Notify owner', position_x: 80, position_y: 180,
      config: {
        actionType: 'send_notification',
        notificationConfig: {
          type: 'in_app',
          subject: `${spec.formName} review is overdue`,
          message: `Review Standing for this ${spec.formName.toLowerCase()} is Overdue.`,
          recipientConfig: { type: 'form_submitter', emails: [] },
        },
      },
    },
    { id: endId, workflow_id: workflow.id, node_type: 'end', label: 'Complete', position_x: 80, position_y: 320, config: {} },
  ]);
  if (nodeError) throw new Error(nodeError.message || `Failed to create ${spec.name} steps`);
  const { error: connectionError } = await client.from('workflow_connections').insert([
    { workflow_id: workflow.id, source_node_id: startId, target_node_id: actionId },
    { workflow_id: workflow.id, source_node_id: actionId, target_node_id: endId },
  ]);
  if (connectionError) throw new Error(connectionError.message || `Failed to connect ${spec.name}`);
}

function criticalAssetSubmitCondition(formId: string, criticalityFieldId: string, scopedFieldId: string) {
  return {
    formId,
    fieldId: criticalityFieldId,
    fieldLabel: 'Asset Criticality',
    fieldType: 'select',
    operator: '==',
    value: 'Critical',
    enhancedCondition: {
      systemType: 'field_level',
      logicalOperator: 'AND',
      conditions: [
        {
          id: 'cond_main',
          systemType: 'field_level',
          fieldLevelCondition: {
            formId,
            fieldId: criticalityFieldId,
            fieldLabel: 'Asset Criticality',
            fieldType: 'select',
            operator: '==',
            value: 'Critical',
          },
        },
        {
          id: 'cond_scoped',
          systemType: 'field_level',
          fieldLevelCondition: {
            formId,
            fieldId: scopedFieldId,
            fieldLabel: 'Scoped Entities',
            fieldType: 'cross-reference',
            operator: 'is_empty',
            value: '',
          },
        },
      ],
    },
  };
}

async function upgradeCriticalAssetSubmitWorkflow(
  client: DbClient,
  workflowId: string,
  spec: { formId: string; criticalityFieldId: string; scopedFieldId?: string; description: string; previousDescription?: string },
) {
  if (!spec.scopedFieldId) return;
  const { data: workflowRows } = await client.from('workflows').select('id, description').eq('id', workflowId).limit(1);
  const workflow = Array.isArray(workflowRows) ? workflowRows[0] : workflowRows;
  if (spec.previousDescription && workflow?.description === spec.previousDescription) {
    const { error } = await client.from('workflows').update({ description: spec.description }).eq('id', workflowId);
    if (error) throw new Error(error.message || 'Failed to update the critical asset entity agent');
  }
  const { data: nodes, error: nodeError } = await client.from('workflow_nodes').select('id, label, node_type, config').eq('workflow_id', workflowId);
  if (nodeError) throw new Error(nodeError.message || 'Failed to read the critical asset entity agent');
  const condition = (Array.isArray(nodes) ? nodes : []).find((row: { node_type?: string }) => row.node_type === 'condition');
  if (!condition || condition.label !== 'Asset Criticality is Critical') return;
  const config = typeof condition.config === 'string' ? JSON.parse(condition.config) : condition.config;
  const conditions = config?.enhancedCondition?.conditions;
  const onlyCritical = Array.isArray(conditions)
    && conditions.length === 1
    && conditions[0]?.fieldLevelCondition?.fieldId === spec.criticalityFieldId
    && conditions[0]?.fieldLevelCondition?.value === 'Critical';
  if (!onlyCritical) return;
  const { error } = await client.from('workflow_nodes').update({
    label: 'Critical asset is not yet scoped',
    config: criticalAssetSubmitCondition(spec.formId, spec.criticalityFieldId, spec.scopedFieldId),
  }).eq('id', condition.id);
  if (error) throw new Error(error.message || 'Failed to update the critical asset entity agent condition');
}

async function upgradeCriticalAssetScope(
  client: DbClient,
  workflowId: string,
  entityFieldIds: Set<string>,
  groupFieldId?: string,
  groupValue?: unknown,
  assessmentFieldId?: string,
  assessmentValue?: unknown,
) {
  const { data: nodes, error } = await client.from('workflow_nodes').select('id, node_type, config').eq('workflow_id', workflowId);
  if (error) throw new Error(error.message || 'Failed to read the critical asset workflow');
  const actionNode = (Array.isArray(nodes) ? nodes : []).find((row: { node_type?: string }) => row.node_type === 'action');
  if (!actionNode) return;
  const config = typeof actionNode.config === 'string' ? JSON.parse(actionNode.config) : actionNode.config;
  const values = Array.isArray(config?.fieldValues) ? config.fieldValues as Array<{ fieldId?: string; valueType?: string; staticValue?: unknown }> : [];
  const starter = values.some((item) => item.staticValue === 'Generated from the Asset Register by the critical asset entity filter.');
  if (!starter) return;
  const next = values.filter((item) => item.fieldId && entityFieldIds.has(item.fieldId));
  if (groupFieldId && groupValue && !next.some((item) => item.fieldId === groupFieldId)) {
    next.push({ fieldId: groupFieldId, valueType: 'static', staticValue: groupValue });
  }
  if (assessmentFieldId && assessmentValue && !next.some((item) => item.fieldId === assessmentFieldId)) {
    next.push({ fieldId: assessmentFieldId, valueType: 'static', staticValue: assessmentValue });
  }
  if (JSON.stringify(next) === JSON.stringify(values)) return;
  const { error: updateError } = await client.from('workflow_nodes').update({
    config: { ...config, fieldValues: next },
  }).eq('id', actionNode.id);
  if (updateError) throw new Error(updateError.message || 'Failed to update the critical asset workflow');
}

async function recordByCode(client: DbClient, formId: string, codeKey: string, code: string) {
  const fields = await fieldsForForm(client, formId);
  const codeField = fields.find((row) => libraryKeyOf(row) === codeKey);
  if (!codeField) return null;
  const rows = await submissionsFor(client, formId);
  return rows.find((row) => String(parseSubmission(row.submission_data)[codeField.id] || '') === code) || null;
}

function linkedRecordAction(spec: {
  entityFormId: string;
  scopedFieldId: string;
  mappings: Array<{ sourceFieldId: string; targetFieldId: string }>;
  values: Array<{ fieldId: string; staticValue: unknown }>;
}) {
  return {
    actionType: 'create_linked_record',
    crossReferenceFieldId: spec.scopedFieldId,
    targetFormId: spec.entityFormId,
    recordCount: 1,
    autoLinkBack: true,
    fieldMappings: spec.mappings,
    fieldValues: spec.values.map((item) => ({ fieldId: item.fieldId, valueType: 'static', staticValue: item.staticValue })),
  };
}

async function ensureCriticalAssetWorkflows(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  const asset = forms.get(ASSET_REGISTER_REFERENCE_ID);
  const entity = forms.get(ENTITY_REFERENCE_ID);
  const groupForm = forms.get(ENTITY_GROUP_REFERENCE_ID);
  const assessmentForm = forms.get(RISK_ASSESSMENT_REFERENCE_ID);
  if (!asset || !entity || !groupForm || !assessmentForm) return;

  const assetFields = await fieldsForForm(client, asset.id);
  const entityFields = await fieldsForForm(client, entity.id);
  const assetKey = (key: string) => assetFields.find((row) => libraryKeyOf(row) === key)?.id;
  const entityKey = (key: string) => entityFields.find((row) => libraryKeyOf(row) === key)?.id;
  const criticalityId = assetKey('asset_criticality');
  const scopedId = assetKey('scoped_entities');
  const assetId = assetKey('asset_id');
  const assetName = assetKey('asset_name');
  const assetOwner = assetKey('asset_owner');
  if (!criticalityId || !scopedId || !assetId || !assetName || !assetOwner) return;

  const itGroup = await recordByCode(client, groupForm.id, 'entity_group_id', 'GROUP-IT');
  const itAssessment = await recordByCode(client, assessmentForm.id, 'risk_assessment_id', 'RAS-IT');
  if (!itGroup || !itAssessment) return;

  const requiredTargets = ['entity_id', 'entity_name', 'entity_owner', 'source_record_id', 'criticality', 'description', 'entity_groups', 'risk_assessments', 'refers_to_existing_record', 'source_form', 'lifecycle_status'];
  if (requiredTargets.some((key) => !entityKey(key))) return;

  const action = linkedRecordAction({
    entityFormId: entity.id,
    scopedFieldId: scopedId,
    mappings: [
      { sourceFieldId: assetId, targetFieldId: entityKey('entity_id')! },
      { sourceFieldId: assetName, targetFieldId: entityKey('entity_name')! },
      { sourceFieldId: assetOwner, targetFieldId: entityKey('entity_owner')! },
      { sourceFieldId: assetId, targetFieldId: entityKey('source_record_id')! },
      { sourceFieldId: criticalityId, targetFieldId: entityKey('criticality')! },
    ],
    values: [
      { fieldId: entityKey('description')!, staticValue: 'Generated from the Asset Register by the critical asset entity filter.' },
      { fieldId: entityKey('entity_groups')!, staticValue: crossRefValue([itGroup], groupForm.id) },
      { fieldId: entityKey('risk_assessments')!, staticValue: crossRefValue([itAssessment], assessmentForm.id) },
      { fieldId: entityKey('refers_to_existing_record')!, staticValue: 'Yes' },
      { fieldId: entityKey('source_form')!, staticValue: 'Asset Register' },
      { fieldId: entityKey('lifecycle_status')!, staticValue: 'Active' },
    ],
  });

  await ensureAssetGenerationWorkflow(client, input, {
    referenceId: 'grc.entity.agent.critical-asset-submit',
    name: 'Critical asset entity agent',
    description: 'When an Asset Register record is submitted with Asset Criticality Critical and Scoped Entities is empty, creates one entity that refers to that asset. An administrator can change the filter later.',
    previousDescription: 'When an Asset Register record is submitted with Asset Criticality Critical, creates one entity that refers to that asset. An administrator can change the filter later.',
    formId: asset.id,
    formName: 'Asset Register',
    trigger: 'submit',
    criticalityFieldId: criticalityId,
    scopedFieldId: scopedId,
    action,
    entityFieldIds: new Set(entityFields.map((row) => String(row.id))),
    groupFieldId: entityKey('entity_groups'),
    groupValue: crossRefValue([itGroup], groupForm.id),
    assessmentFieldId: entityKey('risk_assessments'),
    assessmentValue: crossRefValue([itAssessment], assessmentForm.id),
  });
  await ensureAssetGenerationWorkflow(client, input, {
    referenceId: 'grc.entity.agent.critical-asset-daily',
    name: 'Critical asset scope agent',
    description: 'Each day, creates one entity for each Asset Register record whose Asset Criticality is Critical and that does not already have a scoped entity.',
    formId: asset.id,
    formName: 'Asset Register',
    trigger: 'schedule',
    criticalityFieldId: criticalityId,
    scopedFieldId: scopedId,
    action,
    entityFieldIds: new Set(entityFields.map((row) => String(row.id))),
    groupFieldId: entityKey('entity_groups'),
    groupValue: crossRefValue([itGroup], groupForm.id),
    assessmentFieldId: entityKey('risk_assessments'),
    assessmentValue: crossRefValue([itAssessment], assessmentForm.id),
  });
}

async function ensureAssetGenerationWorkflow(
  client: DbClient,
  input: ProvisionEntityInput,
  spec: {
    referenceId: string;
    name: string;
    description: string;
    formId: string;
    formName: string;
    trigger: 'submit' | 'schedule';
    previousDescription?: string;
    criticalityFieldId: string;
    scopedFieldId?: string;
    action: Record<string, unknown>;
    entityFieldIds: Set<string>;
    groupFieldId?: string;
    groupValue?: unknown;
    assessmentFieldId?: string;
    assessmentValue?: unknown;
  },
) {
  const existing = await findWorkflow(client, input.projectId, spec.referenceId);
  if (existing) {
    if (spec.trigger === 'submit' && spec.scopedFieldId) {
      await upgradeCriticalAssetSubmitWorkflow(client, existing.id, spec);
    }
    await upgradeCriticalAssetScope(client, existing.id, spec.entityFieldIds, spec.groupFieldId, spec.groupValue, spec.assessmentFieldId, spec.assessmentValue);
    return;
  }
  const { data: workflow, error } = await client.from('workflows').insert({
    name: spec.name,
    description: spec.description,
    organization_id: input.organizationId,
    project_id: input.projectId,
    created_by: input.createdBy,
    status: 'active',
    reference_id: spec.referenceId,
    form_id: spec.formId,
    enrollment_mode: 'once_per_record',
    notify_on_failure: true,
  }).select().single();
  if (error || !workflow) throw new Error(error?.message || `Failed to create ${spec.name}`);

  const startId = newRegulatoryId();
  const conditionId = newRegulatoryId();
  const actionId = newRegulatoryId();
  const endId = newRegulatoryId();
  const skipId = newRegulatoryId();
  const startConfig = spec.trigger === 'schedule'
    ? {
      triggerType: 'schedule',
      triggerFormId: spec.formId,
      triggerFormName: spec.formName,
      scheduleRunMode: 'records',
      schedule: { frequency: 'daily', time: '07:00', interval: 1, timezone: 'Asia/Kolkata' },
      scheduleFilter: {
        conditions: [
          { field: spec.criticalityFieldId, operator: 'equals', value: 'Critical', fieldType: 'select' },
          { field: spec.scopedFieldId, operator: 'is_empty', value: '', fieldType: 'cross-reference' },
        ],
        logic: '1 AND 2',
      },
    }
    : { triggerType: 'form_submission', triggerFormId: spec.formId, triggerFormName: spec.formName };

  const nodes = [
    { id: startId, workflow_id: workflow.id, node_type: 'start', label: 'Start', position_x: 80, position_y: 40, config: startConfig },
    ...(spec.trigger === 'submit' ? [{
      id: conditionId, workflow_id: workflow.id, node_type: 'condition', label: 'Critical asset is not yet scoped', position_x: 80, position_y: 160,
      config: criticalAssetSubmitCondition(spec.formId, spec.criticalityFieldId, spec.scopedFieldId || ''),
    }] : []),
    { id: actionId, workflow_id: workflow.id, node_type: 'action', label: 'Create entity', position_x: 80, position_y: 280, config: spec.action },
    { id: endId, workflow_id: workflow.id, node_type: 'end', label: 'Complete', position_x: 80, position_y: 400, config: {} },
    ...(spec.trigger === 'submit' ? [{ id: skipId, workflow_id: workflow.id, node_type: 'end', label: 'Skipped', position_x: 280, position_y: 280, config: {} }] : []),
  ];
  const { error: nodeError } = await client.from('workflow_nodes').insert(nodes);
  if (nodeError) throw new Error(nodeError.message || `Failed to create ${spec.name} steps`);
  const connections = spec.trigger === 'submit'
    ? [
      { workflow_id: workflow.id, source_node_id: startId, target_node_id: conditionId },
      { workflow_id: workflow.id, source_node_id: conditionId, target_node_id: actionId, condition_type: 'true', source_handle: 'true' },
      { workflow_id: workflow.id, source_node_id: conditionId, target_node_id: skipId, condition_type: 'false', source_handle: 'false' },
      { workflow_id: workflow.id, source_node_id: actionId, target_node_id: endId },
    ]
    : [
      { workflow_id: workflow.id, source_node_id: startId, target_node_id: actionId },
      { workflow_id: workflow.id, source_node_id: actionId, target_node_id: endId },
    ];
  const { error: connectionError } = await client.from('workflow_connections').insert(connections);
  if (connectionError) throw new Error(connectionError.message || `Failed to connect ${spec.name}`);
  if (spec.trigger === 'submit') {
    const { error: triggerError } = await client.from('workflow_triggers').insert({
      organization_id: input.organizationId,
      trigger_id: `${workflow.id}_onFormSubmit_${spec.formId}`,
      target_workflow_id: workflow.id,
      trigger_type: 'onFormSubmit',
      source_form_id: spec.formId,
      is_active: true,
      created_by: input.createdBy,
      metadata: { nodeId: startId, nodeType: 'start' },
    });
    if (triggerError) throw new Error(triggerError.message || `Failed to trigger ${spec.name}`);
  }
}

async function ensureReports(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  for (const referenceId of ENTITY_MANAGEMENT_REFERENCE_IDS) {
    const form = forms.get(referenceId);
    if (!form) continue;
    const dashboardRef = `grc.entity.dashboard.${referenceId}`;
    let dashboard = await findByReference(client, 'dashboards', input.projectId, dashboardRef);
    const formSpec = ENTITY_MANAGEMENT_FORMS.find((item) => item.referenceId === referenceId);
    if (dashboard && formSpec?.previousName && dashboard.name === `${formSpec.previousName} dashboard`) {
      const nextName = `${formSpec.name} dashboard`;
      const { error: renameError } = await client.from('dashboards').update({
        name: nextName,
        description: `Starter reports for ${formSpec.name}. An administrator can change these reports later.`,
      }).eq('id', dashboard.id);
      if (renameError) throw new Error(renameError.message || `Failed to rename ${nextName}`);
      dashboard = { ...dashboard, name: nextName };
    }
    if (!dashboard) {
      const inserted = await client.from('dashboards').insert({
        name: `${String(form.name || referenceId)} dashboard`,
        description: `Starter reports for ${String(form.name || referenceId)}. An administrator can change these reports later.`,
        organization_id: input.organizationId,
        project_id: input.projectId,
        created_by: input.createdBy,
        reference_id: dashboardRef,
        form_id: form.id,
        is_public: false,
        layout: [],
      }).select().single();
      if (inserted.error || !inserted.data) throw new Error(inserted.error?.message || 'Failed to create dashboard');
      dashboard = inserted.data;
    }
    const fields = await fieldsForForm(client, form.id);
    const reports = reportSpecs(String(form.name || referenceId), form.id, fields);
    const layout: Array<{ i: string; x: number; y: number; w: number; h: number }> = [];
    for (const [index, spec] of reports.entries()) {
      const reportRef = `grc.entity.report.${referenceId}.${index + 1}`;
      let report = await findByReference(client, 'reports', input.projectId, reportRef);
      if (report && formSpec?.previousName && String(report.name || '').startsWith(`${formSpec.previousName} `)) {
        const nextName = `${formSpec.name}${String(report.name).slice(formSpec.previousName.length)}`;
        const { error: renameError } = await client.from('reports').update({ name: nextName, description: nextName }).eq('id', report.id);
        if (renameError) throw new Error(renameError.message || `Failed to rename ${nextName}`);
        report = { ...report, name: nextName };
      }
      if (!report) {
        const inserted = await client.from('reports').insert({
          name: spec.name,
          description: spec.description,
          organization_id: input.organizationId,
          project_id: input.projectId,
          created_by: input.createdBy,
          dashboard_id: dashboard.id,
          reference_id: reportRef,
          is_public: false,
        }).select().single();
        if (inserted.error || !inserted.data) throw new Error(inserted.error?.message || `Failed to create ${spec.name}`);
        report = inserted.data;
        const { error: componentError } = await client.from('report_components').insert({
          report_id: report.id,
          type: spec.type,
          config: spec.config,
          layout: { x: 0, y: 0, w: 6, h: 8 },
        });
        if (componentError) throw new Error(componentError.message || `Failed to add ${spec.name}`);
      }
      layout.push({ i: report.id, x: (index % 2) * 6, y: Math.floor(index / 2) * 8, w: 6, h: 8 });
    }
    await client.from('dashboards').update({ layout }).eq('id', dashboard.id);
  }
}

async function findByReference(client: DbClient, table: string, projectId: string, referenceId: string) {
  const { data, error } = await client.from(table).select('id, reference_id, name').eq('project_id', projectId).eq('reference_id', referenceId).limit(1);
  if (error) throw new Error(error.message || `Failed to look up ${referenceId}`);
  const row = Array.isArray(data) ? data[0] : data;
  return row || null;
}

function reportSpecs(formName: string, formId: string, fields: Array<Record<string, any>>) {
  const byKey = (key: string) => fields.find((row) => libraryKeyOf(row) === key);
  const lifecycle = byKey('lifecycle_status');
  const nameField = fields.find((row) => row.field_type === 'text');
  const review = byKey('next_review_date') || byKey('effective_date') || byKey('start_date');
  const standing = byKey('review_standing');
  const criticality = byKey('criticality');
  const score = byKey('rolled_up_score') || byKey('entity_score');
  const chart = (title: string, field: Record<string, any> | undefined, chartType: 'bar' | 'donut' | 'pie' | 'line') => ({
    name: title,
    description: title,
    type: 'chart',
    config: {
      formId,
      chartType,
      title,
      xAxis: field?.id,
      dimensions: field?.id ? [field.id] : [],
      aggregationType: 'count',
      aggregationEnabled: true,
      colorTheme: 'default',
    },
  });
  const metric = (title: string, filters?: Array<{ field: string; operator: string; value: string }>) => ({
    name: title,
    description: title,
    type: 'metric-card',
    config: { title, formId, aggregation: 'count', filters: filters || [] },
  });
  const columns = [nameField, lifecycle, review].filter(Boolean).map((item) => item!.id);
  return [
    metric(`${formName} records`),
    metric(`${formName} active`, lifecycle ? [{ field: lifecycle.id, operator: 'equals', value: 'Active' }] : []),
    chart(`${formName} by lifecycle`, lifecycle, 'donut'),
    chart(`${formName} lifecycle bars`, lifecycle, 'bar'),
    chart(`${formName} review trend`, review, 'line'),
    standing ? chart(`${formName} review standing`, standing, 'pie') : metric(`${formName} with a review date`, review ? [{ field: review.id, operator: 'is_not_empty', value: '' }] : []),
    criticality ? chart(`${formName} by criticality`, criticality, 'bar') : chart(`${formName} by lifecycle share`, lifecycle, 'pie'),
    score ? {
      name: `${formName} score`,
      description: `${formName} score`,
      type: 'metric-card',
      config: { title: `${formName} average score`, formId, field: score.id, aggregation: 'avg' },
    } : metric(`${formName} draft`, lifecycle ? [{ field: lifecycle.id, operator: 'equals', value: 'Draft' }] : []),
    metric(`${formName} overdue`, standing ? [{ field: standing.id, operator: 'equals', value: 'Overdue' }] : lifecycle ? [{ field: lifecycle.id, operator: 'equals', value: 'Under Review' }] : []),
    {
      name: `${formName} register`,
      description: `${formName} register`,
      type: 'table',
      config: {
        formId,
        title: `${formName} register`,
        columns: columns.map((fieldId) => ({ fieldId, label: fields.find((row) => row.id === fieldId)?.label || fieldId, visible: true, sortable: true, filterable: true })),
        selectedColumns: columns,
        showMetadata: true,
        tableTheme: 'striped',
        pagination: { enabled: true, pageSize: 25 },
        searchable: true,
        exportable: true,
      },
    },
  ];
}

async function seedStarterRecords(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  const groupForm = forms.get(ENTITY_GROUP_REFERENCE_ID);
  if (groupForm) await seedForm(client, input, groupForm.id, ENTITY_STARTER_GROUPS, 'group_owner');
  const assessmentForm = forms.get(RISK_ASSESSMENT_REFERENCE_ID);
  if (assessmentForm) await ensureStarterAssessments(client, input, assessmentForm.id);
  const questionForm = forms.get(RISK_ASSESSMENT_QUESTION_REFERENCE_ID);
  if (assessmentForm && questionForm) await ensureStarterQuestions(client, input, assessmentForm.id, questionForm.id);
  const answerForm = forms.get(QUESTIONNAIRE_ANSWER_REFERENCE_ID);
  if (assessmentForm && questionForm) await ensureLibraryQuestions(client, input, assessmentForm.id, questionForm.id);
  if (questionForm && answerForm) await ensureLibraryAnswers(client, input, questionForm.id, answerForm.id);
}

async function ensureStarterAssessments(client: DbClient, input: ProvisionEntityInput, formId: string) {
  const fields = await fieldsForForm(client, formId);
  const idByKey = new Map(fields.map((row) => [libraryKeyOf(row), row.id]));
  const codeField = idByKey.get('risk_assessment_id');
  if (!codeField) return;
  const existing = await submissionsFor(client, formId);
  const byCode = new Map(existing.map((row) => [String(parseSubmission(row.submission_data)[codeField] || ''), row]));
  const missing = ENTITY_STARTER_ASSESSMENTS.filter((row) => !byCode.has(row.risk_assessment_id));
  if (missing.length > 0) {
    const submissions = missing.map((row) => {
      const submission: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(row)) {
        const id = idByKey.get(key);
        if (id) submission[id] = value;
      }
      const lifecycle = idByKey.get('lifecycle_status');
      if (lifecycle) submission[lifecycle] = 'Active';
      const owner = idByKey.get('assessment_owner');
      if (owner) submission[owner] = input.createdBy;
      return { form_id: formId, submission_data: submission, submitted_by: input.createdBy };
    });
    const { error } = await client.from('form_submissions').insert(submissions);
    if (error) throw new Error(error.message || 'Failed to add starter risk assessments');
  }

  const methodologyKeys = ['description', 'methodology_standard', 'assessment_approach', 'scoring_method', 'likelihood_scale', 'impact_scale', 'rating_scale', 'methodology_notes'] as const;
  const refreshed = missing.length > 0 ? await submissionsFor(client, formId) : existing;
  for (const starter of ENTITY_STARTER_ASSESSMENTS) {
    const row = refreshed.find((item) => String(parseSubmission(item.submission_data)[codeField] || '') === starter.risk_assessment_id);
    if (!row) continue;
    const data = parseSubmission(row.submission_data);
    const patch: Record<string, unknown> = { ...data };
    let changed = false;
    for (const key of methodologyKeys) {
      const fieldId = idByKey.get(key);
      if (!fieldId) continue;
      const current = patch[fieldId];
      const previousDescription = key === 'description' ? PREVIOUS_ASSESSMENT_DESCRIPTIONS[starter.risk_assessment_id] : undefined;
      const stillPrevious = previousDescription !== undefined && current === previousDescription;
      if (!stillPrevious && current !== undefined && current !== null && String(current).trim() !== '') continue;
      patch[fieldId] = starter[key];
      changed = true;
    }
    if (!changed) continue;
    const { error } = await client.from('form_submissions').update({ submission_data: patch }).eq('id', row.id);
    if (error) throw new Error(error.message || 'Failed to fill risk assessment methodology');
  }
}

async function ensureStarterQuestions(
  client: DbClient,
  input: ProvisionEntityInput,
  assessmentFormId: string,
  questionFormId: string,
) {
  const assessmentFields = await fieldsForForm(client, assessmentFormId);
  const questionFields = await fieldsForForm(client, questionFormId);
  const assessmentCode = assessmentFields.find((row) => libraryKeyOf(row) === 'risk_assessment_id')?.id;
  const questionCode = questionFields.find((row) => libraryKeyOf(row) === 'question_id')?.id;
  const assessmentLink = questionFields.find((row) => libraryKeyOf(row) === 'risk_assessment')?.id;
  if (!assessmentCode || !questionCode || !assessmentLink) return;
  const assessments = await submissionsFor(client, assessmentFormId);
  const assessmentByCode = new Map(assessments.map((row) => [String(parseSubmission(row.submission_data)[assessmentCode] || ''), row]));
  const existing = await submissionsFor(client, questionFormId);
  const existingCodes = new Set(existing.map((row) => String(parseSubmission(row.submission_data)[questionCode] || '')));
  const idByKey = new Map(questionFields.map((row) => [libraryKeyOf(row), row.id]));
  const submissions = ENTITY_STARTER_QUESTIONS.flatMap((question) => {
    if (existingCodes.has(question.question_id)) return [];
    const assessment = assessmentByCode.get(question.assessmentId);
    if (!assessment) return [];
    const submission: Record<string, unknown> = {
      [assessmentLink]: crossRefValue([assessment], assessmentFormId),
    };
    for (const [key, value] of Object.entries(question)) {
      if (key === 'assessmentId') continue;
      const id = idByKey.get(key);
      if (!id) continue;
      submission[id] = key === 'question_order' ? Number(value) : key === 'custom_values' ? parseCustomValues(value) : key === 'rating_choices' ? parseCustomValues(value).join('\n') : value;
    }
    const lifecycle = idByKey.get('lifecycle_status');
    if (lifecycle) submission[lifecycle] = 'Active';
    const include = idByKey.get('include_in_assessment');
    if (include) submission[include] = 'Yes';
    return [{ form_id: questionFormId, submission_data: submission, submitted_by: input.createdBy }];
  });
  if (submissions.length > 0) {
    const { error } = await client.from('form_submissions').insert(submissions);
    if (error) throw new Error(error.message || 'Failed to add starter risk assessment questions');
  }
  await fillStarterCustomValues(client, existing, idByKey, questionCode);
}

async function fillStarterCustomValues(
  client: DbClient,
  questions: Array<{ id: string; submission_data?: unknown }>,
  idByKey: Map<string | undefined, string>,
  questionCode: string,
) {
  const starter = ENTITY_STARTER_QUESTIONS.find((question) => question.question_id === 'Q-IT-08');
  const customField = idByKey.get('custom_values');
  const typeField = idByKey.get('response_type');
  const textField = idByKey.get('question_text');
  if (!starter?.custom_values || !customField || !typeField || !textField) return;
  for (const row of questions) {
    const data = parseSubmission(row.submission_data);
    if (String(data[questionCode] || '') !== starter.question_id) continue;
    if (String(data[textField] || '') !== starter.question_text) continue;
    const currentType = String(data[typeField] || '');
    const currentValues = parseCustomValues(data[customField]);
    if (currentValues.length) continue;
    if (!['Text', 'Rating 1 to 5', 'Custom Values', ''].includes(currentType)) continue;
    const next = { ...data, [customField]: parseCustomValues(starter.custom_values), [typeField]: 'Custom Values' };
    const { error } = await client.from('form_submissions').update({ submission_data: next }).eq('id', row.id);
    if (error) throw new Error(error.message || 'Failed to set starter custom values');
    row.submission_data = next;
  }
}

function linkedIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === 'string' && item) return [item];
    if (item && typeof item === 'object' && 'id' in item && typeof (item as { id?: unknown }).id === 'string') {
      return [(item as { id: string }).id];
    }
    return [];
  });
}

/** Fills Risk Assessment from the earlier starter groups when the entity has not selected a methodology yet. */
async function fillEmptyRiskAssessments(
  client: DbClient,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  const entityForm = forms.get(ENTITY_REFERENCE_ID);
  const groupForm = forms.get(ENTITY_GROUP_REFERENCE_ID);
  const assessmentForm = forms.get(RISK_ASSESSMENT_REFERENCE_ID);
  if (!entityForm || !groupForm || !assessmentForm) return;

  const entityFields = await fieldsForForm(client, entityForm.id);
  const groupFieldId = entityFields.find((row) => libraryKeyOf(row) === 'entity_groups')?.id;
  const assessmentFieldId = entityFields.find((row) => libraryKeyOf(row) === 'risk_assessments')?.id;
  if (!groupFieldId || !assessmentFieldId) return;

  const groups = await submissionsFor(client, groupForm.id);
  const assessments = await submissionsFor(client, assessmentForm.id);
  const groupFields = await fieldsForForm(client, groupForm.id);
  const assessmentFields = await fieldsForForm(client, assessmentForm.id);
  const groupCodeField = groupFields.find((row) => libraryKeyOf(row) === 'entity_group_id')?.id;
  const assessmentCodeField = assessmentFields.find((row) => libraryKeyOf(row) === 'risk_assessment_id')?.id;
  if (!groupCodeField || !assessmentCodeField) return;

  const assessmentByCode = new Map(assessments.map((row) => [String(parseSubmission(row.submission_data)[assessmentCodeField] || ''), row]));
  const assessmentIdByGroupId = new Map<string, string>();
  for (const group of groups) {
    const code = String(parseSubmission(group.submission_data)[groupCodeField] || '');
    const mapped = ENTITY_GROUP_ASSESSMENTS.find((item) => item.groupId === code);
    const assessment = mapped ? assessmentByCode.get(mapped.assessmentId) : undefined;
    if (assessment) assessmentIdByGroupId.set(group.id, assessment.id);
  }

  const entities = await submissionsFor(client, entityForm.id);
  for (const entity of entities) {
    const data = parseSubmission(entity.submission_data);
    if (linkedIds(data[assessmentFieldId]).length > 0) continue;
    const selected = linkedIds(data[groupFieldId])
      .map((groupId) => assessments.find((row) => row.id === assessmentIdByGroupId.get(groupId)))
      .filter((row): row is { id: string; submission_ref_id?: string | null; submission_data?: unknown } => Boolean(row));
    const unique = [...new Map(selected.map((row) => [row.id, row])).values()];
    if (unique.length === 0) continue;
    const { error } = await client.from('form_submissions').update({
      submission_data: { ...data, [assessmentFieldId]: crossRefValue(unique, assessmentForm.id) },
    }).eq('id', entity.id);
    if (error) throw new Error(error.message || 'Failed to set Risk Assessment');
  }
}

function parseSubmission(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  return {};
}

function crossRefValue(rows: Array<{ id: string; submission_ref_id?: string | null }>, formId: string) {
  return rows.map((row) => ({ id: row.id, submission_ref_id: row.submission_ref_id || undefined, form_id: formId }));
}

async function submissionsFor(client: DbClient, formId: string) {
  const rows: Array<{ id: string; submission_ref_id?: string | null; submission_data?: unknown }> = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from('form_submissions')
      .select('id, submission_ref_id, submission_data')
      .eq('form_id', formId)
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message || 'Failed to load starter records');
    const page = (data || []) as Array<{ id: string; submission_ref_id?: string | null; submission_data?: unknown }>;
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

async function seedForm(
  client: DbClient,
  input: ProvisionEntityInput,
  formId: string,
  rows: ReadonlyArray<Record<string, string>>,
  ownerKey: string,
) {
  const { data, error } = await client.from('form_submissions').select('id').eq('form_id', formId).limit(1);
  if (error) throw new Error(error.message || 'Failed to check starter records');
  if (Array.isArray(data) && data.length > 0) return;
  const fields = await fieldsForForm(client, formId);
  const idByKey = new Map(fields.map((row) => [libraryKeyOf(row), row.id]));
  const submissions = rows.map((row) => {
    const submission: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      const id = idByKey.get(key);
      if (id) submission[id] = value;
    }
    const lifecycle = idByKey.get('lifecycle_status');
    if (lifecycle) submission[lifecycle] = 'Active';
    const owner = idByKey.get(ownerKey);
    if (owner) submission[owner] = input.createdBy;
    return {
      form_id: formId,
      submission_data: submission,
      submitted_by: input.createdBy,
    };
  });
  const { error: insertError } = await client.from('form_submissions').insert(submissions);
  if (insertError) throw new Error(insertError.message || 'Failed to add starter records');
}

function keyMap(fields: Array<Record<string, any>>) {
  return new Map(fields.map((row) => [libraryKeyOf(row), String(row.id)]));
}

function linkMatches(value: unknown, row: { id: string; submission_ref_id?: string | null }) {
  if (!Array.isArray(value)) return false;
  return value.some((item) => {
    if (typeof item === 'string') return item === row.id || item === row.submission_ref_id;
    if (!item || typeof item !== 'object') return false;
    const link = item as { id?: string; submission_ref_id?: string };
    return link.id === row.id || link.submission_ref_id === row.id || (row.submission_ref_id != null && link.submission_ref_id === row.submission_ref_id);
  });
}

async function ensureEntityQuestionnaires(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  const entityForm = forms.get(ENTITY_REFERENCE_ID);
  const assessmentForm = forms.get(RISK_ASSESSMENT_REFERENCE_ID);
  const questionForm = forms.get(RISK_ASSESSMENT_QUESTION_REFERENCE_ID);
  const questionnaireForm = forms.get(ENTITY_QUESTIONNAIRE_REFERENCE_ID);
  const answerForm = forms.get(QUESTIONNAIRE_ANSWER_REFERENCE_ID);
  if (!entityForm || !assessmentForm || !questionForm || !questionnaireForm || !answerForm) return;

  const entityKeys = keyMap(await fieldsForForm(client, entityForm.id));
  const assessmentKeys = keyMap(await fieldsForForm(client, assessmentForm.id));
  const questionFields = await fieldsForForm(client, questionForm.id);
  const questionKeys = keyMap(questionFields);
  const questionnaireKeys = keyMap(await fieldsForForm(client, questionnaireForm.id));
  const answerFields = await fieldsForForm(client, answerForm.id);
  const answerKeys = keyMap(answerFields);
  const choiceWeights = questionnaireChoiceWeights(answerFields, questionFields);
  const required = [
    entityKeys.get('entity_record'),
    entityKeys.get('risk_assessments'),
    entityKeys.get('entity_name'),
    assessmentKeys.get('risk_assessment_name'),
    questionKeys.get('risk_assessment'),
    questionnaireKeys.get('entity'),
    questionnaireKeys.get('risk_assessment'),
    questionnaireKeys.get('questions'),
    questionnaireKeys.get('questionnaire_record'),
    questionnaireKeys.get('questionnaire_name'),
    answerKeys.get('questionnaire'),
    answerKeys.get('source_question'),
    answerKeys.get('question_text'),
  ];
  if (required.some((id) => !id)) return;

  const entities = await submissionsFor(client, entityForm.id);
  for (const entity of entities) {
    const data = parseSubmission(entity.submission_data);
    const selfField = entityKeys.get('entity_record')!;
    if (linkMatches(data[selfField], entity)) continue;
    const next = { ...data, [selfField]: crossRefValue([entity], entityForm.id) };
    const { error } = await client.from('form_submissions').update({ submission_data: next }).eq('id', entity.id);
    if (error) throw new Error(error.message || 'Failed to set Entity Record');
    entity.submission_data = next;
  }

  const assessments = await submissionsFor(client, assessmentForm.id);
  const questions = await submissionsFor(client, questionForm.id);
  await fillQuestionScoring(client, questions, assessments, assessmentKeys, questionKeys, choiceWeights, questionFields, answerFields);
  const questionnaires = await submissionsFor(client, questionnaireForm.id);
  const answers = await submissionsFor(client, answerForm.id);

  for (const entity of entities) {
    const entityData = parseSubmission(entity.submission_data);
    const selected = assessments.filter((assessment) => linkMatches(entityData[entityKeys.get('risk_assessments')!], assessment));
    for (const assessment of selected) {
      const assessmentData = parseSubmission(assessment.submission_data);
      const assessmentQuestions = questions.filter((question) => {
        const data = parseSubmission(question.submission_data);
        if (!linkMatches(data[questionKeys.get('risk_assessment')!], assessment)) return false;
        const include = questionKeys.get('include_in_assessment');
        return !include || String(data[include] || 'Yes') !== 'No';
      });
      let questionnaire = questionnaires.find((row) => {
        const data = parseSubmission(row.submission_data);
        return linkMatches(data[questionnaireKeys.get('entity')!], entity) && linkMatches(data[questionnaireKeys.get('risk_assessment')!], assessment);
      });
      if (!questionnaire) {
        const assessmentName = String(assessmentData[assessmentKeys.get('risk_assessment_name')!] || 'Risk Assessment');
        const entityName = String(entityData[entityKeys.get('entity_name')!] || 'Entity');
        const submission: Record<string, unknown> = {
          [questionnaireKeys.get('questionnaire_name')!]: `${entityName} — ${assessmentName}`,
          [questionnaireKeys.get('entity')!]: crossRefValue([entity], entityForm.id),
          [questionnaireKeys.get('risk_assessment')!]: crossRefValue([assessment], assessmentForm.id),
          [questionnaireKeys.get('questions')!]: crossRefValue(assessmentQuestions, questionForm.id),
        };
        const ownerField = questionnaireKeys.get('questionnaire_owner');
        const entityOwner = entityKeys.get('entity_owner');
        if (ownerField && entityOwner && entityData[entityOwner]) submission[ownerField] = entityData[entityOwner];
        const lifecycle = questionnaireKeys.get('lifecycle_status');
        if (lifecycle) submission[lifecycle] = 'Assigned';
        const inserted = await client.from('form_submissions').insert({
          form_id: questionnaireForm.id,
          submission_data: submission,
          submitted_by: input.createdBy,
        }).select().single();
        if (inserted.error || !inserted.data) throw new Error(inserted.error?.message || 'Failed to create questionnaire');
        questionnaire = inserted.data;
        questionnaires.push(questionnaire);
      } else {
        const data = parseSubmission(questionnaire.submission_data);
        const currentQuestions = data[questionnaireKeys.get('questions')!];
        const missing = assessmentQuestions.filter((question) => !linkMatches(currentQuestions, question));
        if (missing.length > 0) {
          const linked = Array.isArray(currentQuestions) ? [...currentQuestions, ...crossRefValue(missing, questionForm.id)] : crossRefValue(assessmentQuestions, questionForm.id);
          const next = { ...data, [questionnaireKeys.get('questions')!]: linked };
          const { error } = await client.from('form_submissions').update({ submission_data: next }).eq('id', questionnaire.id);
          if (error) throw new Error(error.message || 'Failed to link questionnaire questions');
          questionnaire.submission_data = next;
        }
      }

      const questionnaireLifecycle = questionnaireKeys.get('lifecycle_status');
      if (questionnaireLifecycle) {
        const data = parseSubmission(questionnaire.submission_data);
        if (data[questionnaireLifecycle] === 'Draft') {
          const next = { ...data, [questionnaireLifecycle]: 'Assigned' };
          const { error } = await client.from('form_submissions').update({ submission_data: next }).eq('id', questionnaire.id);
          if (error) throw new Error(error.message || 'Failed to set questionnaire lifecycle');
          questionnaire.submission_data = next;
        }
      }

      const questionnaireData = parseSubmission(questionnaire.submission_data);
      if (!linkMatches(questionnaireData[questionnaireKeys.get('questionnaire_record')!], questionnaire)) {
        const next = { ...questionnaireData, [questionnaireKeys.get('questionnaire_record')!]: crossRefValue([questionnaire], questionnaireForm.id) };
        const { error } = await client.from('form_submissions').update({ submission_data: next }).eq('id', questionnaire.id);
        if (error) throw new Error(error.message || 'Failed to set Questionnaire Record');
        questionnaire.submission_data = next;
      }

      for (const question of assessmentQuestions) {
        const exists = answers.some((answer) => {
          const data = parseSubmission(answer.submission_data);
          return linkMatches(data[answerKeys.get('questionnaire')!], questionnaire!) && linkMatches(data[answerKeys.get('source_question')!], question);
        });
        if (exists) {
          const existingAnswer = answers.find((answer) => {
            const data = parseSubmission(answer.submission_data);
            return linkMatches(data[answerKeys.get('questionnaire')!], questionnaire!) && linkMatches(data[answerKeys.get('source_question')!], question);
          });
          if (existingAnswer) await copyQuestionChoicesOntoAnswer(client, existingAnswer, question, questionKeys, answerKeys, choiceWeights);
          continue;
        }
        const questionData = parseSubmission(question.submission_data);
        const submission: Record<string, unknown> = {
          [answerKeys.get('questionnaire')!]: crossRefValue([questionnaire], questionnaireForm.id),
          [answerKeys.get('source_question')!]: crossRefValue([question], questionForm.id),
        };
        for (const key of ['question_id', 'question_order', 'question_category', 'question_text', 'response_type', 'custom_values', 'value_weights', 'custom_selection', 'rating_choices', 'question_weight', 'guidance', 'required_question']) {
          const sourceId = questionKeys.get(key);
          const targetId = answerKeys.get(key);
          if (sourceId && targetId && questionData[sourceId] !== undefined) submission[targetId] = questionData[sourceId];
        }
        applyAnswerScore(submission, answerKeys, {}, choiceWeights);
        const lifecycle = answerKeys.get('lifecycle_status');
        if (lifecycle) submission[lifecycle] = 'Draft';
        const answerRole = answerKeys.get('answer_role');
        if (answerRole) submission[answerRole] = 'Assessment';
        const inserted = await client.from('form_submissions').insert({
          form_id: answerForm.id,
          submission_data: submission,
          submitted_by: input.createdBy,
        }).select().single();
        if (inserted.error || !inserted.data) throw new Error(inserted.error?.message || 'Failed to create questionnaire answer');
        answers.push(inserted.data);
      }
    }
  }

  const requiredId = answerKeys.get('required_question');
  const questionRequiredId = questionKeys.get('required_question');
  const sourceQuestionId = answerKeys.get('source_question');
  if (requiredId) {
    for (const answer of answers) {
      const data = parseSubmission(answer.submission_data);
      if (String(data[requiredId] ?? '').trim()) continue;
      const question = questions.find((row) => sourceQuestionId && linkMatches(data[sourceQuestionId], row));
      const questionRequired = question && questionRequiredId
        ? String(parseSubmission(question.submission_data)[questionRequiredId] ?? '').trim()
        : '';
      const next = { ...data, [requiredId]: questionRequired === 'No' ? 'No' : 'Yes' };
      const { error } = await client.from('form_submissions').update({ submission_data: next }).eq('id', answer.id);
      if (error) throw new Error(error.message || 'Failed to set Required on a questionnaire answer');
      answer.submission_data = next;
    }
  }
}

function questionnaireCategorySlug(category: string): string {
  const slug = category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return slug || 'uncategorized';
}

function questionnaireCategoryLibraryKey(category: string): string {
  return `answers_category:${questionnaireCategorySlug(category)}`;
}

function questionnaireCategoryPageName(category: string): string {
  return category.trim() || 'Questions';
}

function categoryText(value: unknown): string {
  if (value && typeof value === 'object' && 'value' in value) value = (value as { value: unknown }).value;
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function categoryFilter(category: string, categoryFieldId: string, libraryKey: string) {
  if (!category) {
    return [{ id: `filter-${libraryKey}`, field: categoryFieldId, operator: 'is_empty', fieldType: 'text', typed: true }];
  }
  return [{ id: `filter-${libraryKey}`, field: categoryFieldId, operator: 'equals', value: category, fieldType: 'text', typed: true }];
}

/**
 * Each question category gets its own questionnaire page and cross-reference grid.
 * The shared answers field stays hidden so questionnaire counts can still use it.
 * An administrator can rename a category page, change its filter, or add a field later.
 */
async function ensureQuestionnaireCategoryPages(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  const questionnaireForm = forms.get(ENTITY_QUESTIONNAIRE_REFERENCE_ID);
  const questionForm = forms.get(RISK_ASSESSMENT_QUESTION_REFERENCE_ID);
  const answerForm = forms.get(QUESTIONNAIRE_ANSWER_REFERENCE_ID);
  if (!questionnaireForm || !questionForm || !answerForm) return;

  const questionFields = await fieldsForForm(client, questionForm.id);
  const answerFields = await fieldsForForm(client, answerForm.id);
  let questionnaireFields = await fieldsForForm(client, questionnaireForm.id);
  const answersGrid = questionnaireFields.find((row) => libraryKeyOf(row) === 'answers');
  const answerCategory = answerFields.find((row) => libraryKeyOf(row) === 'question_category');
  const questionCategory = questionFields.find((row) => libraryKeyOf(row) === 'question_category');
  if (!answersGrid || !answerCategory) return;

  const found = new Set<string>();
  const includeField = questionFields.find((row) => libraryKeyOf(row) === 'include_in_assessment');
  const answerRole = answerFields.find((row) => libraryKeyOf(row) === 'answer_role');
  const answerAssessment = answerFields.find((row) => libraryKeyOf(row) === 'questionnaire');
  if (questionCategory) {
    for (const row of await submissionsFor(client, questionForm.id)) {
      const data = parseSubmission(row.submission_data);
      if (includeField && String(data[includeField.id] || 'Yes') === 'No') continue;
      found.add(categoryText(data[questionCategory.id]));
    }
  }
  for (const row of await submissionsFor(client, answerForm.id)) {
    const data = parseSubmission(row.submission_data);
    if (answerRole && String(data[answerRole.id] || '') === 'Template') continue;
    if (answerAssessment && !firstReference(data[answerAssessment.id])) continue;
    found.add(categoryText(data[answerCategory.id]));
  }

  const ordered: string[] = [];
  const remember = (category: string) => {
    if (!found.has(category) || ordered.includes(category)) return;
    ordered.push(category);
  };
  for (const question of ENTITY_STARTER_QUESTIONS) remember(categoryText(question.question_category));
  for (const category of [...found].filter(Boolean).sort((left, right) => left.localeCompare(right))) remember(category);
  if (found.has('')) remember('');
  if (ordered.length === 0) return;

  const currentForm = await findForm(client, input.projectId, ENTITY_QUESTIONNAIRE_REFERENCE_ID);
  if (!currentForm) return;
  const pages = parsePages(currentForm.pages);
  let pagesChanged = false;
  let nextOrder = questionnaireFields.reduce((max, row) => Math.max(max, Number(row.field_order) || 0), 0);
  const answersConfig = parseConfig(answersGrid.custom_config);
  const usedKeys = new Set<string>();

  for (const category of ordered) {
    let libraryKey = questionnaireCategoryLibraryKey(category);
    if (usedKeys.has(libraryKey)) libraryKey = `${libraryKey}-${ordered.indexOf(category)}`;
    usedKeys.add(libraryKey);
    const pageName = questionnaireCategoryPageName(category);
    let field = questionnaireFields.find((row) => {
      const config = parseConfig(row.custom_config);
      return config.questionCategory === category || libraryKeyOf(row) === libraryKey;
    });

    if (!field) {
      nextOrder += 1;
      const id = newRegulatoryId();
      const inserted = {
        id,
        form_id: questionnaireForm.id,
        field_type: 'child-cross-reference',
        label: pageName,
        placeholder: '',
        required: false,
        default_value: null,
        options: null,
        validation: null,
        permissions: JSON.stringify({ read: ['*'], write: ['*'] }),
        triggers: JSON.stringify([]),
        is_visible: true,
        is_enabled: true,
        current_value: '',
        tooltip: 'Questions in this category. Edit the answer, notes, and evidence beside each question.',
        error_message: '',
        field_order: nextOrder,
        custom_config: JSON.stringify({
          ...answersConfig,
          libraryKey,
          questionCategory: category,
          filters: categoryFilter(category, answerCategory.id, libraryKey),
          readOnly: true,
        }),
      };
      const { error } = await client.from('form_fields').insert(inserted);
      if (error) throw new Error(error.message || `Failed to add the ${pageName} questions`);
      field = inserted;
      questionnaireFields = [...questionnaireFields, inserted];
    } else {
      const config = parseConfig(field.custom_config);
      const nextConfig = { ...config };
      let configChanged = false;
      if (nextConfig.questionCategory !== category) {
        nextConfig.questionCategory = category;
        configChanged = true;
      }
      if (nextConfig.libraryKey !== libraryKey && !questionnaireFields.some((row) => row.id !== field!.id && libraryKeyOf(row) === libraryKey)) {
        nextConfig.libraryKey = libraryKey;
        configChanged = true;
      }
      if (!nextConfig.parentFormId && answersConfig.parentFormId) {
        nextConfig.parentFormId = answersConfig.parentFormId;
        nextConfig.parentFieldId = answersConfig.parentFieldId;
        nextConfig.targetFormId = answersConfig.targetFormId || answersConfig.parentFormId;
        configChanged = true;
      }
      const previousStarterSets = [
        ['question_id', 'question_text'],
        ['question_id', 'question_text', 'required_question'],
      ].map((keys) => keys
        .map((key) => answerFields.find((row) => libraryKeyOf(row) === key)?.id)
        .filter((id): id is string => Boolean(id)));
      const currentCategoryColumns = Array.isArray(nextConfig.displayColumns) ? nextConfig.displayColumns.map(String) : [];
      const usingPreviousStarter = previousStarterSets.some((previousStarterColumns) => currentCategoryColumns.length === previousStarterColumns.length
        && previousStarterColumns.every((id, index) => currentCategoryColumns[index] === id));
      if ((!Array.isArray(nextConfig.displayColumns) || nextConfig.displayColumns.length === 0 || usingPreviousStarter) && Array.isArray(answersConfig.displayColumns)) {
        if (JSON.stringify(nextConfig.displayColumns || []) !== JSON.stringify(answersConfig.displayColumns)) {
          nextConfig.displayColumns = answersConfig.displayColumns;
          nextConfig.tableDisplayFields = answersConfig.tableDisplayFields || answersConfig.displayColumns;
          configChanged = true;
        }
      }
      if (!nextConfig.responseEditor && answersConfig.responseEditor) {
        nextConfig.responseEditor = answersConfig.responseEditor;
        configChanged = true;
      } else if (nextConfig.responseEditor && answersConfig.responseEditor && typeof nextConfig.responseEditor === 'object' && typeof answersConfig.responseEditor === 'object') {
        const merged = { ...answersConfig.responseEditor, ...nextConfig.responseEditor };
        if (JSON.stringify(merged) !== JSON.stringify(nextConfig.responseEditor)) {
          nextConfig.responseEditor = merged;
          configChanged = true;
        }
      }
      if (!Array.isArray(nextConfig.filters) || nextConfig.filters.length === 0) {
        nextConfig.filters = categoryFilter(category, answerCategory.id, String(nextConfig.libraryKey || libraryKey));
        configChanged = true;
      }
      if (nextConfig.aiSummary === undefined && answersConfig.aiSummary !== undefined) {
        nextConfig.aiSummary = answersConfig.aiSummary;
        configChanged = true;
      }
      if (nextConfig.aiAutofill === undefined && answersConfig.aiAutofill !== undefined) {
        nextConfig.aiAutofill = answersConfig.aiAutofill;
        configChanged = true;
      }
      if (nextConfig.showSelectRecords === undefined && answersConfig.showSelectRecords !== undefined) {
        nextConfig.showSelectRecords = answersConfig.showSelectRecords;
        nextConfig.showCreateAndLink = answersConfig.showCreateAndLink;
        configChanged = true;
      }
      for (const key of ['showAnswer', 'showGuidance', 'showNotes', 'showEvidence'] as const) {
        if (nextConfig[key] === undefined) {
          nextConfig[key] = answersConfig[key] !== false;
          configChanged = true;
        }
      }
      if (configChanged) {
        const { error } = await client.from('form_fields').update({ custom_config: JSON.stringify(nextConfig) }).eq('id', field.id);
        if (error) throw new Error(error.message || `Failed to update the ${pageName} questions`);
        field.custom_config = JSON.stringify(nextConfig);
      }
    }

    const placed = pages.some((page) => (page.fields || []).includes(field!.id));
    if (!placed) {
      let page = pages.find((entry) => entry.name === pageName);
      if (!page) {
        page = { id: pageIdForName(pageName), name: pageName, order: pages.length, fields: [] };
        const lifecycleIndex = pages.findIndex((entry) => entry.name === 'Lifecycle');
        if (lifecycleIndex >= 0) pages.splice(lifecycleIndex, 0, page);
        else pages.push(page);
      }
      if (!page.fields.includes(field.id)) page.fields.push(field.id);
      pagesChanged = true;
    }
  }

  if (answersGrid.is_visible !== false) {
    const { error } = await client.from('form_fields').update({ is_visible: false }).eq('id', answersGrid.id);
    if (error) throw new Error(error.message || 'Failed to hide the questionnaire answers link');
    answersGrid.is_visible = false;
  }
  const homePage = pages.find((page) => page.name === 'Assessment' || page.name === 'Questionnaire') || pages[0];
  for (const page of pages) {
    if (page !== homePage && (page.fields || []).includes(answersGrid.id)) {
      page.fields = page.fields.filter((fieldId) => fieldId !== answersGrid.id);
      pagesChanged = true;
    }
  }
  if (homePage && !homePage.fields.includes(answersGrid.id)) {
    homePage.fields.push(answersGrid.id);
    pagesChanged = true;
  }

  const keptPages = pages.filter((page) => (page.fields || []).length > 0 || page.name === 'Assessment' || page.name === 'Questionnaire' || page.name === 'Lifecycle');
  if (keptPages.length !== pages.length) {
    pagesChanged = true;
  }
  const orderedPages = keptPages.map((page, order) => ({ ...page, order }));
  if (orderedPages.some((page, index) => page.order !== pages[index]?.order || page.id !== pages[index]?.id)) pagesChanged = true;
  if (!pagesChanged) return;
  const { error } = await client.from('forms').update({ pages: JSON.stringify(orderedPages) }).eq('id', questionnaireForm.id);
  if (error) throw new Error(error.message || 'Failed to save questionnaire category pages');
  questionnaireForm.pages = JSON.stringify(orderedPages);
}

function answerHasResponse(data: Record<string, unknown>, answerKeys: Map<string | undefined, string>): boolean {
  for (const key of ['answer_yes_no', 'answer_rating', 'answer_text', 'answer_custom', 'answer_notes']) {
    const fieldId = answerKeys.get(key);
    if (fieldId && String(data[fieldId] || '').trim() && String(data[fieldId]).trim() !== '-') return true;
  }
  const evidenceId = answerKeys.get('answer_evidence');
  return Boolean(evidenceId && Array.isArray(data[evidenceId]) && (data[evidenceId] as unknown[]).length > 0);
}

async function copyQuestionChoicesOntoAnswer(
  client: DbClient,
  answer: { id: string; submission_data?: unknown },
  question: { submission_data?: unknown },
  questionKeys: Map<string | undefined, string>,
  answerKeys: Map<string | undefined, string>,
  choiceWeights: Record<string, number>,
) {
  const questionData = parseSubmission(question.submission_data);
  const data = parseSubmission(answer.submission_data);
  const next = { ...data };
  let changed = false;
  for (const key of ['custom_values', 'value_weights', 'custom_selection', 'guidance', 'rating_choices', 'question_weight']) {
    const sourceId = questionKeys.get(key);
    const targetId = answerKeys.get(key);
    const refreshCopy = key === 'value_weights' || key === 'custom_selection' || key === 'guidance' || key === 'rating_choices' || key === 'question_weight';
    if (sourceId && targetId && questionData[sourceId] !== undefined && questionData[sourceId] !== '' && (refreshCopy ? String(data[targetId] ?? '') !== String(questionData[sourceId]) : !String(data[targetId] ?? '').trim())) {
      next[targetId] = questionData[sourceId];
      changed = true;
    }
  }
  if (applyAnswerScore(next, answerKeys, data, choiceWeights)) changed = true;
  const sourceType = questionKeys.get('response_type');
  const targetType = answerKeys.get('response_type');
  if (sourceType && targetType && questionData[sourceType] && data[targetType] !== questionData[sourceType] && !answerHasResponse(data, answerKeys)) {
    next[targetType] = questionData[sourceType];
    changed = true;
  }
  if (!changed) return;
  const { error } = await client.from('form_submissions').update({ submission_data: next }).eq('id', answer.id);
  if (error) throw new Error(error.message || 'Failed to copy question choices onto the answer');
  answer.submission_data = next;
}

async function ensureQuestionnaireWorkflows(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  const entity = forms.get(ENTITY_REFERENCE_ID);
  const assessment = forms.get(RISK_ASSESSMENT_REFERENCE_ID);
  const question = forms.get(RISK_ASSESSMENT_QUESTION_REFERENCE_ID);
  const questionnaire = forms.get(ENTITY_QUESTIONNAIRE_REFERENCE_ID);
  const answer = forms.get(QUESTIONNAIRE_ANSWER_REFERENCE_ID);
  if (!entity || !assessment || !question || !questionnaire || !answer) return;

  const entityKeys = keyMap(await fieldsForForm(client, entity.id));
  const assessmentKeys = keyMap(await fieldsForForm(client, assessment.id));
  const questionKeys = keyMap(await fieldsForForm(client, question.id));
  const questionnaireKeys = keyMap(await fieldsForForm(client, questionnaire.id));
  const answerKeys = keyMap(await fieldsForForm(client, answer.id));

  const questionnaireAction = {
    actionType: 'create_combination_records',
    combinationMode: 'dual',
    sourceCrossRefFieldId: entityKeys.get('risk_assessments'),
    sourceLinkedFormId: assessment.id,
    sourceLinkedFormName: 'Risk Assessment',
    secondSourceCrossRefFieldId: entityKeys.get('entity_record'),
    secondSourceLinkedFormId: entity.id,
    secondSourceLinkedFormName: 'Entity',
    targetFormId: questionnaire.id,
    targetFormName: 'Assessment',
    preventDuplicates: true,
    targetLinkFields: [
      { targetFieldId: questionnaireKeys.get('risk_assessment'), targetFieldName: 'Risk Assessment', linkTo: 'first_source', linkedFormId: assessment.id, linkedFormName: 'Risk Assessment' },
      { targetFieldId: questionnaireKeys.get('entity'), targetFieldName: 'Entity', linkTo: 'second_source', linkedFormId: entity.id, linkedFormName: 'Entity' },
    ],
    fieldMappings: [
      { sourceFieldId: entityKeys.get('entity_owner'), targetFieldId: questionnaireKeys.get('questionnaire_owner') },
    ],
    linkedFormFieldMappings: [
      { sourceFieldId: assessmentKeys.get('risk_assessment_name'), targetFieldId: questionnaireKeys.get('questionnaire_name') },
    ],
  };

  const linkQuestionsAction = {
    actionType: 'link_existing_record',
    crossReferenceFieldId: questionnaireKeys.get('questions'),
    targetFormId: question.id,
    targetFormName: 'Question Library',
    linkRecordFilter: {
      conditions: [
        {
          field: questionKeys.get('risk_assessment'),
          operator: 'equals',
          valueType: 'parent',
          parentField: questionnaireKeys.get('risk_assessment'),
          fieldType: 'cross-reference',
          value: '',
        },
        ...(questionKeys.get('include_in_assessment') ? [{
          field: questionKeys.get('include_in_assessment'),
          operator: 'not_equals',
          value: 'No',
          fieldType: 'select',
        }] : []),
      ],
      logic: questionKeys.get('include_in_assessment') ? '1 AND 2' : '',
    },
  };

  const answerAction = {
    actionType: 'create_combination_records',
    combinationMode: 'dual',
    sourceCrossRefFieldId: questionnaireKeys.get('questions'),
    sourceLinkedFormId: question.id,
    sourceLinkedFormName: 'Question Library',
    secondSourceCrossRefFieldId: questionnaireKeys.get('questionnaire_record'),
    secondSourceLinkedFormId: questionnaire.id,
    secondSourceLinkedFormName: 'Assessment',
    targetFormId: answer.id,
    targetFormName: 'Answer Library',
    preventDuplicates: true,
    targetLinkFields: [
      { targetFieldId: answerKeys.get('source_question'), targetFieldName: 'Question Library', linkTo: 'first_source', linkedFormId: question.id, linkedFormName: 'Question Library' },
      { targetFieldId: answerKeys.get('questionnaire'), targetFieldName: 'Assessment', linkTo: 'second_source', linkedFormId: questionnaire.id, linkedFormName: 'Assessment' },
    ],
    linkedFormFieldMappings: [
      { sourceFieldId: questionKeys.get('question_id'), targetFieldId: answerKeys.get('question_id') },
      { sourceFieldId: questionKeys.get('question_order'), targetFieldId: answerKeys.get('question_order') },
      { sourceFieldId: questionKeys.get('question_category'), targetFieldId: answerKeys.get('question_category') },
      { sourceFieldId: questionKeys.get('question_text'), targetFieldId: answerKeys.get('question_text') },
      { sourceFieldId: questionKeys.get('response_type'), targetFieldId: answerKeys.get('response_type') },
      { sourceFieldId: questionKeys.get('custom_values'), targetFieldId: answerKeys.get('custom_values') },
      { sourceFieldId: questionKeys.get('value_weights'), targetFieldId: answerKeys.get('value_weights') },
      { sourceFieldId: questionKeys.get('custom_selection'), targetFieldId: answerKeys.get('custom_selection') },
      { sourceFieldId: questionKeys.get('rating_choices'), targetFieldId: answerKeys.get('rating_choices') },
      { sourceFieldId: questionKeys.get('question_weight'), targetFieldId: answerKeys.get('question_weight') },
      { sourceFieldId: questionKeys.get('guidance'), targetFieldId: answerKeys.get('guidance') },
      { sourceFieldId: questionKeys.get('required_question'), targetFieldId: answerKeys.get('required_question') },
    ],
  };

  if (!questionnaireAction.sourceCrossRefFieldId || !questionnaireAction.secondSourceCrossRefFieldId || !answerAction.sourceCrossRefFieldId) return;
  pendingAssessmentActions = { questionnaireAction, linkQuestionsAction, answerAction };
  return;

  await ensureActionWorkflow(client, input, {
    referenceId: 'grc.entity.agent.questionnaire-submit',
    name: 'Entity questionnaire agent',
    description: 'When an entity is submitted, creates one questionnaire for each selected Risk Assessment. Duplicate questionnaires for the same entity and assessment are skipped. An administrator can change the mappings later.',
    formId: entity.id,
    formName: 'Entity',
    trigger: 'submit',
    action: questionnaireAction,
    actionLabel: 'Create questionnaires',
  });
  await ensureActionWorkflow(client, input, {
    referenceId: 'grc.entity.agent.questionnaire-daily',
    name: 'Entity questionnaire schedule',
    description: 'Each day, creates a missing questionnaire for each Risk Assessment selected on an entity.',
    formId: entity.id,
    formName: 'Entity',
    trigger: 'schedule',
    scheduleFilterField: entityKeys.get('risk_assessments'),
    scheduleFilterType: 'cross-reference',
    action: questionnaireAction,
    actionLabel: 'Create questionnaires',
  });
  await ensureActionWorkflow(client, input, {
    referenceId: 'grc.entity.agent.questionnaire-questions',
    name: 'Questionnaire question agent',
    description: 'When a questionnaire is submitted, links the questions that belong to its Risk Assessment.',
    formId: questionnaire.id,
    formName: 'Entity Questionnaire',
    trigger: 'submit',
    action: linkQuestionsAction,
    actionLabel: 'Link assessment questions',
  });
  await ensureActionWorkflow(client, input, {
    referenceId: 'grc.entity.agent.questionnaire-questions-daily',
    name: 'Questionnaire question schedule',
    description: 'Each day, links Risk Assessment questions onto questionnaires that do not yet list them.',
    formId: questionnaire.id,
    formName: 'Entity Questionnaire',
    trigger: 'schedule',
    action: linkQuestionsAction,
    actionLabel: 'Link assessment questions',
  });
  await ensureActionWorkflow(client, input, {
    referenceId: 'grc.entity.agent.questionnaire-answers-daily',
    name: 'Questionnaire answer schedule',
    description: 'Each day, creates one answer for each linked question that does not already have an answer. The owner then fills Answer, Notes, and Evidence.',
    formId: questionnaire.id,
    formName: 'Entity Questionnaire',
    trigger: 'schedule',
    scheduleFilterField: questionnaireKeys.get('questions'),
    scheduleFilterType: 'cross-reference',
    action: answerAction,
    actionLabel: 'Create answers',
  });
  await addMissingAnswerMapping(client, input.projectId, questionKeys.get('custom_values'), answerKeys.get('custom_values'));
  await addMissingAnswerMapping(client, input.projectId, questionKeys.get('value_weights'), answerKeys.get('value_weights'));
  await addMissingAnswerMapping(client, input.projectId, questionKeys.get('custom_selection'), answerKeys.get('custom_selection'));
  await addMissingAnswerMapping(client, input.projectId, questionKeys.get('rating_choices'), answerKeys.get('rating_choices'));
  await addMissingAnswerMapping(client, input.projectId, questionKeys.get('question_weight'), answerKeys.get('question_weight'));
  await removeStaleAnswerMappings(client, input.projectId, answerKeys);
  await ensureQuestionnaireLifecycleWorkflows(client, input, questionnaire, answer, questionnaireKeys, answerKeys);
}

function parseScaleChoices(scale: unknown): string[] {
  const text = typeof scale === 'string' ? scale : '';
  const choices: string[] = [];
  const pattern = /(?:^|[,;])\s*(\d+)\s+([A-Za-z][^,;.]*)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const label = match[2].trim();
    if (label) choices.push(`${match[1]} ${label}`);
  }
  return choices;
}

function scaleKind(category: unknown, question: unknown): 'likelihood' | 'impact' | null {
  const text = `${category || ''} ${question || ''}`.toLowerCase();
  if (text.includes('likelihood')) return 'likelihood';
  if (text.includes('impact')) return 'impact';
  return null;
}

function questionnaireChoiceWeights(
  fields: Array<{ options?: unknown; custom_config?: unknown }>,
  preferredFields: Array<{ options?: unknown; custom_config?: unknown }> = [],
): Record<string, number> {
  const weights: Record<string, number> = {};
  const apply = (source: Array<{ options?: unknown; custom_config?: unknown }>) => {
    const keyed = source.map((field) => {
      const config = typeof field.custom_config === 'string'
        ? (() => { try { return JSON.parse(field.custom_config); } catch { return null; } })()
        : field.custom_config;
      return { options: field.options, libraryKey: config && typeof config === 'object' ? String((config as { libraryKey?: string }).libraryKey || '') : '' };
    });
    for (const key of ['answer_custom', 'custom_values', 'answer_rating', 'answer_yes_no']) {
      for (const field of keyed.filter((item) => item.libraryKey === key)) {
        const parsed = typeof field.options === 'string' ? (() => { try { return JSON.parse(field.options); } catch { return []; } })() : field.options;
        if (!Array.isArray(parsed)) continue;
        for (const option of parsed) {
          const label = typeof option === 'string' ? option : String(option?.label || option?.value || '');
          const value = typeof option === 'string' ? option : String(option?.value || option?.label || '');
          if (!/^-?\d+(\.\d+)?$/.test(value)) continue;
          if (label) weights[label] = Number(value);
          weights[value] = Number(value);
        }
      }
    }
  };
  apply(fields);
  apply(preferredFields);
  return weights;
}

function questionnaireQuestionWeight(
  fields: Array<{ custom_config?: unknown }>,
  preferredFields: Array<{ custom_config?: unknown }>,
  responseType: string,
): number {
  const keys = responseType === 'Custom Values' ? ['custom_values']
    : responseType === 'Rating 1 to 5' ? ['rating_choices', 'answer_rating']
      : responseType === 'Yes or No' ? ['answer_yes_no']
        : responseType === 'Text' ? ['answer_text']
          : [];
  const configOf = (item: { custom_config?: unknown }) => {
    const config = typeof item.custom_config === 'string'
      ? (() => { try { return JSON.parse(item.custom_config); } catch { return null; } })()
      : item.custom_config;
    return config && typeof config === 'object' ? config as { libraryKey?: string; weightage?: unknown } : {};
  };
  for (const key of keys) {
    for (const source of [preferredFields, fields]) {
      const field = source.find((item) => configOf(item).libraryKey === key);
      if (!field) continue;
      const raw = Number(configOf(field).weightage ?? 1);
      return Number.isFinite(raw) && raw > 0 ? raw : 1;
    }
  }
  return 1;
}

function scoreScalar(value: unknown): string {
  if (value && typeof value === 'object' && 'value' in value) value = (value as { value: unknown }).value;
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function scoreAnswer(row: Record<string, unknown>, fields: {
  responseType?: string;
  yesNo?: string;
  rating?: string;
  text?: string;
  custom?: string;
  questionWeight?: string;
  choiceWeights?: Record<string, number>;
}) {
  const type = fields.responseType ? scoreScalar(row[fields.responseType]) : '';
  const field = type === 'Yes or No' ? fields.yesNo
    : type === 'Rating 1 to 5' ? fields.rating
      : type === 'Custom Values' ? fields.custom
        : fields.text;
  const answer = field ? scoreScalar(row[field]) : '';
  if (!answer || answer === '-') return { complete: false, score: null as number | null, weighted: null as number | null };
  const weights = fields.choiceWeights || {};
  const selected = type === 'Custom Values' ? answer.split('\n').map((item) => item.trim()).filter(Boolean) : [answer];
  const parts = selected.map((choice) => {
    if (Object.prototype.hasOwnProperty.call(weights, choice) && Number.isFinite(Number(weights[choice]))) return Number(weights[choice]);
    const leading = choice.match(/^\d+/)?.[0];
    if (leading && Object.prototype.hasOwnProperty.call(weights, leading) && Number.isFinite(Number(weights[leading]))) return Number(weights[leading]);
    if (leading) return Number(leading);
    if (type === 'Yes or No' && choice === 'Yes') return 1;
    if (type === 'Yes or No' && choice === 'No') return 0;
    return null;
  });
  const valueWeight = parts.some((part) => part == null || !Number.isFinite(part))
    ? null
    : parts.reduce((sum, part) => sum + (part || 0), 0);
  const questionWeightRaw = fields.questionWeight ? Number(scoreScalar(row[fields.questionWeight]) || '1') : 1;
  const questionWeight = Number.isFinite(questionWeightRaw) && questionWeightRaw > 0 ? questionWeightRaw : 1;
  if (valueWeight == null || !Number.isFinite(valueWeight)) return { complete: true, score: null, weighted: null };
  return { complete: true, score: valueWeight, weighted: questionWeight * valueWeight };
}

function parseCustomValues(value: unknown): string[] {
  if (Array.isArray(value)) return [...new Set(value.flatMap((item) => parseCustomValues(item)))];
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  if (!text || text === '-') return [];
  return [...new Set(text.split(/[\n,]/).map((item) => item.trim()).filter(Boolean))];
}

/** Custom Values stays a dropdown list. Rating Choices is shown as read-only text. */
async function storeCustomValuesAsChoices(
  client: DbClient,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  for (const referenceId of [RISK_ASSESSMENT_QUESTION_REFERENCE_ID, QUESTIONNAIRE_ANSWER_REFERENCE_ID]) {
    const form = forms.get(referenceId);
    if (!form) continue;
    const fields = await fieldsForForm(client, form.id);
    const customFields = fields.filter((row) => libraryKeyOf(row) === 'custom_values');
    const ratingFields = fields.filter((row) => libraryKeyOf(row) === 'rating_choices');
    if (customFields.length === 0 && ratingFields.length === 0) continue;
    const rows = await submissionsFor(client, form.id);
    for (const row of rows) {
      const data = parseSubmission(row.submission_data);
      const next = { ...data };
      let changed = false;
      for (const choiceField of customFields) {
        const raw = data[choiceField.id];
        if (Array.isArray(raw) || typeof raw !== 'string' || !raw.trim()) continue;
        const choices = parseCustomValues(raw);
        if (choices.length === 0) continue;
        next[choiceField.id] = choices;
        changed = true;
      }
      for (const ratingField of ratingFields) {
        const raw = data[ratingField.id];
        if (!Array.isArray(raw)) continue;
        const choices = parseCustomValues(raw);
        if (choices.length === 0) continue;
        next[ratingField.id] = choices.join('\n');
        changed = true;
      }
      if (!changed) continue;
      const { error } = await client.from('form_submissions').update({ submission_data: next }).eq('id', row.id);
      if (error) throw new Error(error.message || 'Failed to store questionnaire choices');
      row.submission_data = next;
    }
  }
}

function applyAnswerScore(
  target: Record<string, unknown>,
  answerKeys: Map<string | undefined, string>,
  previous: Record<string, unknown> = {},
  choiceWeights: Record<string, number> = {},
): boolean {
  const id = (key: string) => answerKeys.get(key);
  const scored = scoreAnswer(target, {
    responseType: id('response_type'),
    yesNo: id('answer_yes_no'),
    rating: id('answer_rating'),
    text: id('answer_text'),
    custom: id('answer_custom'),
    questionWeight: id('question_weight'),
    choiceWeights,
  });
  let changed = false;
  const scoreId = id('answer_score');
  const weightedId = id('weighted_score');
  const score = scored.score == null ? '' : scored.score;
  const weighted = scored.weighted == null ? '' : scored.weighted;
  if (scoreId && String(previous[scoreId] ?? '') !== String(score)) {
    target[scoreId] = score;
    changed = true;
  }
  if (weightedId && String(previous[weightedId] ?? '') !== String(weighted)) {
    target[weightedId] = weighted;
    changed = true;
  }
  return changed;
}

async function fillQuestionScoring(
  client: DbClient,
  questions: Array<{ id: string; submission_data?: unknown }>,
  assessments: Array<{ id: string; submission_ref_id?: string | null; submission_data?: unknown }>,
  assessmentKeys: Map<string | undefined, string>,
  questionKeys: Map<string | undefined, string>,
  choiceWeights: Record<string, number>,
  questionFields: Array<{ options?: unknown; custom_config?: unknown }>,
  answerFields: Array<{ options?: unknown; custom_config?: unknown }>,
) {
  const weightId = questionKeys.get('question_weight');
  const ratingId = questionKeys.get('rating_choices');
  const typeId = questionKeys.get('response_type');
  const customId = questionKeys.get('custom_values');
  const valueWeightsId = questionKeys.get('value_weights');
  const selectionId = questionKeys.get('custom_selection');
  const categoryId = questionKeys.get('question_category');
  const textId = questionKeys.get('question_text');
  const linkId = questionKeys.get('risk_assessment');
  if (!weightId || !typeId) return;
  for (const question of questions) {
    const data = parseSubmission(question.submission_data);
    const next = { ...data };
    let changed = false;
    const assessment = assessments.find((row) => linkMatches(data[linkId!], row));
    const assessmentData = assessment ? parseSubmission(assessment.submission_data) : {};
    const responseType = String(data[typeId] ?? '').trim();
    const kind = scaleKind(categoryId ? data[categoryId] : '', textId ? data[textId] : '');
    const scale = kind === 'likelihood' ? assessmentData[assessmentKeys.get('likelihood_scale') || '']
      : kind === 'impact' ? assessmentData[assessmentKeys.get('impact_scale') || '']
        : responseType === 'Rating 1 to 5' ? assessmentData[assessmentKeys.get('rating_scale') || '']
          : '';
    const choices = parseScaleChoices(scale);
    const previousChoices = ratingId ? parseCustomValues(data[ratingId]).join('\n') : '';
    const choicesChanged = Boolean(ratingId && choices.length && (previousChoices !== choices.join('\n') || Array.isArray(data[ratingId])));
    if (choicesChanged && ratingId) {
      next[ratingId] = choices.join('\n');
      changed = true;
    }
    const fieldWeight = questionnaireQuestionWeight(answerFields, questionFields, responseType);
    if (String(data[weightId] ?? '') !== String(fieldWeight)) {
      next[weightId] = fieldWeight;
      changed = true;
    }
    if (selectionId && !String(data[selectionId] ?? '').trim()) {
      next[selectionId] = 'One choice';
      changed = true;
    }
    if (valueWeightsId) {
      const selected = customId ? parseCustomValues(next[customId]) : [];
      const ratingChoices = ratingId ? parseCustomValues(next[ratingId]) : [];
      const customField = questionFields.find((field) => {
        const config = typeof field.custom_config === 'string' ? (() => { try { return JSON.parse(field.custom_config); } catch { return null; } })() : field.custom_config;
        return config && typeof config === 'object' && (config as { libraryKey?: string }).libraryKey === 'custom_values';
      });
      const customOptions = (() => {
        const parsed = typeof customField?.options === 'string' ? (() => { try { return JSON.parse(customField.options); } catch { return []; } })() : customField?.options;
        if (!Array.isArray(parsed)) return [] as string[];
        return parsed.map((option) => (typeof option === 'string' ? option : String(option?.label || option?.value || ''))).filter(Boolean);
      })();
      const showcaseChoices = responseType === 'Rating 1 to 5' ? ratingChoices
        : responseType === 'Yes or No' ? ['Yes', 'No']
          : responseType === 'Text' ? []
            : selected.length ? selected
              : responseType && responseType !== 'Custom Values' ? []
                : customOptions;
      const weights = questionnaireChoiceWeights(answerFields, questionFields);
      const showcase = showcaseChoices.map((choice) => {
        if (Object.prototype.hasOwnProperty.call(weights, choice)) return `${choice} = ${weights[choice]}`;
        const leading = choice.match(/^\d+/)?.[0];
        if (leading && Object.prototype.hasOwnProperty.call(weights, leading)) return `${choice} = ${weights[leading]}`;
        if (leading) return `${choice} = ${leading}`;
        if (choice === 'Yes') return 'Yes = 1';
        if (choice === 'No') return 'No = 0';
        return choice;
      }).join('\n');
      if (String(data[valueWeightsId] ?? '') !== showcase) {
        next[valueWeightsId] = showcase;
        changed = true;
      }
    }
    if (!changed) continue;
    const { error } = await client.from('form_submissions').update({ submission_data: next }).eq('id', question.id);
    if (error) throw new Error(error.message || 'Failed to set question weights');
    question.submission_data = next;
  }
}

async function ensureQuestionnaireLifecycleWorkflows(
  client: DbClient,
  input: ProvisionEntityInput,
  questionnaire: { id: string },
  answer: { id: string },
  questionnaireKeys: Map<string | undefined, string>,
  answerKeys: Map<string | undefined, string>,
) {
  const lifecycle = questionnaireKeys.get('lifecycle_status');
  const questionnaireLink = answerKeys.get('questionnaire');
  const reviewer = questionnaireKeys.get('questionnaire_reviewer');
  const owner = questionnaireKeys.get('questionnaire_owner');
  if (!lifecycle || !questionnaireLink) return;
  await ensureActionWorkflow(client, input, {
    referenceId: 'grc.entity.agent.questionnaire-in-progress',
    name: 'Questionnaire in progress',
    description: 'When an answer is saved, sets the linked questionnaire from Assigned to In Progress. Other questionnaires are not changed. An administrator can change this workflow later.',
    formId: answer.id,
    formName: 'Questionnaire Answer',
    trigger: 'submit',
    actionLabel: 'Set questionnaire in progress',
    action: {
      actionType: 'change_field_value',
      targetFormId: questionnaire.id,
      targetFormName: 'Entity Questionnaire',
      fieldUpdates: [{
        targetFieldId: lifecycle,
        targetFieldName: 'Lifecycle Status',
        targetFieldType: 'select',
        valueType: 'static',
        staticValue: 'In Progress',
      }],
      recordFilter: {
        logic: '1 AND 2',
        conditions: [
          { field: '__id', operator: 'equals', valueType: 'parent', parentField: questionnaireLink, fieldType: 'cross-reference', value: '' },
          { field: lifecycle, operator: 'equals', value: 'Assigned', fieldType: 'select' },
        ],
      },
    },
  });
  if (reviewer) {
    await ensureNotifyWorkflow(client, input, {
      referenceId: 'grc.entity.agent.questionnaire-review',
      name: 'Questionnaire review request',
      description: 'When a questionnaire lifecycle is Under Review, notifies the questionnaire reviewer.',
      formId: questionnaire.id,
      formName: 'Entity Questionnaire',
      ownerFieldId: reviewer,
      recipientFieldId: reviewer,
      subject: 'Questionnaire is ready for review',
      message: 'A questionnaire was sent for review.',
      conditionFieldId: lifecycle,
      conditionLabel: 'Lifecycle Status',
      conditionValue: 'Under Review',
    });
  }
  if (owner) {
    await ensureNotifyWorkflow(client, input, {
      referenceId: 'grc.entity.agent.questionnaire-complete',
      name: 'Questionnaire review complete',
      description: 'When a questionnaire lifecycle is Completed, notifies the questionnaire owner.',
      formId: questionnaire.id,
      formName: 'Entity Questionnaire',
      ownerFieldId: owner,
      recipientFieldId: owner,
      subject: 'Questionnaire review is complete',
      message: 'The reviewer marked this questionnaire Completed.',
      conditionFieldId: lifecycle,
      conditionLabel: 'Lifecycle Status',
      conditionValue: 'Completed',
    });
  }
}

async function removeStaleAnswerMappings(
  client: DbClient,
  projectId: string,
  answerKeys: Map<string | undefined, string>,
) {
  const workflow = await findWorkflow(client, projectId, 'grc.entity.workflow.assessment');
  if (!workflow) return;
  const valid = new Set([...answerKeys.values()].filter((id): id is string => Boolean(id)));
  const { data, error } = await client.from('workflow_nodes').select('id, config').eq('workflow_id', workflow.id).eq('node_type', 'action');
  if (error) throw new Error(error.message || 'Failed to read the answer workflow');
  for (const node of data || []) {
    const config = typeof node.config === 'string' ? JSON.parse(node.config) : node.config;
    const mappings = Array.isArray(config?.linkedFormFieldMappings) ? config.linkedFormFieldMappings : [];
    const nextMappings = mappings.filter((item: { targetFieldId?: string }) => !item.targetFieldId || valid.has(item.targetFieldId));
    if (nextMappings.length === mappings.length) continue;
    const updated = await client.from('workflow_nodes').update({ config: { ...config, linkedFormFieldMappings: nextMappings } }).eq('id', node.id);
    if (updated.error) throw new Error(updated.error.message || 'Failed to remove a retired answer mapping');
  }
}

async function addMissingAnswerMapping(
  client: DbClient,
  projectId: string,
  sourceFieldId: string | undefined,
  targetFieldId: string | undefined,
) {
  if (!sourceFieldId || !targetFieldId) return;
  const workflow = await findWorkflow(client, projectId, 'grc.entity.workflow.assessment');
  if (!workflow) return;
  const { data, error } = await client.from('workflow_nodes').select('id, config').eq('workflow_id', workflow.id).eq('node_type', 'action');
  if (error) throw new Error(error.message || 'Failed to read the answer workflow');
  for (const node of data || []) {
    const config = typeof node.config === 'string' ? JSON.parse(node.config) : node.config;
    const mappings = Array.isArray(config?.linkedFormFieldMappings) ? config.linkedFormFieldMappings : [];
    if (mappings.some((item: { targetFieldId?: string }) => item.targetFieldId === targetFieldId)) continue;
    const next = { ...config, linkedFormFieldMappings: [...mappings, { sourceFieldId, targetFieldId }] };
    const updated = await client.from('workflow_nodes').update({ config: next }).eq('id', node.id);
    if (updated.error) throw new Error(updated.error.message || 'Failed to copy Custom Values onto new answers');
  }
}

async function ensureActionWorkflow(
  client: DbClient,
  input: ProvisionEntityInput,
  spec: {
    referenceId: string;
    name: string;
    description: string;
    formId: string;
    formName: string;
    trigger: 'submit' | 'schedule';
    scheduleFilterField?: string;
    scheduleFilterType?: string;
    action: Record<string, unknown>;
    actionLabel: string;
  },
) {
  if (await findWorkflow(client, input.projectId, spec.referenceId)) return;
  const { data: workflow, error } = await client.from('workflows').insert({
    name: spec.name,
    description: spec.description,
    organization_id: input.organizationId,
    project_id: input.projectId,
    created_by: input.createdBy,
    status: 'active',
    reference_id: spec.referenceId,
    form_id: spec.formId,
    enrollment_mode: 'allow_always',
    notify_on_failure: true,
  }).select().single();
  if (error || !workflow) throw new Error(error?.message || `Failed to create ${spec.name}`);

  const startId = newRegulatoryId();
  const actionId = newRegulatoryId();
  const endId = newRegulatoryId();
  const startConfig = spec.trigger === 'schedule'
    ? {
      triggerType: 'schedule',
      triggerFormId: spec.formId,
      triggerFormName: spec.formName,
      scheduleRunMode: 'records',
      schedule: { frequency: 'daily', time: '06:30', interval: 1, timezone: 'Asia/Kolkata' },
      ...(spec.scheduleFilterField ? {
        scheduleFilter: {
          conditions: [{ field: spec.scheduleFilterField, operator: 'is_not_empty', value: '', fieldType: spec.scheduleFilterType || 'cross-reference' }],
        },
      } : {}),
    }
    : { triggerType: 'form_submission', triggerFormId: spec.formId, triggerFormName: spec.formName };

  const { error: nodeError } = await client.from('workflow_nodes').insert([
    { id: startId, workflow_id: workflow.id, node_type: 'start', label: 'Start', position_x: 80, position_y: 40, config: startConfig },
    { id: actionId, workflow_id: workflow.id, node_type: 'action', label: spec.actionLabel, position_x: 80, position_y: 180, config: spec.action },
    { id: endId, workflow_id: workflow.id, node_type: 'end', label: 'Complete', position_x: 80, position_y: 320, config: {} },
  ]);
  if (nodeError) throw new Error(nodeError.message || `Failed to create ${spec.name} steps`);
  const { error: connectionError } = await client.from('workflow_connections').insert([
    { workflow_id: workflow.id, source_node_id: startId, target_node_id: actionId },
    { workflow_id: workflow.id, source_node_id: actionId, target_node_id: endId },
  ]);
  if (connectionError) throw new Error(connectionError.message || `Failed to connect ${spec.name}`);
  if (spec.trigger === 'submit') {
    const { error: triggerError } = await client.from('workflow_triggers').insert({
      organization_id: input.organizationId,
      trigger_id: `${workflow.id}_onFormSubmit_${spec.formId}`,
      target_workflow_id: workflow.id,
      trigger_type: 'onFormSubmit',
      source_form_id: spec.formId,
      is_active: true,
      created_by: input.createdBy,
      metadata: { nodeId: startId, nodeType: 'start' },
    });
    if (triggerError) throw new Error(triggerError.message || `Failed to trigger ${spec.name}`);
  }
}

async function insertInBatches(client: DbClient, rows: Array<Record<string, unknown>>) {
  for (let index = 0; index < rows.length; index += 100) {
    const { error } = await client.from('form_submissions').insert(rows.slice(index, index + 100));
    if (error) throw new Error(error.message || 'Failed to add library records');
  }
}

async function updateInParallel(
  rows: Array<{ id: string; submission_data: Record<string, unknown> }>,
  update: (row: { id: string; submission_data: Record<string, unknown> }) => Promise<void>,
) {
  const workers = 20;
  for (let index = 0; index < rows.length; index += workers) {
    await Promise.all(rows.slice(index, index + workers).map((row) => update(row)));
  }
}

async function ensureLibraryQuestions(
  client: DbClient,
  input: ProvisionEntityInput,
  assessmentFormId: string,
  questionFormId: string,
) {
  const assessmentFields = await fieldsForForm(client, assessmentFormId);
  const questionFields = await fieldsForForm(client, questionFormId);
  const assessmentCode = assessmentFields.find((row) => libraryKeyOf(row) === 'risk_assessment_id')?.id;
  const questionCode = questionFields.find((row) => libraryKeyOf(row) === 'question_id')?.id;
  const assessmentLink = questionFields.find((row) => libraryKeyOf(row) === 'risk_assessment')?.id;
  if (!assessmentCode || !questionCode || !assessmentLink) return;
  const assessments = await submissionsFor(client, assessmentFormId);
  const assessmentByCode = new Map(assessments.map((row) => [String(parseSubmission(row.submission_data)[assessmentCode] || ''), row]));
  const existing = await submissionsFor(client, questionFormId);
  if (existing.length >= LIBRARY_QUESTION_COUNT) return;
  const existingCodes = new Set(existing.map((row) => String(parseSubmission(row.submission_data)[questionCode] || '')));
  const idByKey = new Map(questionFields.map((row) => [libraryKeyOf(row), row.id]));
  const submissions = extraLibraryQuestions().flatMap((question) => {
    if (existingCodes.has(question.question_id)) return [];
    const assessment = assessmentByCode.get(question.assessmentId);
    if (!assessment) return [];
    const submission: Record<string, unknown> = {
      [assessmentLink]: crossRefValue([assessment], assessmentFormId),
    };
    for (const [key, value] of Object.entries(question)) {
      if (key === 'assessmentId') continue;
      const id = idByKey.get(key);
      if (!id) continue;
      submission[id] = key === 'question_order' ? Number(value) : key === 'custom_values' ? parseCustomValues(value) : value;
    }
    const lifecycle = idByKey.get('lifecycle_status');
    if (lifecycle) submission[lifecycle] = 'Active';
    return [{ form_id: questionFormId, submission_data: submission, submitted_by: input.createdBy }];
  });
  await insertInBatches(client, submissions);
}

async function ensureLibraryAnswers(
  client: DbClient,
  input: ProvisionEntityInput,
  questionFormId: string,
  answerFormId: string,
) {
  const questionFields = await fieldsForForm(client, questionFormId);
  const answerFields = await fieldsForForm(client, answerFormId);
  const questionKeys = new Map(questionFields.map((row) => [libraryKeyOf(row), row.id]));
  const answerKeys = new Map(answerFields.map((row) => [libraryKeyOf(row), row.id]));
  const sourceQuestion = answerKeys.get('source_question');
  const answerRole = answerKeys.get('answer_role');
  const libraryAnswer = questionKeys.get('library_answer');
  if (!sourceQuestion || !answerRole) return;
  const questions = await submissionsFor(client, questionFormId);
  const answers = await submissionsFor(client, answerFormId);
  const templateByQuestion = new Map<string, { id: string; submission_ref_id?: string | null }>();
  for (const answer of answers) {
    const data = parseSubmission(answer.submission_data);
    if (String(data[answerRole] || '') !== 'Template') continue;
    const linked = firstReference(data[sourceQuestion]);
    if (linked?.id) templateByQuestion.set(linked.id, answer);
  }
  const pending: Array<Record<string, unknown>> = [];
  for (const question of questions) {
    if (templateByQuestion.has(question.id)) continue;
    const questionData = parseSubmission(question.submission_data);
    const submission: Record<string, unknown> = {
      [sourceQuestion]: crossRefValue([question], questionFormId),
      [answerRole]: 'Template',
    };
    for (const key of ['question_id', 'question_order', 'question_category', 'question_text', 'response_type', 'custom_values', 'value_weights', 'custom_selection', 'rating_choices', 'question_weight', 'guidance', 'required_question']) {
      const sourceId = questionKeys.get(key);
      const targetId = answerKeys.get(key);
      if (sourceId && targetId && questionData[sourceId] !== undefined) submission[targetId] = questionData[sourceId];
    }
    const lifecycle = answerKeys.get('lifecycle_status');
    if (lifecycle) submission[lifecycle] = 'Draft';
    pending.push({ form_id: answerFormId, submission_data: submission, submitted_by: input.createdBy });
  }
  await insertInBatches(client, pending);
  if (!libraryAnswer) return;
  const refreshed = await submissionsFor(client, answerFormId);
  const byQuestion = new Map<string, { id: string; submission_ref_id?: string | null }>();
  for (const answer of refreshed) {
    const data = parseSubmission(answer.submission_data);
    if (String(data[answerRole] || '') !== 'Template') continue;
    const linked = firstReference(data[sourceQuestion]);
    if (linked?.id) byQuestion.set(linked.id, answer);
  }
  const links: Array<{ id: string; submission_data: Record<string, unknown> }> = [];
  for (const question of questions) {
    const answer = byQuestion.get(question.id);
    if (!answer) continue;
    const data = parseSubmission(question.submission_data);
    if (linkMatches(data[libraryAnswer], answer)) continue;
    links.push({
      id: question.id,
      submission_data: { ...data, [libraryAnswer]: crossRefValue([answer], answerFormId) },
    });
  }
  await updateInParallel(links, async (row) => {
    const { error } = await client.from('form_submissions').update({ submission_data: row.submission_data }).eq('id', row.id);
    if (error) throw new Error(error.message || 'Failed to link the Answer Library record');
  });
}


async function removeStarterAgentWorkflows(client: DbClient, projectId: string) {
  const workflows = await listByProject(client, 'workflows', projectId, 'grc.entity.agent.');
  for (const workflow of workflows) {
    await client.from('workflow_triggers').delete().eq('target_workflow_id', workflow.id);
    await client.from('workflow_connections').delete().eq('workflow_id', workflow.id);
    await client.from('workflow_nodes').delete().eq('workflow_id', workflow.id);
    const { error } = await client.from('workflows').delete().eq('id', workflow.id);
    if (error) throw new Error(error.message || 'Failed to remove a starter workflow');
  }
}

function notifyConfig(subject: string, message: string, recipientFieldId?: string) {
  return {
    actionType: 'send_notification',
    notificationConfig: {
      type: 'in_app',
      subject,
      message,
      recipientConfig: recipientFieldId
        ? { type: 'dynamic', emails: [], dynamicFieldPath: recipientFieldId }
        : { type: 'form_submitter', emails: [] },
    },
  };
}

function fieldCondition(formId: string, fieldId: string, label: string, value: string) {
  return {
    formId,
    fieldId,
    fieldLabel: label,
    fieldType: 'select',
    operator: '==',
    value,
    enhancedCondition: {
      systemType: 'field_level',
      logicalOperator: 'AND',
      conditions: [{
        id: 'cond_main',
        systemType: 'field_level',
        fieldLevelCondition: { formId, fieldId, fieldLabel: label, fieldType: 'select', operator: '==', value },
      }],
    },
  };
}

async function ensureOneWorkflowPerForm(
  client: DbClient,
  input: ProvisionEntityInput,
  forms: Map<string, { id: string } & Record<string, unknown>>,
) {
  const entity = forms.get(ENTITY_REFERENCE_ID);
  const group = forms.get(ENTITY_GROUP_REFERENCE_ID);
  const assessmentTemplate = forms.get(RISK_ASSESSMENT_REFERENCE_ID);
  const question = forms.get(RISK_ASSESSMENT_QUESTION_REFERENCE_ID);
  const assessment = forms.get(ENTITY_QUESTIONNAIRE_REFERENCE_ID);
  const answer = forms.get(QUESTIONNAIRE_ANSWER_REFERENCE_ID);
  if (entity) {
    const fields = keyMap(await fieldsForForm(client, entity.id));
    await ensureBranchedWorkflow(client, input, {
      referenceId: 'grc.entity.workflow.entity',
      name: 'Entity workflow',
      description: 'One workflow for Entity. Submit creates assessments and sends notices. The daily branch checks overdue review and creates a missing assessment.',
      formId: entity.id,
      formName: 'Entity',
      submitBranches: [
        { label: 'Notify submitter', action: notifyConfig('Entity submitted', 'An entity record was submitted. Review the owner, groups, and next review date.') },
        ...(fields.get('lifecycle_status') ? [{ label: 'Entity is active', condition: fieldCondition(entity.id, fields.get('lifecycle_status')!, 'Lifecycle Status', 'Active'), action: notifyConfig('Entity is active', 'This entity is Active. Confirm the owner, groups, and review date.') }] : []),
        ...(pendingAssessmentActions ? [{ label: 'Create assessments', action: pendingAssessmentActions.questionnaireAction }] : []),
      ],
      scheduleBranches: [
        ...(fields.get('review_standing') ? [{ label: 'Review overdue', condition: fieldCondition(entity.id, fields.get('review_standing')!, 'Review Standing', 'Overdue'), action: notifyConfig('Entity review is overdue', 'Review Standing for this entity is Overdue.') }] : []),
        ...(pendingAssessmentActions ? [{ label: 'Create missing assessments', action: pendingAssessmentActions.questionnaireAction }] : []),
      ],
    });
  }
  for (const item of [
    { form: group, referenceId: 'grc.entity.workflow.group', name: 'Entity Group workflow', formName: 'Entity Group' },
    { form: assessmentTemplate, referenceId: 'grc.entity.workflow.risk-assessment', name: 'Risk Assessment workflow', formName: 'Risk Assessment' },
  ]) {
    if (!item.form) continue;
    const fields = keyMap(await fieldsForForm(client, item.form.id));
    await ensureBranchedWorkflow(client, input, {
      referenceId: item.referenceId,
      name: item.name,
      description: `One workflow for ${item.formName}. Submit notifies the submitter. The daily branch checks overdue review.`,
      formId: item.form.id,
      formName: item.formName,
      submitBranches: [{ label: 'Notify submitter', action: notifyConfig(`${item.formName} submitted`, `A ${item.formName.toLowerCase()} was submitted. Review the owner and the next review date.`) }],
      scheduleBranches: fields.get('review_standing')
        ? [{ label: 'Review overdue', condition: fieldCondition(item.form.id, fields.get('review_standing')!, 'Review Standing', 'Overdue'), action: notifyConfig(`${item.formName} review is overdue`, `Review Standing for this ${item.formName.toLowerCase()} is Overdue.`) }]
        : [],
    });
  }
  if (question) {
    await ensureBranchedWorkflow(client, input, {
      referenceId: 'grc.entity.workflow.question-library',
      name: 'Question Library workflow',
      description: 'One workflow for Question Library. A submitted question stays linked to its Answer Library record.',
      formId: question.id,
      formName: 'Question Library',
      submitBranches: [],
      scheduleBranches: [],
    });
  }
  if (assessment && pendingAssessmentActions) {
    const fields = keyMap(await fieldsForForm(client, assessment.id));
    await ensureBranchedWorkflow(client, input, {
      referenceId: 'grc.entity.workflow.assessment',
      name: 'Assessment workflow',
      description: 'One workflow for Assessment. Submit links library questions. The daily branch links questions and creates missing answers. Lifecycle is Assigned, In Progress, Under Review, and Completed.',
      formId: assessment.id,
      formName: 'Assessment',
      submitBranches: [
        { label: 'Link library questions', action: pendingAssessmentActions.linkQuestionsAction },
        ...(fields.get('lifecycle_status') && fields.get('questionnaire_reviewer') ? [{ label: 'Ready for review', condition: fieldCondition(assessment.id, fields.get('lifecycle_status')!, 'Lifecycle Status', 'Under Review'), action: notifyConfig('Assessment is ready for review', 'An assessment was sent for review.', fields.get('questionnaire_reviewer')) }] : []),
        ...(fields.get('lifecycle_status') && fields.get('questionnaire_owner') ? [{ label: 'Review complete', condition: fieldCondition(assessment.id, fields.get('lifecycle_status')!, 'Lifecycle Status', 'Completed'), action: notifyConfig('Assessment review is complete', 'The reviewer marked this assessment Completed.', fields.get('questionnaire_owner')) }] : []),
      ],
      scheduleBranches: [
        { label: 'Link library questions', action: pendingAssessmentActions.linkQuestionsAction },
        { label: 'Create answers', action: pendingAssessmentActions.answerAction },
      ],
    });
  }
  if (answer && assessment) {
    const answerFields = keyMap(await fieldsForForm(client, answer.id));
    const assessmentFields = keyMap(await fieldsForForm(client, assessment.id));
    const lifecycle = assessmentFields.get('lifecycle_status');
    const questionnaireLink = answerFields.get('questionnaire');
    await ensureBranchedWorkflow(client, input, {
      referenceId: 'grc.entity.workflow.answer-library',
      name: 'Answer Library workflow',
      description: 'One workflow for Answer Library. Saving an assessment answer moves that assessment from Assigned to In Progress.',
      formId: answer.id,
      formName: 'Answer Library',
      submitBranches: lifecycle && questionnaireLink ? [{
        label: 'Set assessment in progress',
        action: {
          actionType: 'change_field_value',
          targetFormId: assessment.id,
          targetFormName: 'Assessment',
          fieldUpdates: [{ targetFieldId: lifecycle, targetFieldName: 'Lifecycle Status', targetFieldType: 'select', valueType: 'static', staticValue: 'In Progress' }],
          recordFilter: {
            logic: '1 AND 2',
            conditions: [
              { field: '__id', operator: 'equals', valueType: 'parent', parentField: questionnaireLink, fieldType: 'cross-reference', value: '' },
              { field: lifecycle, operator: 'equals', value: 'Assigned', fieldType: 'select' },
            ],
          },
        },
      }] : [],
      scheduleBranches: [],
    });
  }
}

async function ensureBranchedWorkflow(
  client: DbClient,
  input: ProvisionEntityInput,
  spec: {
    referenceId: string;
    name: string;
    description: string;
    formId: string;
    formName: string;
    submitBranches: Array<{ label: string; action: Record<string, unknown>; condition?: Record<string, unknown> }>;
    scheduleBranches: Array<{ label: string; action: Record<string, unknown>; condition?: Record<string, unknown> }>;
  },
) {
  if (await findWorkflow(client, input.projectId, spec.referenceId)) return;
  const { data: workflow, error } = await client.from('workflows').insert({
    name: spec.name,
    description: spec.description,
    organization_id: input.organizationId,
    project_id: input.projectId,
    created_by: input.createdBy,
    status: 'active',
    reference_id: spec.referenceId,
    form_id: spec.formId,
    enrollment_mode: 'allow_always',
    notify_on_failure: true,
  }).select().single();
  if (error || !workflow) throw new Error(error?.message || `Failed to create ${spec.name}`);

  const nodes: Array<Record<string, unknown>> = [];
  const connections: Array<Record<string, unknown>> = [];
  const submitStart = newRegulatoryId();
  nodes.push({
    id: submitStart, workflow_id: workflow.id, node_type: 'start', label: 'Submitted', position_x: 80, position_y: 40,
    config: { triggerType: 'form_submission', triggerFormId: spec.formId, triggerFormName: spec.formName },
  });
  addBranches(workflow.id, submitStart, spec.submitBranches, nodes, connections, 80);
  if (spec.scheduleBranches.length > 0) {
    const scheduleStart = newRegulatoryId();
    nodes.push({
      id: scheduleStart, workflow_id: workflow.id, node_type: 'start', label: 'Daily', position_x: 520, position_y: 40,
      config: {
        triggerType: 'schedule',
        triggerFormId: spec.formId,
        triggerFormName: spec.formName,
        scheduleRunMode: 'records',
        schedule: { frequency: 'daily', time: '06:30', interval: 1, timezone: 'Asia/Kolkata' },
      },
    });
    addBranches(workflow.id, scheduleStart, spec.scheduleBranches, nodes, connections, 520);
  }
  const { error: nodeError } = await client.from('workflow_nodes').insert(nodes);
  if (nodeError) throw new Error(nodeError.message || `Failed to create ${spec.name} steps`);
  if (connections.length > 0) {
    const { error: connectionError } = await client.from('workflow_connections').insert(connections);
    if (connectionError) throw new Error(connectionError.message || `Failed to connect ${spec.name}`);
  }
  const { error: triggerError } = await client.from('workflow_triggers').insert({
    organization_id: input.organizationId,
    trigger_id: `${workflow.id}_onFormSubmit_${spec.formId}`,
    target_workflow_id: workflow.id,
    trigger_type: 'onFormSubmit',
    source_form_id: spec.formId,
    is_active: true,
    created_by: input.createdBy,
    metadata: { nodeId: submitStart, nodeType: 'start' },
  });
  if (triggerError) throw new Error(triggerError.message || `Failed to trigger ${spec.name}`);
}

function addBranches(
  workflowId: string,
  startId: string,
  branches: Array<{ label: string; action: Record<string, unknown>; condition?: Record<string, unknown> }>,
  nodes: Array<Record<string, unknown>>,
  connections: Array<Record<string, unknown>>,
  x: number,
) {
  if (branches.length === 0) {
    const endId = newRegulatoryId();
    nodes.push({ id: endId, workflow_id: workflowId, node_type: 'end', label: 'Complete', position_x: x, position_y: 180, config: {} });
    connections.push({ workflow_id: workflowId, source_node_id: startId, target_node_id: endId });
    return;
  }
  branches.forEach((branch, index) => {
    const actionId = newRegulatoryId();
    const endId = newRegulatoryId();
    const y = 180 + index * 40;
    if (branch.condition) {
      const conditionId = newRegulatoryId();
      const skipId = newRegulatoryId();
      nodes.push({ id: conditionId, workflow_id: workflowId, node_type: 'condition', label: branch.label, position_x: x + index * 220, position_y: y, config: branch.condition });
      nodes.push({ id: actionId, workflow_id: workflowId, node_type: 'action', label: branch.label, position_x: x + index * 220, position_y: y + 140, config: branch.action });
      nodes.push({ id: endId, workflow_id: workflowId, node_type: 'end', label: 'Complete', position_x: x + index * 220, position_y: y + 280, config: {} });
      nodes.push({ id: skipId, workflow_id: workflowId, node_type: 'end', label: 'Skipped', position_x: x + index * 220 + 120, position_y: y + 140, config: {} });
      connections.push({ workflow_id: workflowId, source_node_id: startId, target_node_id: conditionId });
      connections.push({ workflow_id: workflowId, source_node_id: conditionId, target_node_id: actionId, condition_type: 'true', source_handle: 'true' });
      connections.push({ workflow_id: workflowId, source_node_id: conditionId, target_node_id: skipId, condition_type: 'false', source_handle: 'false' });
      connections.push({ workflow_id: workflowId, source_node_id: actionId, target_node_id: endId });
      return;
    }
    nodes.push({ id: actionId, workflow_id: workflowId, node_type: 'action', label: branch.label, position_x: x + index * 220, position_y: y, config: branch.action });
    nodes.push({ id: endId, workflow_id: workflowId, node_type: 'end', label: 'Complete', position_x: x + index * 220, position_y: y + 140, config: {} });
    connections.push({ workflow_id: workflowId, source_node_id: startId, target_node_id: actionId });
    connections.push({ workflow_id: workflowId, source_node_id: actionId, target_node_id: endId });
  });
}
