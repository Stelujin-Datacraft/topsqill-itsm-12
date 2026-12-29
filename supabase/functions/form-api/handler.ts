// @ts-nocheck
/**
 * Form API: who may call it, and its routes.
 *
 * supabase/functions/form-api/handler.ts is a byte-for-byte copy of this file, so
 * it must not import anything or use Node-only APIs. After a change, run
 * `npm run sync:form-api` in backend/.
 *
 * Every route except health needs a caller:
 *   - a signed-in user (Authorization: Bearer <session token>) works through their
 *     own database client, so the same row-level rules as the app apply;
 *   - an API key (x-api-key, or Authorization: Bearer tsk_...) works with the
 *     permissions, project and IP list set on the key.
 * Both only ever reach forms of the caller's own organization.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-api-key, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};

// Response helpers
const jsonResponse = (data: any, status = 200) => {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
};

export const errorResponse = (code: string, message: string, status = 400) => {
  return jsonResponse({ success: false, error: { code, message } }, status);
};

const successResponse = (data: any, meta?: any) => {
  return jsonResponse({ success: true, data, ...(meta && { meta }) });
};

const denied = (status: number, code: string, message: string) => ({ ok: false, status, code, message });

/** Path segments after the /form-api mount point, whichever prefix the host uses. */
export function formApiSegments(pathname: string): string[] {
  return pathname
    .replace(/^(\/api|\/functions\/v1)?\/form-api(?=\/|$)/i, '')
    .split('/')
    .filter(Boolean);
}

export function isFormApiHealth(method: string, segments: string[]): boolean {
  return method === 'GET'
    && (segments.length === 0
      || (segments.length === 1 && ['health', 'ping'].includes(segments[0].toLowerCase())));
}

