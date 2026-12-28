import { backend } from '@/services/api';
import { ensureSystemStatusField } from '@/lib/systemStatusField';
import { copyName } from '@/lib/copyName';

function message(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return fallback;
}

function isSystemField(customConfig: unknown): boolean {
  if (!customConfig) return false;
  if (typeof customConfig === 'string') {
    try {
      return Boolean(JSON.parse(customConfig)?.isSystemField);
    } catch {
      return false;
    }
  }
  return Boolean((customConfig as { isSystemField?: boolean }).isSystemField);
}

/** Copies a form and its fields. The system Status field is recreated on the new form. */
export async function duplicateFormRecord(input: {
  formId: string;
  name: string;
  projectId: string;
  organizationId: string;
  createdBy: string;
}): Promise<{ id: string; name: string }> {
  const { data: source, error: sourceError } = await backend
    .from('forms')
    .select('*')
    .eq('id', input.formId)
    .single();
  if (sourceError || !source) throw new Error(message(sourceError, 'Could not load the form to duplicate.'));

  const { data: created, error: insertError } = await backend
    .from('forms')
    .insert({
      name: input.name,
      description: source.description,
      organization_id: input.organizationId,
      project_id: input.projectId,
      status: source.status === 'inactive' ? 'inactive' : 'draft',
      permissions: source.permissions,
      created_by: input.createdBy,
      is_public: source.is_public || false,
      share_settings: source.share_settings,
      field_rules: source.field_rules,
      form_rules: source.form_rules,
      layout: source.layout,
      pages: source.pages,
    })
    .select('id, name')
    .single();
  if (insertError || !created) throw new Error(message(insertError, 'Could not duplicate the form.'));

  const { data: fields, error: fieldsError } = await backend
    .from('form_fields')
    .select('*')
    .eq('form_id', input.formId)
    .order('field_order', { ascending: true });
  if (fieldsError) throw new Error(message(fieldsError, 'Could not copy the form fields.'));

  const copies = (fields || [])
    .filter((field) => !isSystemField(field.custom_config))
    .map((field) => ({
      form_id: created.id,
      field_type: field.field_type,
      label: field.label,
      placeholder: field.placeholder || '',
      required: field.required || false,
      default_value: field.default_value || '',
      options: field.options,
      validation: field.validation,
      permissions: field.permissions,
      triggers: field.triggers,
      is_visible: field.is_visible !== false,
      is_enabled: field.is_enabled !== false,
      current_value: field.current_value || '',
      tooltip: field.tooltip || '',
      error_message: field.error_message || '',
      field_order: field.field_order || 0,
      custom_config: field.custom_config,
    }));

  if (copies.length > 0) {
    const { error: copyError } = await backend.from('form_fields').insert(copies);
    if (copyError) throw new Error(message(copyError, 'Could not copy the form fields.'));
  }

  try {
    await ensureSystemStatusField(backend, created.id);
  } catch (statusError) {
    console.error('Failed to create the system Status field on the duplicated form:', statusError);
  }

  return { id: created.id, name: created.name };
}

