/** Run: node backend/test/workflows/typed-conditions.test.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const esbuild = require(path.join(root, 'node_modules/esbuild'));

globalThis.localStorage = {
  getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {},
};

async function bundle(entry, contents) {
  const result = await esbuild.build({
    stdin: contents ? { contents, resolveDir: root, loader: 'ts' } : undefined,
    entryPoints: contents ? undefined : [path.join(root, entry)],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    alias: { '@': path.join(root, 'src') },
    define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: 'http://localhost', VITE_SUPABASE_ANON_KEY: 'test', VITE_SUPABASE_PUBLISHABLE_KEY: 'test' }) },
    logLevel: 'silent',
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, require);
  return mod.exports;
}

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CURRENT = id(1), LINKED = id(2), REVERSE = id(3), OTHER = id(4);

function fixture() {
  const tables = {
    workflows: [{ id: 'w', project_id: 'p', organization_id: 'org', created_by: 'u1' }],
    forms: [
      { id: 'source', project_id: 'p', organization_id: 'org' },
      { id: 'target', project_id: 'p', organization_id: 'org' },
      { id: 'foreign', project_id: 'other', organization_id: 'other' },
    ],
    form_fields: [
      { id: 'links', form_id: 'source', field_type: 'cross-reference', custom_config: { targetFormId: 'target' } },
      { id: 'back', form_id: 'target', field_type: 'cross-reference', custom_config: { targetFormId: 'source' } },
    ],
    form_submissions: [
      {
        id: CURRENT, form_id: 'source', submission_ref_id: 'SRC-1', submitted_by: 'u1',
        submitted_at: '2026-12-27T10:00:00Z', approval_status: 'approved',
        submission_data: {
          links: ['TAR-1'], date: '2026-12-27', start: '2026-12-01', end: '2026-12-31',
          owner: 'u1', text: 'same', number: 5, empty: [],
        },
      },
      {
        id: LINKED, form_id: 'target', submission_ref_id: 'TAR-1', submitted_by: 'u2',
        submission_data: { date: '2026-12-27', owner: 'u2', text: 'same', number: 5, links: ['SRC-1'] },
      },
      {
        id: REVERSE, form_id: 'target', submission_ref_id: 'TAR-2', submitted_by: 'u2',
        submission_data: { back: [CURRENT], date: '2026-12-20', owner: 'u3', text: 'different', number: 8 },
      },
      {
        id: OTHER, form_id: 'target', submission_ref_id: 'TAR-3', submitted_by: 'u3',
        submission_data: { date: '2026-12-27', owner: 'u1', text: 'unrelated', number: 99 },
      },
    ],
    groups: [{ id: 'g1', organization_id: 'org' }, { id: 'g2', organization_id: 'org' }],
    group_memberships: [
      { id: 'm1', group_id: 'g1', member_id: 'u1', member_type: 'user' },
      { id: 'm2', group_id: 'g1', member_id: 'u2', member_type: 'user' },
      { id: 'm3', group_id: 'g2', member_id: 'u3', member_type: 'user' },
    ],
    workflow_instance_logs: [],
  };
  let queries = 0;
  const db = {
    from(table) {
      queries++;
      let rows = [...(tables[table] || [])];
      const q = {
        select: () => q,
        update: () => q,
        eq: (k, v) => { rows = rows.filter(r => r[k] === v); return q; },
        in: (k, v) => { rows = rows.filter(r => v.includes(r[k])); return q; },
        order: () => q,
        range: (a, b) => { rows = rows.slice(a, b + 1); return q; },
        limit: n => { rows = rows.slice(0, n); return q; },
        maybeSingle: async () => ({ data: rows[0] || null, error: null }),
        single: async () => ({ data: rows[0] || null, error: null }),
        then: (resolve, reject) => Promise.resolve({ data: rows, error: null }).then(resolve, reject),
      };
      return q;
    },
  };
  return { db, tables, queries: () => queries };
}

function enhanced(flc) {
  return {
    id: 'e', systemType: 'field_level',
    conditions: [{ id: 'c', systemType: 'field_level', fieldLevelCondition: flc }],
  };
}

async function main() {
  const backend = await bundle('backend/src/workflows/engine/port/conditionEvaluator.ts');
  const backendTyped = await bundle('backend/src/workflows/engine/port/typed-conditions.ts');
  const front = await bundle('src/services/workflow/conditionEvaluator.ts');
  const frontTyped = await bundle('src/services/workflow/typed-conditions.ts');
  const executeTyped = await bundle('supabase/functions/execute-workflow/typed-conditions.ts');
  const resumeTyped = await bundle('supabase/functions/resume-waiting-workflows/typed-conditions.ts');
  const ui = await bundle('', `
    export * from './src/utils/conditionOperators';
    export * from './src/lib/ai/resolveWorkflowConditions';
    export * from './src/lib/bindConditionToFormFields';
  `);

  const executeSource = fs.readFileSync(path.join(root, 'supabase/functions/execute-workflow/index.ts'), 'utf8');
  const exStart = executeSource.indexOf('async function evaluateCondition(');
  const exEnd = executeSource.indexOf('\n}\n', executeSource.indexOf('return conditionResult', exStart)) + 3;
  const executeCode = esbuild.transformSync(executeSource.slice(exStart, exEnd), { loader: 'ts' }).code;
  const execute = new Function(
    'evaluateFallbackCondition', 'isTypedWorkflowCondition', 'prepareTypedConditions', 'WorkflowNode',
    executeCode + '\nreturn evaluateCondition;',
  )(executeTyped.evaluateFallbackCondition, executeTyped.isTypedWorkflowCondition, executeTyped.prepareTypedConditions);

  const resumeSource = fs.readFileSync(path.join(root, 'supabase/functions/resume-waiting-workflows/index.ts'), 'utf8');
  const branch = resumeSource.indexOf("} else if (nodeData.node_type === 'condition') {");
  const reStart = resumeSource.indexOf('\n', branch) + 1;
  const reEnd = resumeSource.indexOf('console.log(`📊 Condition result:', reStart);
  const resumeCode = esbuild.transformSync(
    'async function runResume() {\n' + resumeSource.slice(reStart, reEnd) + '\nreturn { result: conditionResult, waiting: isWaitingForValue };\n}',
    { loader: 'ts' },
  ).code + '\nreturn runResume();';
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const resume = new AsyncFunction(
    'supabase', 'nodeData', 'execution', 'evaluateFallbackCondition', 'isTypedWorkflowCondition',
    'prepareTypedConditions', resumeCode,
  );

  const originalLog = console.log;
  console.log = () => {};
  let count = 0;

  async function run(flc, options = {}) {
    const f = fixture();
    const current = f.tables.form_submissions[0];
    if (options.data) Object.assign(current.submission_data, options.data);
    const triggerData = { formId: 'source', submissionId: CURRENT, submissionData: current.submission_data };
    const ec = enhanced({ id: 'c', formId: 'source', ...flc });
    const runtime = {
      formData: current.submission_data, triggerData, submissionId: CURRENT,
      submitterId: 'u1', workflowId: 'w', executionId: 'ex',
    };
    const results = {};
    for (const [name, evaluator, typed] of [
      ['backend', backend.ConditionEvaluator, backendTyped],
      ['frontend', front.ConditionEvaluator, frontTyped],
    ]) {
      const preparedConditions = await typed.prepareTypedConditions(() => f.db, ec, runtime);
      const r = evaluator.evaluateCondition({ type: 'if', condition: ec }, {
        formData: current.submission_data, userProperties: { id: 'u1' },
        systemData: { currentUserId: 'u1', submissionId: CURRENT }, preparedConditions,
      });
      assert.equal(r.success, true, `${name}: ${r.error}`);
      results[name] = r.result;
    }
    results.execute = await execute(f.db, { workflow_id: 'w', config: { enhancedCondition: ec } },
      triggerData, CURRENT, 'u1', 'w', 'ex');
    results.resume = (await resume(f.db, { config: { enhancedCondition: ec } }, {
      id: 'ex', workflow_id: 'w', trigger_data: triggerData, trigger_submission_id: CURRENT, submitter_id: 'u1',
    }, resumeTyped.evaluateFallbackCondition, resumeTyped.isTypedWorkflowCondition, resumeTyped.prepareTypedConditions)).result;
    return results;
  }

  async function check(flc, expected, options) {
    const results = await run(flc, options);
    for (const [runtime, actual] of Object.entries(results)) {
      assert.equal(actual, expected, `${runtime}: ${JSON.stringify(flc)} => ${actual}`);
      count++;
    }
  }

  try {
    const today = new Date().toISOString().slice(0, 10);
    const t = (fieldId, fieldType, operator, value = '', extra = {}) =>
      ({ fieldId, fieldType, operator, value, typed: true, timezone: 'UTC', ...extra });

    await check(t('date', 'date', '==', '2026-12-27'), true);
    await check(t('date', 'date', 'between', '2026-12-01,2026-12-31'), true);
    await check(t('date', 'date', 'not_between', '2026-12-01,2026-12-31'), false);
    await check(t('date', 'date', 'is_today'), true, { data: { date: today } });
    await check(t('date', 'date', 'is_current_month'), true, { data: { date: today } });
    await check(t('date', 'date', 'is_current_year'), true, { data: { date: today } });
    for (const operator of ['last_n_days', 'next_n_days', 'last_weeks', 'next_weeks', 'last_months', 'next_months', 'last_years', 'next_years']) {
      await check(t('date', 'date', operator, '2'), true, { data: { date: today } });
    }
    await check(t('owner', 'user-picker', 'is_current_user'), true);
    await check(t('owner', 'user-picker', 'user_in_group', 'g1'), true);
    await check(t('owner', 'user-picker', 'user_not_in_group', 'g2'), true);
    await check(t('team', 'group-picker', 'in_current_user_groups'), true, { data: { team: 'g1' } });
    await check(t('team', 'group-picker', 'group_contains_user', 'u2'), true, { data: { team: 'g1' } });
    await check(t('access', 'submission-access', 'in_current_user_groups'), true, { data: { access: { users: [], groups: ['g1'] } } });
    await check(t('owner', 'user-picker', 'is_record_submitter'), true);
    await check(t('links', 'cross-reference', 'contains_any', 'TAR-1'), true);
    await check(t('files', 'file', 'file_extension', 'pdf'), true, { data: { files: [{ name: 'a.pdf' }] } });
    await check(t('flag', 'toggle-switch', 'is_false'), true, { data: { flag: false } });
    await check(t('empty', 'multi-select', 'not_exists'), true);
    await check(t('empty', 'multi-select', 'count_equals', '0'), true);

    // Linked target compared with the workflow's current record.
    await check(t('text', 'text', '==', '', {
      source: 'linkedRecords', crossRefFieldId: 'links', linkedFormId: 'target',
      valueType: 'field', compareField: { fieldId: 'text', source: 'current' },
    }), true);
    await check(t('date', 'date', 'between', '', {
      source: 'linkedRecords', crossRefFieldId: 'links', linkedFormId: 'target',
      valueType: 'field',
      compareField: { fieldId: 'start', source: 'current' },
      compareFieldTo: { fieldId: 'end', source: 'current' },
    }), true);
    await check(t('links', 'cross-reference', 'contains_any', '', {
      source: 'linkedRecords', crossRefFieldId: 'links', linkedFormId: 'target',
      valueType: 'field', compareField: { fieldId: '__ref', source: 'current' },
    }), true);
    await check(t('owner', 'user-picker', 'is_record_submitter', '', {
      source: 'linkedRecords', crossRefFieldId: 'links', linkedFormId: 'target',
    }), true);

    // Overriding the form finds forward and reverse links, excluding unrelated records.
    await check(t('number', 'number', '==', '8', { formId: 'target' }), true);
    await check(t('number', 'number', '==', '99', { formId: 'target' }), false);
    await check(t('text', 'text', '==', '', {
      formId: 'target', quantifier: 'ALL', valueType: 'field',
      compareField: { fieldId: 'text', source: 'current' },
    }), false);
    await check(t('number', 'number', '==', '', {
      source: 'linkedRecords', crossRefFieldId: 'links', linkedFormId: 'target',
      valueType: 'field', compareField: { fieldId: 'number', source: 'target' },
    }), true);
    await check(t('text', 'text', '!=', '', {
      valueType: 'field', compareField: { fieldId: 'missing', source: 'current' },
    }), false);

    // Existing saved conditions retain legacy behavior.
    await check({ fieldId: 'text', fieldType: 'text', operator: '==', value: 'same' }, true);
    await check({ fieldId: 'text', fieldType: 'text', operator: 'contains', value: 'am' }, true);
    await check({ fieldId: 'date', fieldType: 'date', operator: 'after', value: '2026-12-01' }, true);
    await check({ fieldId: 'date', fieldType: 'date', operator: 'is_today', value: '' }, true, { data: { date: today } });
    await check({ fieldId: 'text', fieldType: 'text', operator: '==', value: { __formFieldRef: 'otherText' } },
      true, { data: { otherText: 'same' } });

    const legacy = fixture();
    assert.equal(await backendTyped.prepareTypedConditions(() => legacy.db,
      enhanced({ fieldId: 'text', operator: '==', value: 'same' }), { formData: {} }), undefined);
    assert.equal(legacy.queries(), 0);
    count++;

    const foreign = fixture();
    await assert.rejects(() => backendTyped.prepareTypedConditions(() => foreign.db,
      enhanced(t('x', 'text', '==', 'a', { formId: 'foreign' })),
      { formData: {}, submissionId: CURRENT, workflowId: 'w' }), /does not belong/);
    count++;

    // Every operator offered by the UI survives normalization and is recognized by each runtime.
    const types = ['text', 'email', 'url', 'number', 'currency', 'date', 'datetime', 'time', 'select',
      'multi-select', 'toggle-switch', 'checkbox', 'user-picker', 'group-picker', 'submission-access',
      'cross-reference', 'file', 'signature', 'matrix-grid'];
    for (const type of types) {
      const operators = ui.getOperatorsForFieldType(type);
      assert.equal(new Set(operators.map(o => o.value)).size, operators.length, type);
      for (const { value: operator } of operators) {
        assert.equal(ui.normalizeConditionOperator(operator), operator, `${type}: ${operator}`);
        const value = /^(last|next)_/.test(operator) && !/^is_/.test(operator) && !/_(week|month|quarter|year)$/.test(operator)
          ? '3'
          : ['between', 'not_between'].includes(operator)
            ? (type === 'date' ? '2026-12-01,2026-12-31' : type === 'datetime' ? '2026-12-01T00:00,2026-12-31T00:00' : type === 'time' ? '09:00,10:00' : '1,10')
            : type === 'date' ? '2026-12-27' : type === 'datetime' ? '2026-12-27T10:00' : type === 'time' ? '09:00' : '1';
        const normalized = ui.normalizeRelativeDateCondition(type, operator, value);
        assert.equal(normalized.operator, operator, `${type}: ${operator} changed during normalization`);
        if (['between', 'not_between'].includes(operator) || /^(last|next)_(months|years|weeks)$/.test(operator)) {
          assert.equal(String(normalized.value), String(value), `${type}: ${operator} value changed`);
        }
        const resolved = ui.resolveWorkflowConditions([{
          type: 'condition',
          config: { enhancedCondition: enhanced({ id: 'c', formId: 'source', fieldId: 'f', fieldType: type, operator, value, typed: true }) },
        }], { source: [{ id: 'f', label: 'Field', type }] }, 'source');
        assert.equal(resolved.nodes[0].config.enhancedCondition.conditions[0].fieldLevelCondition.operator, operator,
          `${type}: AI resolver changed ${operator}`);
        count += 2;
      }
    }

    // Run representative matching values for every offered operator through all runtimes.
    const samples = {
      text: ['hello', 'hello'], email: ['a@example.com', 'a@example.com'], url: ['https://example.com', 'https://example.com'],
      number: [5, '5'], date: [today, today], datetime: [today + 'T10:00', today + 'T10:00'],
      time: ['10:00', '10:00'], select: ['a', 'a'], 'multi-select': [['a'], 'a'],
      'toggle-switch': [true, 'true'], 'user-picker': ['u1', 'u1'], 'group-picker': ['g1', 'g1'],
      'submission-access': [{ users: ['u1'], groups: ['g1'] }, 'u1'],
      'cross-reference': [['SRC-1'], 'SRC-1'], file: [[{ name: 'a.pdf' }], 'a.pdf'],
    };
    for (const [type, [actual, expectedValue]] of Object.entries(samples)) {
      for (const { value: operator } of ui.getOperatorsForFieldType(type)) {
        let value = expectedValue;
        let expected = true;
        if (['!=', 'not_contains', 'not_in', 'contains_none', 'not_exists', 'is_false',
          'is_not_current_user', 'user_not_in_group', 'not_in_current_user_groups',
          'is_not_current_record', 'not_between'].includes(operator)) expected = false;
        if (operator === 'not_exists') expected = false;
        if (['>', '<', 'after', 'before'].includes(operator)) expected = false;
        if (type === 'submission-access' && ['==', '!='].includes(operator)) value = 'u1,g1';
        if (['between', 'not_between'].includes(operator)) value = `${expectedValue},${expectedValue}`;
        if (['last_n_days', 'next_n_days', 'last_weeks', 'next_weeks', 'last_months', 'next_months', 'last_years', 'next_years'].includes(operator)) value = '2';
        if (operator === 'more_than_days_ago') { value = '2'; expected = false; }
        if (['is_yesterday', 'is_tomorrow', 'is_last_week', 'is_next_week', 'is_last_month', 'is_next_month',
          'last_quarter', 'next_quarter', 'is_last_year', 'next_year', 'in_past', 'in_future'].includes(operator)) expected = false;
        if (operator.startsWith('count_')) {
          value = operator === 'count_less_than' ? '3' : operator === 'count_greater_than' ? '0' : String(type === 'submission-access' ? 2 : 1);
        }
        if (operator === 'user_in_group' || operator === 'user_not_in_group') value = 'g1';
        if (operator === 'group_contains_user') value = 'u1';
        if (operator === 'file_extension') value = 'pdf';
        if (operator === 'email_domain' || operator === 'url_domain') value = 'example.com';
        await check(t('sample', type, operator, value), expected, { data: { sample: actual } });
      }
    }

    const saved = ui.getOperatorsForSavedCondition('user-picker', 'contains');
    assert(saved.some(o => o.value === 'contains'));
    count++;

    const comparison = ui.resolveWorkflowConditions([{
      type: 'condition',
      config: {
        enhancedCondition: enhanced({
          id: 'c', formId: 'source', fieldId: 'f', fieldType: 'date', operator: '==', value: '',
          typed: true, valueType: 'field', compareField: { fieldId: 'g', source: 'current' }, timezone: 'UTC',
        }),
      },
    }], { source: [{ id: 'f', label: 'Field', type: 'date' }] }, 'source');
    const savedComparison = comparison.nodes[0].config.enhancedCondition.conditions[0].fieldLevelCondition;
    assert.deepEqual(savedComparison.compareField, { fieldId: 'g', source: 'current' });
    assert.equal(savedComparison.typed, true);
    count++;

    for (const [value, operator] of [['last 3 months', 'last_months'], ['next 2 years', 'next_years'], ['next year', 'next_year']]) {
      assert.equal(ui.normalizeRelativeDateCondition('date', '==', value).operator, operator);
      count++;
    }
  } finally {
    console.log = originalLog;
  }
  console.log(`Passed ${count} typed workflow condition checks.`);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