/** The API key permission a route needs, using the same names as the Public API. */
export function formApiPermission(method: string, segments: string[]): { resource: string; action: string } {
  const verb = method.toUpperCase();
  const isRecords = (segments[2] || '').toLowerCase() === 'records';
  if (!isRecords) return { resource: 'forms', action: 'read' };
  if (verb === 'GET' || verb === 'HEAD') return { resource: 'submissions', action: 'read' };
  if (verb === 'DELETE') return { resource: 'submissions', action: 'delete' };
  if (verb === 'POST') return { resource: 'submissions', action: 'create' };
  return { resource: 'submissions', action: 'update' };
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Identify the caller and check they may use this route.
 *
 * request: { method, segments, authorization, apiKey, clientIp }
 * deps:    { serviceClient, getUser(authorization), getUserClient(authorization) }
 */
export async function authorizeFormApi(request: any, deps: any): Promise<any> {
  const bearer = /^Bearer\s+(.+)$/i.exec(String(request.authorization || '').trim())?.[1]?.trim() || '';
  const apiKey = String(request.apiKey || '').trim() || (bearer.startsWith('tsk_') ? bearer : '');

  if (apiKey) {
    const { data, error } = await deps.serviceClient.rpc('validate_api_key', {
      key_hash_param: await sha256Hex(apiKey),
    });
    if (error) return denied(503, 'AUTH_UNAVAILABLE', 'Could not check the API key. Try again.');
    const key = data?.[0];
    if (!key?.organization_id) return denied(401, 'INVALID_API_KEY', 'Invalid or expired API key');

    const caller = {
      kind: 'api_key',
      db: deps.serviceClient,
      apiKeyId: key.api_key_id,
      organizationId: key.organization_id,
      projectId: key.project_id || null,
      userId: null,
    };
    if (key.allowed_ips?.length && !key.allowed_ips.includes(request.clientIp)) {
      return { ...denied(403, 'IP_NOT_ALLOWED', 'This API key cannot be used from this address'), caller };
    }
    const { resource, action } = formApiPermission(request.method, request.segments);
    const granted = key.permissions?.[resource];
    if (!(Array.isArray(granted) ? granted.includes(action) : granted?.[action] === true)) {
      return { ...denied(403, 'PERMISSION_DENIED', `This API key does not have the ${resource}.${action} permission`), caller };
    }
    return { ok: true, caller };
  }

  if (!bearer) {
    return denied(401, 'AUTH_REQUIRED', 'Sign in, or send an API key in the x-api-key header');
  }
  const user = await deps.getUser(`Bearer ${bearer}`);
  if (!user?.id) return denied(401, 'INVALID_TOKEN', 'Your session is not valid. Sign in again.');
  const { data: profile, error: profileError } = await deps.serviceClient
    .from('user_profiles')
    .select('organization_id')
    .eq('id', user.id)
    .maybeSingle();
  if (profileError) return denied(503, 'AUTH_UNAVAILABLE', 'Could not check your account. Try again.');
  if (!profile?.organization_id) {
    return denied(403, 'NO_ORGANIZATION', 'Your account is not linked to an organization');
  }
  return {
    ok: true,
    caller: {
      kind: 'user',
      db: deps.getUserClient(`Bearer ${bearer}`),
      apiKeyId: null,
      organizationId: profile.organization_id,
      projectId: null,
      userId: user.id,
    },
  };
}

/** Limit a query on `forms` to what the caller may reach. */
export function scopeForms(query: any, caller: any): any {
  const scoped = query.eq('organization_id', caller.organizationId);
  return caller.projectId ? scoped.eq('project_id', caller.projectId) : scoped;
}

/**
 * The user to store as submitter or approver. A signed-in user is always
 * themselves; an API key may only name someone in its own organization.
 */
export async function resolveActor(caller: any, requested: unknown): Promise<{ id: string | null; error?: string }> {
  if (caller.kind === 'user') return { id: caller.userId };
  if (requested === undefined || requested === null || requested === '') return { id: null };
  if (UUID.test(String(requested))) {
    const { data } = await caller.db
      .from('user_profiles')
      .select('id')
      .eq('id', requested)
      .eq('organization_id', caller.organizationId)
      .maybeSingle();
    if (data?.id) return { id: data.id };
  }
  return { id: null, error: 'submitted_by and approved_by must be the ID of a user in your organization' };
}

/** Record an API key call, as the Public API does. Request bodies are left out because they hold record data. */
export async function logFormApiRequest(serviceClient: any, caller: any, entry: any): Promise<void> {
  if (caller?.kind !== 'api_key') return;
  await serviceClient.rpc('log_api_request', {
    p_api_key_id: caller.apiKeyId,
    p_organization_id: caller.organizationId,
    p_endpoint: entry.endpoint,
    p_method: entry.method,
    p_request_body: null,
    p_response_status: entry.status,
    p_response_time_ms: entry.durationMs,
    p_ip_address: entry.clientIp || null,
    p_user_agent: entry.userAgent || null,
    p_error_message: entry.error || null,
  });
}

const databaseError = (code: string, error: any) => (
  error.code === '42501'
    ? errorResponse('PERMISSION_DENIED', 'You do not have permission to do this', 403)
    : errorResponse(code, error.message, 500)
);

const notPermitted = (action: string) => (
  errorResponse('PERMISSION_DENIED', `You do not have permission to ${action} this record`, 403)
);

// Helper: Resolve form ID from UUID or reference_id
async function resolveFormId(caller: any, formIdOrRef: string): Promise<string | null> {
  const column = UUID.test(formIdOrRef) ? 'id' : 'reference_id';
  const { data } = await scopeForms(caller.db.from('forms').select('id').eq(column, formIdOrRef), caller).maybeSingle();
  return data?.id || null;
}

// Helper: Resolve record ID from UUID or submission_ref_id, within one form
async function resolveRecordId(supabase: any, formId: string, recordIdOrRef: string): Promise<string | null> {
  const column = UUID.test(recordIdOrRef) ? 'id' : 'submission_ref_id';
  const { data } = await supabase
    .from('form_submissions')
    .select('id')
    .eq('form_id', formId)
    .eq(column, recordIdOrRef)
    .maybeSingle();
  return data?.id || null;
}

// Helper: Get form fields and create label-to-ID mapping
async function getFieldMapping(supabase: any, formId: string): Promise<Map<string, { id: string; type: string }>> {
  const { data: fields } = await supabase
    .from('form_fields')
    .select('id, label, field_type')
    .eq('form_id', formId);
  
  const mapping = new Map();
  if (fields) {
    for (const field of fields) {
      mapping.set(field.label.toLowerCase(), { id: field.id, type: field.field_type });
      mapping.set(field.id, { id: field.id, type: field.field_type });
    }
  }
  return mapping;
}

// Helper: Convert label-based data to field ID-based data
async function mapLabelsToFieldIds(supabase: any, formId: string, data: Record<string, any>): Promise<Record<string, any>> {
  const fieldMapping = await getFieldMapping(supabase, formId);
  const mappedData: Record<string, any> = {};
  
  for (const [key, value] of Object.entries(data)) {
    const fieldInfo = fieldMapping.get(key.toLowerCase()) || fieldMapping.get(key);
    if (fieldInfo) {
      mappedData[fieldInfo.id] = value;
    } else {
      // Keep original key if no mapping found (might already be an ID)
      mappedData[key] = value;
    }
  }
  
  return mappedData;
}

// Helper: Validate required fields
async function validateRequiredFields(supabase: any, formId: string, data: Record<string, any>): Promise<string[]> {
  const { data: fields } = await supabase
    .from('form_fields')
    .select('id, label, required')
    .eq('form_id', formId)
    .eq('required', true);
  
  const errors: string[] = [];
  if (fields) {
    for (const field of fields) {
      if (!(field.id in data) || data[field.id] === null || data[field.id] === '') {
        errors.push(`Field "${field.label}" is required`);
      }
    }
  }
  return errors;
}

// Helper: Parse pagination params
function parsePagination(url: URL): { page: number; limit: number; offset: number } {
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1'));
  const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '50')));
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

