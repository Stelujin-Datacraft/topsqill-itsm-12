import { remapPageFieldIds } from '../promotion/engines/form-deep-merge';

export interface CatalogSolutionRow {
  id: string;
  organization_id: string;
  project_id: string;
  name: string;
  description: string | null;
  color: string;
  is_catalog?: boolean;
  catalog_solution_id?: string | null;
}

export interface CatalogFormRow {
  id: string;
  name: string;
  description: string | null;
  status: string;
  layout: unknown;
  pages: unknown;
  field_rules: unknown;
  form_rules: unknown;
  permissions: unknown;
  is_public: boolean | null;
  reference_id: string | null;
  share_settings?: unknown;
}

export interface CatalogFieldRow extends Record<string, unknown> {
  id: string;
  form_id: string;
}

export interface TargetSolutionRow {
  id: string;
  name: string;
  catalog_solution_id: string | null;
}

export interface TargetFormRow {
  id: string;
  name: string;
  reference_id: string | null;
}

export interface CatalogBundle {
  solution: CatalogSolutionRow;
  forms: Array<{ form: CatalogFormRow; fields: CatalogFieldRow[] }>;
}

export interface TargetSnapshot {
  organizationId: string;
  projectId: string;
  solutions: TargetSolutionRow[];
  forms: TargetFormRow[];
}

export type PlannedForm =
  | { action: 'reuse'; sourceFormId: string; targetFormId: string }
  | { action: 'copy'; sourceFormId: string };

export type InstallPlan =
  | { kind: 'same-project'; installedSolutionId: string; formsCopied: 0; formsReused: number }
  | { kind: 'reuse-install'; installedSolutionId: string; forms: PlannedForm[] }
  | { kind: 'create'; solutionName: string; color: string; description: string | null; forms: PlannedForm[] };

const FIELD_SKIP = new Set(['id', 'form_id', 'created_at', 'updated_at', 'current_value']);

export function uniqueSolutionName(desired: string, taken: Iterable<string>): string {
  const existing = new Set([...taken].map((name) => name.trim().toLowerCase()).filter(Boolean));
  const base = desired.trim() || 'Solution';
  if (!existing.has(base.toLowerCase())) return base;
  if (!existing.has(`${base} (granted)`.toLowerCase())) return `${base} (granted)`;
  for (let n = 2; n < 100; n++) {
    const name = `${base} (granted ${n})`;
    if (!existing.has(name.toLowerCase())) return name;
  }
  return `${base} (${Date.now().toString(36)})`;
}

export function matchTargetForm(catalog: CatalogFormRow, targetForms: TargetFormRow[]): TargetFormRow | undefined {
  const referenceId = catalog.reference_id?.trim();
  if (referenceId) return targetForms.find((form) => form.reference_id === referenceId);
  return undefined;
}

export function planFormActions(bundle: CatalogBundle, targetForms: TargetFormRow[]): PlannedForm[] {
  return bundle.forms.map(({ form }) => {
    const existing = matchTargetForm(form, targetForms);
    return existing
      ? { action: 'reuse' as const, sourceFormId: form.id, targetFormId: existing.id }
      : { action: 'copy' as const, sourceFormId: form.id };
  });
}

export function planSolutionInstall(bundle: CatalogBundle, target: TargetSnapshot): InstallPlan {
  const catalog = bundle.solution;
  if (catalog.organization_id === target.organizationId && catalog.project_id === target.projectId) {
    return { kind: 'same-project', installedSolutionId: catalog.id, formsCopied: 0, formsReused: bundle.forms.length };
  }

  const existing = target.solutions.find((solution) => solution.catalog_solution_id === catalog.id);
  const forms = planFormActions(bundle, target.forms);
  if (existing) return { kind: 'reuse-install', installedSolutionId: existing.id, forms };

  return {
    kind: 'create',
    solutionName: uniqueSolutionName(catalog.name, target.solutions.map((solution) => solution.name)),
    color: catalog.color || 'teal',
    description: catalog.description,
    forms,
  };
}

export function fieldInsertPayload(field: CatalogFieldRow, formId: string): Record<string, unknown> {
  const payload: Record<string, unknown> = { form_id: formId };
  for (const [key, value] of Object.entries(field)) {
    if (FIELD_SKIP.has(key)) continue;
    payload[key] = value;
  }
  return payload;
}

export function formInsertPayload(
  form: CatalogFormRow,
  organizationId: string,
  projectId: string,
  actorId: string,
): Record<string, unknown> {
  return {
    name: form.name,
    description: form.description,
    status: form.status || 'active',
    layout: form.layout,
    pages: [],
    field_rules: form.field_rules,
    form_rules: form.form_rules,
    permissions: {},
    share_settings: {},
    is_public: form.is_public ?? false,
    reference_id: form.reference_id,
    project_id: projectId,
    organization_id: organizationId,
    created_by: actorId,
  };
}

export interface InstallStore {
  insertSolution(row: {
    organization_id: string;
    project_id: string;
    name: string;
    description: string | null;
    color: string;
    catalog_solution_id: string;
    created_by: string;
  }): Promise<{ id: string }>;
  insertForm(row: Record<string, unknown>): Promise<{ id: string }>;
  insertField(row: Record<string, unknown>): Promise<{ id: string }>;
  updateFormPages(formId: string, pages: unknown): Promise<void>;
  upsertSolutionForm(solutionId: string, formId: string): Promise<void>;
}

export interface InstallResult {
  installedSolutionId: string;
  formsCopied: number;
  formsReused: number;
}

export async function applySolutionInstall(
  store: InstallStore,
  plan: InstallPlan,
  bundle: CatalogBundle,
  target: TargetSnapshot,
  actorId: string,
): Promise<InstallResult> {
  const formById = new Map(bundle.forms.map((entry) => [entry.form.id, entry]));
  let installedSolutionId: string;
  if (plan.kind === 'same-project') {
    return { installedSolutionId: plan.installedSolutionId, formsCopied: 0, formsReused: plan.formsReused };
  }
  if (plan.kind === 'reuse-install') {
    installedSolutionId = plan.installedSolutionId;
  } else {
    const created = await store.insertSolution({
      organization_id: target.organizationId,
      project_id: target.projectId,
      name: plan.solutionName,
      description: plan.description,
      color: plan.color,
      catalog_solution_id: bundle.solution.id,
      created_by: actorId,
    });
    installedSolutionId = created.id;
  }

  let formsCopied = 0;
  let formsReused = 0;
  for (const step of plan.forms) {
    const entry = formById.get(step.sourceFormId);
    if (!entry) continue;
    let formId: string;
    if (step.action === 'reuse') {
      formId = step.targetFormId;
      formsReused += 1;
    } else {
      const inserted = await store.insertForm(
        formInsertPayload(entry.form, target.organizationId, target.projectId, actorId),
      );
      formId = inserted.id;
      const idMap = new Map<string, string>();
      for (const field of entry.fields) {
        const created = await store.insertField(fieldInsertPayload(field, formId));
        idMap.set(field.id, created.id);
      }
      await store.updateFormPages(formId, remapPageFieldIds(entry.form.pages, idMap));
      formsCopied += 1;
    }
    await store.upsertSolutionForm(installedSolutionId, formId);
  }

  return { installedSolutionId, formsCopied, formsReused };
}
