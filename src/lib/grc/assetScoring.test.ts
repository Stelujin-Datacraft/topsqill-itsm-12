/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/grc/assetScoring.test.ts
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  GRC_FOUNDATION_CALCULATIONS,
  resolveCalculationQuery,
  type FoundationCalculation,
} from '@/lib/grc/assetScoring';
import { MAX_ASSET_VALUE_SCORE } from '@/lib/grc/assetScoringRule';
import { ASSET_ASSESSMENT_REFERENCE_ID, ASSET_REGISTER_REFERENCE_ID } from '@/lib/grc/foundationCatalog';
import { CalcRunner, type CalcRecord, type CalcSource } from '@/lib/calculations/core/engine';
import { toCalcField, type CalcField } from '@/lib/calculations/core/fields';
import { evaluateUpdateFormula, evaluateWhereCondition } from '@/services/sqlRowExpressions';
import { parseUpdateFormQuery } from '@/services/sqlUpdateFormParser';
import { isCurrentRecordUpdate, updateFormTarget } from '@/utils/currentRecordQuery';

const ids = new Map<string, string>();
const idFor = (name: string) => {
  if (!ids.has(name)) ids.set(name, randomUUID());
  return ids.get(name)!;
};
const formIdOf = (ref: string) => idFor(`form:${ref}`);
const fieldIdOf = (ref: string, key: string) => idFor(`field:${ref}:${key}`);

function resolved(calc: FoundationCalculation): string {
  const query = resolveCalculationQuery(calc.query, {
    formId: (ref) => formIdOf(ref || calc.formReferenceId),
    fieldId: (key, ref) => fieldIdOf(ref || calc.formReferenceId, key),
  });
  assert.ok(query, `${calc.key} resolves`);
  assert.equal(query.includes('{{'), false);
  return query;
}