// Helper: Parse sort params
function parseSort(url: URL): { column: string; ascending: boolean } {
  const sort = url.searchParams.get('sort') || 'submitted_at';
  const order = url.searchParams.get('order') || 'desc';
  return { column: sort, ascending: order === 'asc' };
}

// Helper: Match a field value from the URL. Numbers and yes/no values may be stored as text or as themselves.
function filterByValue(query: any, fieldId: string, value: string): any {
  const isTyped = value === 'true' || value === 'false' || (value !== '' && String(Number(value)) === value && Number.isFinite(Number(value)));
  if (!isTyped) return query.contains('submission_data', { [fieldId]: value });
  const either = [value, JSON.parse(value)].map((v) => (
    `submission_data.cs.${JSON.stringify(JSON.stringify({ [fieldId]: v }))}`
  ));
  return query.or(either.join(','));
}

// Route handlers
async function handleGetForms(caller: any, url: URL) {
  const supabase = caller.db;
  console.log('GET /forms - Fetching all forms');
  
  const { page, limit, offset } = parsePagination(url);
  const projectId = url.searchParams.get('project_id');
  const status = url.searchParams.get('status');
  
  let query = scopeForms(
    supabase.from('forms').select('id, name, description, reference_id, status, is_public, created_at, updated_at, project_id', { count: 'exact' }),
    caller,
  );
  
  if (projectId) query = query.eq('project_id', projectId);
  if (status) query = query.eq('status', status);
  
  const { data, error, count } = await query.range(offset, offset + limit - 1).order('created_at', { ascending: false });
  
  if (error) {
    console.error('Error fetching forms:', error);
    return databaseError('FETCH_ERROR', error);
  }
  
  return successResponse(data, {
    page,
    limit,
    total: count,
    totalPages: Math.ceil((count || 0) / limit),
  });
}

