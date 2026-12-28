/**
 * Catalog solutions are granted to organisations by copying their forms.
 *
 *   npx tsx test/entitlements/solution-grants.test.ts
 */
import assert from 'assert';
import { parseSetSolutionCatalog, parseSetSolutionGrant } from '../../src/entitlements/platform-validation';
import {
  applySolutionInstall,
  fieldInsertPayload,
  formInsertPayload,
  matchTargetForm,
  planSolutionInstall,
  uniqueSolutionName,
  type CatalogBundle,
  type InstallStore,
  type TargetSnapshot,
} from '../../src/entitlements/solution-install';

const catalog: CatalogBundle = {
  solution: {
    id: 'sol-grc',
    organization_id: 'org-vendor',
    project_id: 'proj-vendor',
    name: 'GRC',
    description: 'Governance forms',
    color: 'teal',
    is_catalog: true,
  },
  forms: [
    {
      form: {
        id: 'form-risk',
        name: 'Risk Register',
        description: null,
        status: 'active',
        layout: null,
        pages: [{ id: 'p1', title: 'Page 1', fields: ['fld-1'] }],
        field_rules: null,
        form_rules: null,
        permissions: { role: 'vendor-admin' },
        is_public: false,
        reference_id: 'grc.risk_register',
      },
      fields: [{ id: 'fld-1', form_id: 'form-risk', label: 'Risk', field_type: 'text', field_order: 0 }],
    },
    {
      form: {
        id: 'form-custom',
        name: 'Custom Intake',
        description: null,
        status: 'active',
        layout: null,
        pages: [],
        field_rules: null,
        form_rules: null,
        permissions: null,
        is_public: false,
        reference_id: null,
      },
      fields: [{ id: 'fld-2', form_id: 'form-custom', label: 'Name', field_type: 'text', field_order: 0 }],
    },
  ],
};

assert.equal(uniqueSolutionName('GRC', []), 'GRC');
assert.equal(uniqueSolutionName('GRC', ['GRC']), 'GRC (granted)');
assert.equal(uniqueSolutionName('GRC', ['GRC', 'GRC (granted)']), 'GRC (granted 2)');

const same = planSolutionInstall(catalog, {
  organizationId: 'org-vendor',
  projectId: 'proj-vendor',
  solutions: [],
  forms: [],
});
assert.equal(same.kind, 'same-project');
if (same.kind === 'same-project') assert.equal(same.installedSolutionId, 'sol-grc');

const target: TargetSnapshot = {
  organizationId: 'org-acme',
  projectId: 'proj-acme',
  solutions: [],
  forms: [],
};
const created = planSolutionInstall(catalog, target);
assert.equal(created.kind, 'create');
if (created.kind === 'create') {
  assert.equal(created.solutionName, 'GRC');
  assert.deepEqual(
    created.forms.map((step) => step.action),
    ['copy', 'copy'],
  );
}

const reuseTarget: TargetSnapshot = {
  ...target,
  forms: [{ id: 'existing-risk', name: 'Risk Register', reference_id: 'grc.risk_register' }],
};
const reuseForms = planSolutionInstall(catalog, reuseTarget);
assert.equal(reuseForms.kind, 'create');
if (reuseForms.kind === 'create') {
  assert.deepEqual(
    reuseForms.forms.map((step) => step.action),
    ['reuse', 'copy'],
  );
}

const reusedPlan = planSolutionInstall(catalog, {
  ...target,
  solutions: [{ id: 'installed-grc', name: 'GRC', catalog_solution_id: 'sol-grc' }],
});
assert.equal(reusedPlan.kind, 'reuse-install');

assert.equal(matchTargetForm(catalog.forms[0].form, reuseTarget.forms)?.id, 'existing-risk');
assert.equal(matchTargetForm(catalog.forms[1].form, reuseTarget.forms), undefined);

const payload = formInsertPayload(catalog.forms[0].form, 'org-acme', 'proj-acme', 'actor-1');
assert.equal(payload.organization_id, 'org-acme');
assert.deepEqual(payload.permissions, {});
assert.equal(payload.reference_id, 'grc.risk_register');
assert.ok(!('id' in fieldInsertPayload(catalog.forms[0].fields[0], 'new-form')));
assert.equal(fieldInsertPayload(catalog.forms[0].fields[0], 'new-form').form_id, 'new-form');

function memoryStore(): InstallStore & { solutions: any[]; forms: any[]; fields: any[]; links: any[] } {
  const state = { solutions: [] as any[], forms: [] as any[], fields: [] as any[], links: [] as any[], n: 0 };
  return {
    get solutions() { return state.solutions; },
    get forms() { return state.forms; },
    get fields() { return state.fields; },
    get links() { return state.links; },
    async insertSolution(row) {
      const id = `sol-${++state.n}`;
      state.solutions.push({ id, ...row });
      return { id };
    },
    async insertForm(row) {
      const id = `form-${++state.n}`;
      state.forms.push({ id, ...row });
      return { id };
    },
    async insertField(row) {
      const id = `fld-${++state.n}`;
      state.fields.push({ id, ...row });
      return { id };
    },
    async updateFormPages(formId, pages) {
      const form = state.forms.find((row) => row.id === formId);
      if (form) form.pages = pages;
    },
    async upsertSolutionForm(solutionId, formId) {
      state.links = state.links.filter((link) => link.form_id !== formId);
      state.links.push({ solution_id: solutionId, form_id: formId });
    },
  };
}

async function runInstall() {
  const store = memoryStore();
  const result = await applySolutionInstall(store, created, catalog, target, 'actor-1');
  assert.equal(store.solutions.length, 1);
  assert.equal(store.solutions[0].catalog_solution_id, 'sol-grc');
  assert.equal(result.formsCopied, 2);
  assert.equal(result.formsReused, 0);
  assert.equal(store.links.length, 2);
  const copied = store.forms[0];
  assert.deepEqual(copied.permissions, {});
  assert.equal(copied.created_by, 'actor-1');
  assert.ok(Array.isArray(copied.pages));
  assert.equal(copied.pages[0]?.fields?.length, 1);
  assert.notEqual(copied.pages[0].fields[0], 'fld-1');

const reuseStore = memoryStore();
  const reused = await applySolutionInstall(reuseStore, reuseForms, catalog, reuseTarget, 'actor-1');
  assert.equal(reused.formsCopied, 1);
  assert.equal(reused.formsReused, 1);
  assert.ok(reuseStore.links.some((link) => link.form_id === 'existing-risk'));
}

const grant = parseSetSolutionGrant({ source: 'manual', status: 'active', reason: 'Pilot for Acme', projectId: '00000000-0000-4000-8000-000000000001' });
assert.equal(grant.source, 'manual');
assert.equal(grant.projectId, '00000000-0000-4000-8000-000000000001');
assert.throws(() => parseSetSolutionGrant({ reason: 'no' }), /reason/i);
assert.throws(() => parseSetSolutionCatalog({ isCatalog: true, reason: '' }), /reason/i);
assert.deepEqual(parseSetSolutionCatalog({ isCatalog: false, reason: 'No longer offered' }), {
  isCatalog: false,
  reason: 'No longer offered',
});

runInstall()
  .then(() => console.log('solution grant tests passed'))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
