import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { resolveActor, scopeForms } from '../engines/form-api.engine';
import type { FormApiCaller } from './form-api.guard';

@Injectable()
export class FormApiService {
  async listForms(caller: FormApiCaller, opts?: { projectId?: string; status?: string; limit?: number }) {
    const supabase = caller.db;
    const limit = Math.min(500, Math.max(1, opts?.limit || 200));
    let query = scopeForms(
      supabase
        .from('forms')
        .select('id, name, description, reference_id, status, project_id, organization_id, updated_at'),
      caller,
    )
      .order('updated_at', { ascending: false })
      .limit(limit);
    if (opts?.projectId) query = query.eq('project_id', opts.projectId);
    if (opts?.status) query = query.eq('status', opts.status);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return { data: data || [] };
  }

  async getForm(caller: FormApiCaller, formId: string) {
    const supabase = caller.db;
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let row: any = null;
    if (uuidRegex.test(formId)) {
      const { data, error } = await scopeForms(
        supabase.from('forms').select('*').eq('id', formId),
        caller,
      ).maybeSingle();
      if (error) throw new Error(error.message);
      row = data;
    }
    if (!row) {
      const { data, error } = await scopeForms(
        supabase.from('forms').select('*').eq('reference_id', formId),
        caller,
      ).maybeSingle();
      if (error) throw new Error(error.message);
      row = data;
    }
    if (!row) throw new NotFoundException('Form not found');
    return { data: row };
  }

  async getFormFields(caller: FormApiCaller, formId: string) {
    const form = await this.getForm(caller, formId);
    const resolvedId = form.data.id;
    const supabase = caller.db;
    const { data, error } = await supabase
      .from('form_fields')
      .select('id, label, field_type, required, options, custom_config, field_order, form_id')
      .eq('form_id', resolvedId)
      .order('field_order', { ascending: true })
      .limit(500);
    if (error) throw new Error(error.message);
    // Normalize to Integration Studio schema shape
    const fields = (data || []).map((f: any) => {
      const rawChoices = f.options;
      let choices: Array<{ label: string; value: string }> | undefined;
      if (Array.isArray(rawChoices)) {
        choices = rawChoices.map((c: any) => {
          if (c == null) return { label: '', value: '' };
          if (typeof c === 'string' || typeof c === 'number' || typeof c === 'boolean') {
            return { label: String(c), value: String(c) };
          }
          return {
            label: String(c.label ?? c.name ?? c.value ?? ''),
            value: String(c.value ?? c.id ?? c.label ?? c.name ?? ''),
          };
        }).filter((c: { label: string; value: string }) => c.label || c.value);
      } else if (rawChoices && typeof rawChoices === 'object' && Array.isArray(rawChoices.choices)) {
        choices = rawChoices.choices.map((c: any) => ({
          label: String(typeof c === 'object' ? (c.label ?? c.value ?? '') : c),
          value: String(typeof c === 'object' ? (c.value ?? c.label ?? '') : c),
        }));
      }
      return {
        id: f.id,
        name: f.label || f.id,
        label: f.label || f.id,
        type: f.field_type || 'text',
        required: Boolean(f.required),
        choices,
        field_order: f.field_order,
      };
    });
    return { data: fields };
  }

  async createRecord(caller: FormApiCaller, formId: string, body: Record<string, unknown>) {
    const form = await this.getForm(caller, formId);
    const resolvedId = form.data.id;
    const supabase = caller.db;
    let payload = (body as any)?.data && typeof (body as any).data === 'object'
      ? { ...(body as any).data }
      : { ...(body || {}) };
    // Drop envelope keys if caller posted the whole body as data
    delete (payload as any).useLabels;
    delete (payload as any).validate;
    delete (payload as any).data;
    delete (payload as any).approval_status;
    delete (payload as any).submitted_by;

    // Integration Studio sends label/name keys — map to field IDs (same shape Form Builder stores)
    const useLabels = Boolean((body as any)?.useLabels) || Object.keys(payload).some(
      (k) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k),
    );
    if (useLabels && Object.keys(payload).length) {
      const { data: fields, error: fieldsError } = await supabase
        .from('form_fields')
        .select('id, label')
        .eq('form_id', resolvedId);
      if (fieldsError) throw new Error(`Failed to load form fields: ${fieldsError.message}`);
      const byLabel = new Map<string, string>();
      for (const f of fields || []) {
        byLabel.set(String(f.label || '').toLowerCase(), f.id);
        byLabel.set(String(f.id), f.id);
      }
      const mapped: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(payload)) {
        const fieldId = byLabel.get(key.toLowerCase()) || byLabel.get(key) || key;
        mapped[fieldId] = value;
      }
      payload = mapped;
    }

    const submitter = await resolveActor(caller, (body as any)?.submitted_by);
    if (submitter.error) throw new BadRequestException(submitter.error);

    // Match Form Builder insert shape (no approval_status required)
    const { data, error } = await supabase
      .from('form_submissions')
      .insert({
        form_id: resolvedId,
        submission_data: payload,
        submitted_by: submitter.id,
        submitted_at: new Date().toISOString(),
      })
      .select()
      .single();
    if (error) {
      if (error.code === '42501') throw new ForbiddenException('You do not have permission to add records to this form');
      throw new Error(`form_submissions insert failed: ${error.message}`);
    }
    return { data };
  }
}