/** Same steps as QueryField + executeUpdateQuery for one row of the open record. */
function run(calc: FoundationCalculation, values: Record<string, unknown>): unknown {
  const query = resolved(calc);
  assert.equal(isCurrentRecordUpdate(query), true, `${calc.key} targets the open record`);
  const target = updateFormTarget(query);
  assert.equal(target?.formId, formIdOf(calc.formReferenceId));
  assert.equal(target?.fieldId, fieldIdOf(calc.formReferenceId, calc.outputKey));

  const forExisting = parseUpdateFormQuery(query.replace('@submission_id', `'${randomUUID()}'`));
  const forNew = parseUpdateFormQuery(query.replace('@submission_id', 'NULL'));
  assert.deepEqual(forExisting.errors, [], `${calc.key} parses for a saved record`);
  assert.deepEqual(forNew.errors, [], `${calc.key} parses for a new record`);

  const parts = forExisting.sql!.split('||');
  assert.equal(parts.length, 6, `${calc.key} keeps the batch format`);
  assert.equal(parts[2], formIdOf(calc.formReferenceId));
  assert.equal(parts[3], fieldIdOf(calc.formReferenceId, calc.outputKey));
  const value = parts[4];
  const row = Object.fromEntries(
    Object.entries(values).map(([key, v]) => [fieldIdOf(calc.formReferenceId, key), v]),
  );
  if (value.startsWith('FUNC::')) {
    const expr = value.slice(6);
    return /CASE\s+WHEN/i.test(expr) ? evaluateUpdateFormula(expr, row) : expr;
  }
  if (value.startsWith('SUBQUERY::')) return value;
  return value.replace(/^['"]|['"]$/g, '');
}

const calc = (formReferenceId: string, key: string) => {
  const found = GRC_FOUNDATION_CALCULATIONS.find((item) => item.formReferenceId === formReferenceId && item.key === key);
  assert.ok(found, key);
  return found;
};

const score = calc(ASSET_ASSESSMENT_REFERENCE_ID, 'calc_asset_value_score');
const criticality = calc(ASSET_ASSESSMENT_REFERENCE_ID, 'calc_asset_criticality');
const rto = calc(ASSET_ASSESSMENT_REFERENCE_ID, 'calc_suggested_rto');
const rpo = calc(ASSET_ASSESSMENT_REFERENCE_ID, 'calc_suggested_rpo');

// Evaluator regressions the formulas depend on.
assert.equal(evaluateUpdateFormula("CASE WHEN 'a' = 'a' THEN 5 ELSE 0 END", {}), 5);
assert.equal(evaluateWhereCondition('62 >= 50', {}), true);
assert.equal(evaluateWhereCondition('49 >= 50', {}), false);
assert.equal(evaluateWhereCondition("'High' != 'Low'", {}), true);
assert.equal(evaluateWhereCondition('10 <= 10', {}), true);

const allHigh = {
  financial_impact_of_loss: '10',
  operational_impact_of_loss: '10',
  regulatory_impact_of_loss: '10',
  customer_impact_of_loss: '10',
  reputational_impact_of_loss: '10',
  confidentiality_impact: '10',
  integrity_impact: '10',
  availability_impact: '10',
  data_classification: '6',
  business_value_rating: '6',
  contains_personal_data: 'Yes',
  internet_accessible: 'Yes',
  supports_critical_business_service: 'Yes',
  single_point_of_failure: 'Yes',
};
assert.equal(MAX_ASSET_VALUE_SCORE, 100);
assert.equal(run(score, allHigh), 100);
assert.equal(run(score, {}), 0);

const mixed = {
  financial_impact_of_loss: '8',
  operational_impact_of_loss: '6',
  regulatory_impact_of_loss: '4',
  customer_impact_of_loss: '2',
  reputational_impact_of_loss: '8',
  confidentiality_impact: '10',
  integrity_impact: '6',
  availability_impact: '8',
  data_classification: '4',
  business_value_rating: '2',
  contains_personal_data: 'Yes',
  internet_accessible: 'No',
  supports_critical_business_service: 'Yes',
  single_point_of_failure: 'Unknown',
};
// 8+6+4+2+8+10+6+8 = 52, Confidential 4, Medium 2, two Yes flags 4.
assert.equal(run(score, mixed), 62);

for (const [value, expected] of [
  [100, 'Critical'], [75, 'Critical'], [74, 'High'], [62, 'High'], [50, 'High'], [49, 'Medium'],
  [25, 'Medium'], [24, 'Low'], [1, 'Low'], [0, 'Assessment Required'], ['', 'Assessment Required'],
  [null, 'Assessment Required'], ['62', 'High'],
] as const) {
  assert.equal(run(criticality, { asset_value_score: value }), expected, `score ${value}`);
}

for (const [level, expectedRto, expectedRpo] of [
  ['Critical', '4 hours', '1 hour'],
  ['High', '24 hours', '4 hours'],
  ['Medium', '72 hours', '24 hours'],
  ['Low', '7 days', '72 hours'],
  ['Assessment Required', '', ''],
] as const) {
  assert.equal(run(rto, { asset_criticality: level }), expectedRto);
  assert.equal(run(rpo, { asset_criticality: level }), expectedRpo);
}

assert.equal(run(calc(ASSET_ASSESSMENT_REFERENCE_ID, 'calc_calculation_timestamp'), {}), 'NOW()');
assert.equal(run(calc(ASSET_ASSESSMENT_REFERENCE_ID, 'calc_calculation_rule_version'), {}), 'Asset scoring v2');
assert.equal(score.query.includes("= 'Medium'"), false);
assert.ok(score.query.includes('FIELD("{{field:business_value_rating}}")'));

// Asset Register copies use the executor's cross-reference subquery form.
const executorJsonExtract = /submission_ref_id\s*=\s*JSON_UNQUOTE\s*\(\s*JSON_EXTRACT\s*\(\s*FIELD\s*\(\s*['"]([0-9a-fA-F-]{36})['"]\s*\)\s*,\s*['"](\$\[0\]\.submission_ref_id)['"]\s*\)\s*\)/i;
const executorSelect = /^\s*\(\s*SELECT\s+FIELD\s*\(\s*['"]([0-9a-fA-F-]{36})['"]\s*\)\s+FROM\s+['"]([0-9a-fA-F-]{36})['"]\s+WHERE\s+/i;
const registerCalcs = GRC_FOUNDATION_CALCULATIONS.filter((item) => item.formReferenceId === ASSET_REGISTER_REFERENCE_ID);
assert.equal(registerCalcs.length, 7);
for (const item of registerCalcs) {
  const value = String(run(item, {}));
  assert.ok(value.startsWith('SUBQUERY::'), item.key);
  const subquery = value.slice('SUBQUERY::'.length);
  const select = subquery.match(executorSelect);
  assert.ok(select, `${item.key} select`);
  assert.equal(select[2], formIdOf(ASSET_ASSESSMENT_REFERENCE_ID));
  const link = subquery.match(executorJsonExtract);
  assert.ok(link, `${item.key} cross-reference`);
  assert.equal(link[1], fieldIdOf(ASSET_REGISTER_REFERENCE_ID, 'latest_approved_assessment'));
  assert.equal(item.watchKey, 'latest_approved_assessment');
}
assert.equal(
  String(run(calc(ASSET_REGISTER_REFERENCE_ID, 'calc_last_assessment_date'), {})).includes(fieldIdOf(ASSET_ASSESSMENT_REFERENCE_ID, 'assessment_date')),
  true,
);

assert.equal(
  resolveCalculationQuery(score.query, { formId: () => 'f', fieldId: (key) => (key === 'integrity_impact' ? undefined : 'x') }),
  null,
);
assert.equal(isCurrentRecordUpdate('UPDATE FORM "11111111-1111-1111-1111-111111111111" SET FIELD("22222222-2222-2222-2222-222222222222") = 1 WHERE true'), false);

// A record that still stores the Label scores from the option Value.
const labelForm = randomUUID();
const labelFields = new Map<string, CalcField>();
const addSelect = (key: string, options: Array<{ value: string; label: string }>) => {
  const field = toCalcField({
    id: randomUUID(),
    form_id: labelForm,
    label: key,
    field_type: 'select',
    options: options.map((option) => ({ id: `opt-${option.label}`, ...option })),
  });
  labelFields.set(field.id, field);
  return field;
};
const impactOptions = [
  { value: '2', label: 'Very Low' },
  { value: '4', label: 'Low' },
  { value: '6', label: 'Moderate' },
  { value: '8', label: 'High' },
  { value: '10', label: 'Critical' },
];
const impactKeys = [
  'financial_impact_of_loss', 'operational_impact_of_loss', 'regulatory_impact_of_loss', 'customer_impact_of_loss',
  'reputational_impact_of_loss', 'confidentiality_impact', 'integrity_impact', 'availability_impact',
];
const impactFields = impactKeys.map((key) => addSelect(key, impactOptions));
const classification = addSelect('data_classification', [
  { value: '0', label: 'Public' }, { value: '2', label: 'Internal' }, { value: '4', label: 'Confidential' }, { value: '6', label: 'Restricted' },
]);
const businessValue = addSelect('business_value_rating', [
  { value: '0', label: 'Low' }, { value: '2', label: 'Medium' }, { value: '4', label: 'High' }, { value: '6', label: 'Critical' },
]);
const yesNo = (key: string) => addSelect(key, [{ value: 'Yes', label: 'Yes' }, { value: 'No', label: 'No' }, { value: 'Unknown', label: 'Unknown' }]);
const flags = ['contains_personal_data', 'internet_accessible', 'supports_critical_business_service', 'single_point_of_failure'].map(yesNo);
const scoreField = toCalcField({ id: randomUUID(), form_id: labelForm, label: 'Asset Value Score', field_type: 'number' });
labelFields.set(scoreField.id, scoreField);
const labelSource: CalcSource = {
  fields: async () => labelFields,
  field: async (id) => labelFields.get(id),
  byIds: async () => [],
  byRefs: async () => [],
  referencing: async () => [],
  all: async () => [],
};
const labelQuery = resolveCalculationQuery(score.query, {
  formId: () => labelForm,
  fieldId: (key) => labelFields.size && (
    [...impactFields, classification, businessValue, ...flags, scoreField].find((field) => field.label === key)?.id
    || (key === 'asset_value_score' ? scoreField.id : undefined)
  ),
});
assert.ok(labelQuery);
const labelRunner = new CalcRunner(labelSource, { now: new Date('2026-12-31T00:00:00Z'), timezone: 'Asia/Kolkata' });
await labelRunner.loadForm(labelForm);
const labelRecord = (data: Record<string, unknown>): CalcRecord => ({
  id: randomUUID(),
  form_id: labelForm,
  submission_ref_id: 'A1',
  submission_data: data,
});
const labelData: Record<string, unknown> = {
  [businessValue.id]: 'Medium',
  [classification.id]: 'Confidential',
  [flags[0].id]: 'Yes',
  [flags[2].id]: 'Yes',
};
impactFields.forEach((field, index) => {
  labelData[field.id] = ['High', 'Moderate', 'Low', 'Very Low', 'High', 'Critical', 'Moderate', 'High'][index];
});
assert.equal(await labelRunner.evaluate(labelQuery, labelRecord(labelData)), 62);
assert.equal(await labelRunner.evaluate(labelQuery, labelRecord({ ...labelData, [businessValue.id]: '2' })), 62);

console.log('asset scoring checks passed');