/** Copies a solution and duplicates each form that belongs to it. */
export async function duplicateSolutionRecord(input: {
  solutionId: string;
  organizationId: string;
  projectId: string;
  createdBy: string;
  existingNames: string[];
}): Promise<{ id: string; name: string }> {
  const { data: source, error: sourceError } = await backend
    .from('solutions')
    .select('*')
    .eq('id', input.solutionId)
    .single();
  if (sourceError || !source) throw new Error(message(sourceError, 'Could not load the solution to duplicate.'));

  const name = copyName(source.name, input.existingNames);
  const { data: created, error: insertError } = await backend
    .from('solutions')
    .insert({
      organization_id: input.organizationId,
      project_id: input.projectId,
      name,
      description: source.description,
      color: source.color,
      status: source.status === 'inactive' ? 'inactive' : 'active',
    })
    .select('id, name')
    .single();
  if (insertError || !created) throw new Error(message(insertError, 'Could not duplicate the solution.'));

  const { data: links, error: linksError } = await backend
    .from('solution_forms')
    .select('form_id')
    .eq('solution_id', input.solutionId);
  if (linksError) throw new Error(message(linksError, 'Could not load the forms in this solution.'));

  for (const link of links || []) {
    const { data: form } = await backend.from('forms').select('name').eq('id', link.form_id).maybeSingle();
    if (!form) continue;
    const copied = await duplicateFormRecord({
      formId: link.form_id,
      name: copyName(form.name, []),
      projectId: input.projectId,
      organizationId: input.organizationId,
      createdBy: input.createdBy,
    });
    const { error: linkError } = await backend
      .from('solution_forms')
      .insert({ solution_id: created.id, form_id: copied.id });
    if (linkError) throw new Error(message(linkError, 'Could not add the duplicated form to the new solution.'));
  }

  return created;
}

/** Copies a project, its solutions, and its forms. */
export async function duplicateProjectRecord(input: {
  projectId: string;
  organizationId: string;
  createdBy: string;
}): Promise<{ id: string; name: string }> {
  const { data: source, error: sourceError } = await backend
    .from('projects')
    .select('*')
    .eq('id', input.projectId)
    .single();
  if (sourceError || !source) throw new Error(message(sourceError, 'Could not load the project to duplicate.'));

  const { data: created, error: insertError } = await backend
    .from('projects')
    .insert({
      name: copyName(source.name, []),
      description: source.description,
      organization_id: input.organizationId,
      created_by: input.createdBy,
      status: source.status === 'inactive' ? 'inactive' : 'active',
    })
    .select('id, name')
    .single();
  if (insertError || !created) throw new Error(message(insertError, 'Could not duplicate the project.'));

  const { data: solutions, error: solutionsError } = await backend
    .from('solutions')
    .select('*')
    .eq('project_id', input.projectId);
  if (solutionsError) throw new Error(message(solutionsError, 'Could not load the project solutions.'));

  const solutionMap = new Map<string, string>();
  for (const solution of solutions || []) {
    const { data: copiedSolution, error: solutionError } = await backend
      .from('solutions')
      .insert({
        organization_id: input.organizationId,
        project_id: created.id,
        name: solution.name,
        description: solution.description,
        color: solution.color,
        status: solution.status === 'inactive' ? 'inactive' : 'active',
      })
      .select('id')
      .single();
    if (solutionError || !copiedSolution) {
      throw new Error(message(solutionError, 'Could not duplicate a project solution.'));
    }
    solutionMap.set(solution.id, copiedSolution.id);
  }

  const { data: forms, error: formsError } = await backend
    .from('forms')
    .select('id, name')
    .eq('project_id', input.projectId);
  if (formsError) throw new Error(message(formsError, 'Could not load the project forms.'));

  const formMap = new Map<string, string>();
  for (const form of forms || []) {
    const copied = await duplicateFormRecord({
      formId: form.id,
      name: form.name,
      projectId: created.id,
      organizationId: input.organizationId,
      createdBy: input.createdBy,
    });
    formMap.set(form.id, copied.id);
  }

  if (solutionMap.size > 0) {
    const { data: links, error: linksError } = await backend
      .from('solution_forms')
      .select('solution_id, form_id')
      .in('solution_id', [...solutionMap.keys()]);
    if (linksError) throw new Error(message(linksError, 'Could not load solution forms.'));
    const copiedLinks = (links || [])
      .map((link) => ({
        solution_id: solutionMap.get(link.solution_id),
        form_id: formMap.get(link.form_id),
      }))
      .filter((link) => link.solution_id && link.form_id);
    if (copiedLinks.length > 0) {
      const { error: linkError } = await backend.from('solution_forms').insert(copiedLinks);
      if (linkError) throw new Error(message(linkError, 'Could not place duplicated forms in their solutions.'));
    }
  }

  return created;
}