async function handleGetForm(caller: any, formIdOrRef: string) {
  const supabase = caller.db;
  console.log('GET /forms/:formId - Fetching form:', formIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  const { data, error } = await supabase
    .from('forms')
    .select('*')
    .eq('id', formId)
    .single();
  
  if (error) {
    console.error('Error fetching form:', error);
    return databaseError('FETCH_ERROR', error);
  }
  
  return successResponse(data);
}

async function handleGetFormFields(caller: any, formIdOrRef: string) {
  const supabase = caller.db;
  console.log('GET /forms/:formId/fields - Fetching fields for:', formIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  const { data, error } = await supabase
    .from('form_fields')
    .select('*')
    .eq('form_id', formId)
    .order('field_order', { ascending: true });
  
  if (error) {
    console.error('Error fetching fields:', error);
    return databaseError('FETCH_ERROR', error);
  }
  
  return successResponse(data);
}

async function handleGetFormSchema(caller: any, formIdOrRef: string) {
  const supabase = caller.db;
  console.log('GET /forms/:formId/schema - Fetching schema for:', formIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  const { data: form, error: formError } = await supabase
    .from('forms')
    .select('id, name, description, reference_id, status, pages, layout')
    .eq('id', formId)
    .single();
  
  if (formError) {
    console.error('Error fetching form:', formError);
    return databaseError('FETCH_ERROR', formError);
  }
  
  const { data: fields, error: fieldsError } = await supabase
    .from('form_fields')
    .select('id, label, field_type, required, placeholder, default_value, options, validation, custom_config')
    .eq('form_id', formId)
    .order('field_order', { ascending: true });
  
  if (fieldsError) {
    console.error('Error fetching fields:', fieldsError);
    return databaseError('FETCH_ERROR', fieldsError);
  }
  
  return successResponse({
    form,
    fields,
    fieldCount: fields?.length || 0,
  });
}

async function handleGetRecords(caller: any, formIdOrRef: string, url: URL) {
  const supabase = caller.db;
  console.log('GET /forms/:formId/records - Fetching records for:', formIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  const { page, limit, offset } = parsePagination(url);
  const { column, ascending } = parseSort(url);
  
  // Build query with filters
  let query = supabase
    .from('form_submissions')
    .select('*', { count: 'exact' })
    .eq('form_id', formId);
  
  // Apply field filters (format: filter[fieldId]=value)
  for (const [key, value] of url.searchParams.entries()) {
    if (key.startsWith('filter[') && key.endsWith(']')) {
      const fieldId = key.slice(7, -1);
      query = filterByValue(query, fieldId, value);
    }
  }
  
  // Apply approval status filter
  const approvalStatus = url.searchParams.get('approval_status');
  if (approvalStatus) {
    query = query.eq('approval_status', approvalStatus);
  }
  
  // Apply date range filters
  const fromDate = url.searchParams.get('from_date');
  const toDate = url.searchParams.get('to_date');
  if (fromDate) query = query.gte('submitted_at', fromDate);
  if (toDate) query = query.lte('submitted_at', toDate);
  
  const { data, error, count } = await query
    .range(offset, offset + limit - 1)
    .order(column, { ascending });
  
  if (error) {
    console.error('Error fetching records:', error);
    return databaseError('FETCH_ERROR', error);
  }
  
  return successResponse(data, {
    page,
    limit,
    total: count,
    totalPages: Math.ceil((count || 0) / limit),
  });
}

async function handleCreateRecord(caller: any, formIdOrRef: string, body: any) {
  const supabase = caller.db;
  console.log('POST /forms/:formId/records - Creating record for:', formIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  let submissionData = body.data || body;
  
  // If useLabels flag is set — or payload keys look like labels — convert to field IDs
  const looksLikeLabels = Object.keys(submissionData || {}).some(
    (k) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k),
  );
  if (body.useLabels || looksLikeLabels) {
    submissionData = await mapLabelsToFieldIds(supabase, formId, body.data || body || {});
  }
  
  // Validate required fields if validate flag is set
  if (body.validate !== false) {
    const validationErrors = await validateRequiredFields(supabase, formId, submissionData);
    if (validationErrors.length > 0) {
      return errorResponse('VALIDATION_ERROR', validationErrors.join(', '), 400);
    }
  }
  
  const submitter = await resolveActor(caller, body.submitted_by);
  if (submitter.error) return errorResponse('INVALID_USER', submitter.error, 400);

  const { data, error } = await supabase
    .from('form_submissions')
    .insert({
      form_id: formId,
      submission_data: submissionData,
      submitted_by: submitter.id,
      approval_status: body.approval_status || 'pending',
    })
    .select()
    .single();
  
  if (error) {
    console.error('Error creating record:', error);
    return databaseError('CREATE_ERROR', error);
  }
  
  console.log('Record created successfully:', data.id);
  return successResponse(data, undefined);
}

async function handleGetRecord(caller: any, formIdOrRef: string, recordIdOrRef: string) {
  const supabase = caller.db;
  console.log('GET /forms/:formId/records/:recordId - Fetching record:', recordIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  const recordId = await resolveRecordId(supabase, formId, recordIdOrRef);
  if (!recordId) {
    return errorResponse('RECORD_NOT_FOUND', `Record "${recordIdOrRef}" not found`, 404);
  }
  
  const { data, error } = await supabase
    .from('form_submissions')
    .select('*')
    .eq('id', recordId)
    .eq('form_id', formId)
    .single();
  
  if (error) {
    console.error('Error fetching record:', error);
    return databaseError('FETCH_ERROR', error);
  }
  
  return successResponse(data);
}

async function handleUpdateRecord(caller: any, formIdOrRef: string, recordIdOrRef: string, body: any, partial = false) {
  const supabase = caller.db;
  console.log(`${partial ? 'PATCH' : 'PUT'} /forms/:formId/records/:recordId - Updating record:`, recordIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  const recordId = await resolveRecordId(supabase, formId, recordIdOrRef);
  if (!recordId) {
    return errorResponse('RECORD_NOT_FOUND', `Record "${recordIdOrRef}" not found`, 404);
  }
  
  let submissionData = body.data || body;
  
  // If useLabels flag is set, convert labels to field IDs
  if (body.useLabels) {
    submissionData = await mapLabelsToFieldIds(supabase, formId, body.data || {});
  }
  
  // For partial updates, merge with existing data
  if (partial) {
    const { data: existing } = await supabase
      .from('form_submissions')
      .select('submission_data')
      .eq('id', recordId)
      .single();
    
    if (existing) {
      submissionData = { ...existing.submission_data, ...submissionData };
    }
  }
  
  const updatePayload: any = { submission_data: submissionData };
  
  // Allow updating approval status if provided
  if (body.approval_status) updatePayload.approval_status = body.approval_status;
  if (body.approval_notes) updatePayload.approval_notes = body.approval_notes;
  if (body.approved_by) {
    const approver = await resolveActor(caller, body.approved_by);
    if (approver.error) return errorResponse('INVALID_USER', approver.error, 400);
    updatePayload.approved_by = approver.id;
  }
  
  const { data, error } = await supabase
    .from('form_submissions')
    .update(updatePayload)
    .eq('id', recordId)
    .eq('form_id', formId)
    .select()
    .maybeSingle();
  
  if (error) {
    console.error('Error updating record:', error);
    return databaseError('UPDATE_ERROR', error);
  }
  if (!data) return notPermitted('change');
  
  console.log('Record updated successfully:', data.id);
  return successResponse(data);
}

async function handleUpdateField(caller: any, formIdOrRef: string, recordIdOrRef: string, fieldIdOrLabel: string, body: any) {
  const supabase = caller.db;
  console.log('PATCH /forms/:formId/records/:recordId/fields/:fieldId - Updating field:', fieldIdOrLabel);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  const recordId = await resolveRecordId(supabase, formId, recordIdOrRef);
  if (!recordId) {
    return errorResponse('RECORD_NOT_FOUND', `Record "${recordIdOrRef}" not found`, 404);
  }
  
  // Resolve field ID from label if needed
  const fieldMapping = await getFieldMapping(supabase, formId);
  const fieldInfo = fieldMapping.get(fieldIdOrLabel.toLowerCase()) || fieldMapping.get(fieldIdOrLabel);
  const fieldId = fieldInfo?.id || fieldIdOrLabel;
  
  // Get existing submission data
  const { data: existing } = await supabase
    .from('form_submissions')
    .select('submission_data')
    .eq('id', recordId)
    .single();
  
  if (!existing) {
    return errorResponse('RECORD_NOT_FOUND', 'Record not found', 404);
  }
  
  // Update the specific field
  const updatedData = {
    ...existing.submission_data,
    [fieldId]: body.value,
  };
  
  const { data, error } = await supabase
    .from('form_submissions')
    .update({ submission_data: updatedData })
    .eq('id', recordId)
    .eq('form_id', formId)
    .select()
    .maybeSingle();
  
  if (error) {
    console.error('Error updating field:', error);
    return databaseError('UPDATE_ERROR', error);
  }
  if (!data) return notPermitted('change');
  
  console.log('Field updated successfully');
  return successResponse(data);
}

async function handleDeleteRecord(caller: any, formIdOrRef: string, recordIdOrRef: string) {
  const supabase = caller.db;
  console.log('DELETE /forms/:formId/records/:recordId - Deleting record:', recordIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  const recordId = await resolveRecordId(supabase, formId, recordIdOrRef);
  if (!recordId) {
    return errorResponse('RECORD_NOT_FOUND', `Record "${recordIdOrRef}" not found`, 404);
  }
  
  const { data: removed, error } = await supabase
    .from('form_submissions')
    .delete()
    .eq('id', recordId)
    .eq('form_id', formId)
    .select('id');
  
  if (error) {
    console.error('Error deleting record:', error);
    return databaseError('DELETE_ERROR', error);
  }
  if (!removed?.length) return notPermitted('delete');
  
  console.log('Record deleted successfully');
  return successResponse({ deleted: true, id: recordId });
}

async function handleBulkCreateRecords(caller: any, formIdOrRef: string, body: any) {
  const supabase = caller.db;
  console.log('POST /forms/:formId/records/bulk - Bulk creating records for:', formIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  const records = body.records || [];
  if (!Array.isArray(records) || records.length === 0) {
    return errorResponse('INVALID_INPUT', 'Records array is required', 400);
  }
  
  if (records.length > 100) {
    return errorResponse('LIMIT_EXCEEDED', 'Maximum 100 records per bulk operation', 400);
  }
  
  const insertRecords = [];
  for (const record of records) {
    let submissionData = record.data || record;
    
    if (body.useLabels) {
      submissionData = await mapLabelsToFieldIds(supabase, formId, submissionData);
    }
    
    const submitter = await resolveActor(caller, record.submitted_by || body.submitted_by);
    if (submitter.error) return errorResponse('INVALID_USER', submitter.error, 400);

    insertRecords.push({
      form_id: formId,
      submission_data: submissionData,
      submitted_by: submitter.id,
      approval_status: record.approval_status || 'pending',
    });
  }
  
  const { data, error } = await supabase
    .from('form_submissions')
    .insert(insertRecords)
    .select();
  
  if (error) {
    console.error('Error bulk creating records:', error);
    return databaseError('CREATE_ERROR', error);
  }
  
  console.log('Bulk records created successfully:', data.length);
  return successResponse(data, { created: data.length });
}

async function handleBulkDeleteRecords(caller: any, formIdOrRef: string, body: any) {
  const supabase = caller.db;
  console.log('DELETE /forms/:formId/records/bulk - Bulk deleting records for:', formIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  const ids = body.ids || [];
  if (!Array.isArray(ids) || ids.length === 0) {
    return errorResponse('INVALID_INPUT', 'IDs array is required', 400);
  }
  
  if (ids.length > 100) {
    return errorResponse('LIMIT_EXCEEDED', 'Maximum 100 records per bulk delete', 400);
  }
  
  // Resolve all record IDs
  const resolvedIds = [];
  for (const id of ids) {
    const recordId = await resolveRecordId(supabase, formId, id);
    if (recordId) resolvedIds.push(recordId);
  }
  
  const { data: removed, error } = await supabase
    .from('form_submissions')
    .delete()
    .eq('form_id', formId)
    .in('id', resolvedIds)
    .select('id');
  
  if (error) {
    console.error('Error bulk deleting records:', error);
    return databaseError('DELETE_ERROR', error);
  }
  
  const deletedIds = (removed || []).map((row: any) => row.id);
  console.log('Bulk records deleted successfully:', deletedIds.length);
  return successResponse({ deleted: deletedIds.length, ids: deletedIds });
}

async function handleGetRecordsCount(caller: any, formIdOrRef: string, url: URL) {
  const supabase = caller.db;
  console.log('GET /forms/:formId/records/count - Counting records for:', formIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  let query = supabase
    .from('form_submissions')
    .select('*', { count: 'exact', head: true })
    .eq('form_id', formId);
  
  // Apply approval status filter
  const approvalStatus = url.searchParams.get('approval_status');
  if (approvalStatus) {
    query = query.eq('approval_status', approvalStatus);
  }
  
  const { count, error } = await query;
  
  if (error) {
    console.error('Error counting records:', error);
    return databaseError('FETCH_ERROR', error);
  }
  
  return successResponse({ count });
}

async function handleValidateData(caller: any, formIdOrRef: string, body: any) {
  const supabase = caller.db;
  console.log('POST /forms/:formId/validate - Validating data for:', formIdOrRef);
  
  const formId = await resolveFormId(caller, formIdOrRef);
  if (!formId) {
    return errorResponse('FORM_NOT_FOUND', `Form "${formIdOrRef}" not found`, 404);
  }
  
  let submissionData = body.data || body;
  
  if (body.useLabels) {
    submissionData = await mapLabelsToFieldIds(supabase, formId, body.data || {});
  }
  
  const errors = await validateRequiredFields(supabase, formId, submissionData);
  
  return successResponse({
    valid: errors.length === 0,
    errors,
    mappedData: submissionData,
  });
}

// Main router
/** Handle one request for a caller that authorizeFormApi has already accepted. */
export async function handleFormApiRequest(req: Request, caller: any): Promise<Response> {
  try {
    const url = new URL(req.url);
    const segments = formApiSegments(url.pathname);
    const path = `/${segments.join('/')}`;

    console.log(`${req.method} ${path}`);

    if (isFormApiHealth(req.method, segments)) {
      return successResponse({ ok: true, service: 'form-api' });
    }
    if (!caller) return errorResponse('AUTH_REQUIRED', 'Sign in, or send an API key in the x-api-key header', 401);

    // Parse request body for POST/PUT/PATCH/DELETE
    let body = {};
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      try {
        const text = await req.text();
        if (text) body = JSON.parse(text);
      } catch (e) {
        console.log('No JSON body or parse error');
      }
    }
    
    // Route: GET /forms
    if (segments.length === 1 && segments[0] === 'forms' && req.method === 'GET') {
      return await handleGetForms(caller, url);
    }
    
    // Route: GET /forms/:formId
    if (segments.length === 2 && segments[0] === 'forms' && req.method === 'GET') {
      return await handleGetForm(caller, segments[1]);
    }
    
    // Route: GET /forms/:formId/fields
    if (segments.length === 3 && segments[0] === 'forms' && segments[2] === 'fields' && req.method === 'GET') {
      return await handleGetFormFields(caller, segments[1]);
    }
    
    // Route: GET /forms/:formId/schema
    if (segments.length === 3 && segments[0] === 'forms' && segments[2] === 'schema' && req.method === 'GET') {
      return await handleGetFormSchema(caller, segments[1]);
    }
    
    // Route: GET /forms/:formId/records
    if (segments.length === 3 && segments[0] === 'forms' && segments[2] === 'records' && req.method === 'GET') {
      return await handleGetRecords(caller, segments[1], url);
    }
    
    // Route: POST /forms/:formId/records
    if (segments.length === 3 && segments[0] === 'forms' && segments[2] === 'records' && req.method === 'POST') {
      return await handleCreateRecord(caller, segments[1], body);
    }
    
    // Route: GET /forms/:formId/records/count
    if (segments.length === 4 && segments[0] === 'forms' && segments[2] === 'records' && segments[3] === 'count' && req.method === 'GET') {
      return await handleGetRecordsCount(caller, segments[1], url);
    }
    
    // Route: POST /forms/:formId/records/bulk
    if (segments.length === 4 && segments[0] === 'forms' && segments[2] === 'records' && segments[3] === 'bulk' && req.method === 'POST') {
      return await handleBulkCreateRecords(caller, segments[1], body);
    }
    
    // Route: DELETE /forms/:formId/records/bulk
    if (segments.length === 4 && segments[0] === 'forms' && segments[2] === 'records' && segments[3] === 'bulk' && req.method === 'DELETE') {
      return await handleBulkDeleteRecords(caller, segments[1], body);
    }
    
    // Route: POST /forms/:formId/validate
    if (segments.length === 3 && segments[0] === 'forms' && segments[2] === 'validate' && req.method === 'POST') {
      return await handleValidateData(caller, segments[1], body);
    }
    
    // Route: GET /forms/:formId/records/:recordId
    if (segments.length === 4 && segments[0] === 'forms' && segments[2] === 'records' && req.method === 'GET') {
      return await handleGetRecord(caller, segments[1], segments[3]);
    }
    
    // Route: PUT /forms/:formId/records/:recordId
    if (segments.length === 4 && segments[0] === 'forms' && segments[2] === 'records' && req.method === 'PUT') {
      return await handleUpdateRecord(caller, segments[1], segments[3], body, false);
    }
    
    // Route: PATCH /forms/:formId/records/:recordId
    if (segments.length === 4 && segments[0] === 'forms' && segments[2] === 'records' && req.method === 'PATCH') {
      return await handleUpdateRecord(caller, segments[1], segments[3], body, true);
    }
    
    // Route: DELETE /forms/:formId/records/:recordId
    if (segments.length === 4 && segments[0] === 'forms' && segments[2] === 'records' && req.method === 'DELETE') {
      return await handleDeleteRecord(caller, segments[1], segments[3]);
    }
    
    // Route: PATCH /forms/:formId/records/:recordId/fields/:fieldId
    if (segments.length === 6 && segments[0] === 'forms' && segments[2] === 'records' && segments[4] === 'fields' && req.method === 'PATCH') {
      return await handleUpdateField(caller, segments[1], segments[3], segments[5], body);
    }
    
    // 404 for unknown routes
    return errorResponse('NOT_FOUND', `Route ${req.method} ${path} not found`, 404);
    
  } catch (error) {
    console.error('Unhandled error:', error);
    return errorResponse('INTERNAL_ERROR', error.message || 'An unexpected error occurred', 500);
  }
}
