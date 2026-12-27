// @ts-nocheck
import { createHash, randomUUID } from 'crypto';
import { engineDb } from './workflow-db';
import { NodeExecutionContext } from '../nodeActions';

export interface Assignment {
  key: string;
  value?: any;
  userId?: string;
}

const USER_TYPES = ['user-picker', 'assignee'];
const SOURCE_TYPES = [...USER_TYPES, 'group-picker', 'submission-access'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parse(value: any): any {
  if (typeof value === 'string') {
    const text = value.trim();
    if (text.startsWith('[') || text.startsWith('{')) {
      try { return JSON.parse(text); } catch { return value; }
    }
  }
  return value;
}

function identifier(value: any): string {
  if (value == null) return '';
  if (typeof value === 'object') {
    return String(value.user_id || value.id || value.value || value.email || '');
  }
  return String(value).trim();
}

function list(value: any): any[] {
  if (value == null || value === '') return [];
  return Array.isArray(value) ? value : [value];
}

export function parseAssignees(raw: any, type: string): { users: string[]; groups: string[] } {
  const value = parse(raw);
  const users = new Set<string>();
  const groups = new Set<string>();
  const add = (item: any, kind: 'user' | 'group') => {
    let id = identifier(item);
    if (!id) return;
    if (id.startsWith('user:')) { kind = 'user'; id = id.slice(5); }
    else if (id.startsWith('group:')) { kind = 'group'; id = id.slice(6); }
    if (id) (kind === 'group' ? groups : users).add(id);
  };

  if (value && typeof value === 'object' && !Array.isArray(value) && ('users' in value || 'groups' in value)) {
    list(value.users).forEach(v => add(v, 'user'));
    list(value.groups).forEach(v => add(v, 'group'));
  } else {
    list(value).forEach(v => add(v, type === 'group-picker' ? 'group' : 'user'));
  }
  return { users: [...users], groups: [...groups] };
}

export function getAssignmentConfig(config: any): any {
  if (config?.userAssignment) return config.userAssignment;
  const legacy = config?.perUserExpansion;
  if (config?.actionType === 'create_combination_records' && legacy?.enabled) {
    return {
      enabled: true,
      source: legacy.source || 'first_source',
      sourceFieldId: legacy.sourceAccessFieldId,
      mode: 'per_user',
      targetFieldId: legacy.assignTo === 'submitted_by' ? '__submitted_by__' : legacy.userFieldId,
      alsoSubmittedBy: !legacy.assignTo || legacy.assignTo === 'both',
      legacy: true,
      preventDuplicates: config.preventDuplicates !== false,
    };
  }
  return null;
}

function deterministicId(value: any): string {
  const bytes = createHash('sha256').update(JSON.stringify(value)).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class RecordAssignment {
  private fields = new Map<string, any>();
  private groupCache = new Map<string, string[]>();
  private resolvedCache = new Map<string, Assignment[]>();
  private organizationId: string;
  private parentData: any;
  private target: any;
  private existing = new Set<string>();
  private seen = new Set<string>();
  skippedDuplicates = 0;

  private constructor(private context: NodeExecutionContext, public settings: any) {}

  static async load(context: NodeExecutionContext): Promise<RecordAssignment | null> {
    const settings = getAssignmentConfig(context.config);
    if (!settings?.enabled) return null;
    const result = new RecordAssignment(context, settings);
    await result.init();
    return result;
  }

  get preventDuplicates(): boolean {
    const config: any = this.context.config;
    if (config.actionType === 'create_combination_records') return config.preventDuplicates !== false;
    return this.settings.preventDuplicates !== false;
  }

  private async field(id: string, formId?: string) {
    if (!id) throw new Error('Select the fields to read and save the user or group assignment.');
    const cacheKey = `${id}:${formId || ''}`;
    if (!this.fields.has(cacheKey)) {
      let query = engineDb().from('form_fields').select('id, form_id, field_type, label, custom_config').eq('id', id);
      if (formId) query = query.eq('form_id', formId);
      const { data, error } = await query.maybeSingle();
      if (error) throw new Error(`Failed to load assignment field: ${error.message}`);
      if (!data) throw new Error('An assignment field was not found in the selected form.');
      this.fields.set(cacheKey, data);
    }
    return this.fields.get(cacheKey);
  }

  private async init() {
    const config: any = this.context.config;
    const db = engineDb();
    if (!['shared', 'per_user'].includes(this.settings.mode)) {
      throw new Error('Choose whether to create one shared record or a separate record for each user.');
    }
    const { data: workflow, error } = await db.from('workflows')
      .select('organization_id, form_id').eq('id', this.context.workflowId).maybeSingle();
    if (error) throw new Error(`Failed to load workflow: ${error.message}`);
    this.organizationId = workflow?.organization_id;

    const trigger: any = this.context.triggerData || {};
    this.parentData = trigger.submissionData || trigger.submission_data || trigger;
    let parentFormId = trigger.formId || workflow?.form_id;
    if (this.context.submissionId) {
      const { data: parent, error: parentError } = await db.from('form_submissions')
        .select('form_id, submission_data').eq('id', this.context.submissionId).maybeSingle();
      if (parentError) throw new Error(`Failed to load parent record: ${parentError.message}`);
      if (!parent) throw new Error('The parent record for this assignment was not found.');
      this.parentData = parent.submission_data || {};
      parentFormId = parent.form_id;
    } else if ((this.settings.source || 'parent') === 'parent') {
      throw new Error('Assigning records to users or groups requires a parent record.');
    }
    this.parentFormId = parentFormId;

    if (this.settings.targetFieldId === '__submitted_by__') {
      this.target = { field_type: '__submitted_by__', label: 'Submitted By' };
      if (this.settings.mode === 'shared') {
        throw new Error('Choose a user, group, or access field in the new record to save a shared assignment.');
      }
    } else {
      this.target = await this.field(this.settings.targetFieldId, config.targetFormId);
      if (!SOURCE_TYPES.includes(this.target.field_type)) {
        throw new Error('The assignment must be saved in a user, group, or access field.');
      }
    }

    if (this.settings.legacy && !this.settings.sourceFieldId) {
      const formId = this.settings.source === 'second_source' ? config.secondSourceLinkedFormId : config.sourceLinkedFormId;
      const { data, error: fieldsError } = await db.from('form_fields')
        .select('id, field_type').eq('form_id', formId)
        .in('field_type', ['submission-access', 'group-picker']).order('field_order');
      if (fieldsError) throw new Error(fieldsError.message);
      const found = (data || []).find(f => f.field_type === 'submission-access') || (data || [])[0];
      if (!found) throw new Error('No user or group field was found in the linked form.');
      this.settings = { ...this.settings, sourceFieldId: found.id };
    }
  }

  private parentFormId: string;

  private async groupUsers(groupId: string, visited = new Set<string>()): Promise<string[]> {
    if (this.groupCache.has(groupId)) return this.groupCache.get(groupId);
    if (visited.has(groupId)) return [];
    visited.add(groupId);
    const db = engineDb();

    let query = db.from('groups').select('id, organization_id');
    query = UUID.test(groupId) ? query.eq('id', groupId) : query.eq('name', groupId);
    if (this.organizationId) query = query.eq('organization_id', this.organizationId);
    const { data: group, error } = await query.maybeSingle();
    if (error) throw new Error(`Failed to load group: ${error.message}`);
    if (!group) throw new Error('A selected group was not found in this organization.');

    const users = new Set<string>();
    let offset = 0;
    while (true) {
      const { data, error: memberError } = await db.from('group_memberships')
        .select('id, member_id, member_type').eq('group_id', group.id)
        .order('id').range(offset, offset + 499);
      if (memberError) throw new Error(`Failed to load group members: ${memberError.message}`);
      if (!data?.length) break;
      for (const member of data) {
        if (member.member_type === 'user') users.add(member.member_id);
        else if (member.member_type === 'group') {
          for (const user of await this.groupUsers(member.member_id, visited)) users.add(user);
        }
      }
      offset += data.length;
    }
    const result = [...users];
    this.groupCache.set(groupId, result);
    return result;
  }

  private async normalizeUsers(users: string[]): Promise<string[]> {
    const result: string[] = [];
    for (const user of users) {
      if (UUID.test(user)) {
        result.push(user);
      } else if (user.includes('@')) {
        const { data, error } = await engineDb().from('user_profiles').select('id').eq('email', user).maybeSingle();
        if (error) throw new Error(`Failed to load user: ${error.message}`);
        if (!data) throw new Error('A selected user was not found.');
        result.push(data.id);
      } else {
        throw new Error('The selected assignment field contains an invalid user.');
      }
    }
    return [...new Set(result)];
  }

  private format(users: string[], groups: string[]): any {
    const target = this.target;
    const cfg = parse(target.custom_config) || {};
    if (target.field_type === '__submitted_by__') return undefined;

    if (target.field_type === 'submission-access') {
      const allowedUsers = cfg.allowedUsers || [];
      const allowedGroups = cfg.allowedGroups || [];
      if ((allowedUsers.length && users.some(u => !allowedUsers.includes(u))) ||
          (allowedGroups.length && groups.some(g => !allowedGroups.includes(g)))) {
        throw new Error(`Some selected users or groups are not allowed in "${target.label}".`);
      }
      if (cfg.allowMultiple === false && users.length + groups.length > 1) {
        throw new Error(`"${target.label}" allows only one user or group. Choose a field that allows multiple selections or create a separate record for each user.`);
      }
      return { users, groups };
    }

    if (target.field_type === 'group-picker') {
      if (users.length || groups.length !== 1) {
        throw new Error(`"${target.label}" stores one group. Choose a user field or an access field for these assignments.`);
      }
      return groups[0];
    }

    const multiple = Boolean(cfg.allowMultiple || (cfg.maxSelections || 1) > 1);
    if (!multiple && users.length > 1) {
      throw new Error(`"${target.label}" allows only one user. Enable multiple users for this field or choose to create a separate record for each user.`);
    }
    if (multiple && cfg.maxSelections && users.length > cfg.maxSelections) {
      throw new Error(`"${target.label}" allows a maximum of ${cfg.maxSelections} users.`);
    }
    if (Array.isArray(cfg.allowedUsers) && cfg.allowedUsers.length && users.some(u => !cfg.allowedUsers.includes(u))) {
      throw new Error(`Some selected users are not allowed in "${target.label}".`);
    }
    return multiple ? users : users[0];
  }

  async resolve(combination?: { first: any; second?: any }): Promise<Assignment[]> {
    const config: any = this.context.config;
    let data = this.parentData;
    let formId = this.parentFormId;
    const source = this.settings.source || 'parent';

    if (source === 'first_source' || source === 'second_source') {
      const linked = source === 'first_source' ? combination?.first : combination?.second;
      if (!linked) throw new Error('Select the Cross-Reference Lookup containing the users or groups.');
      const cacheKey = `linked:${linked.refId}`;
      if (this.resolvedCache.has(cacheKey)) return this.resolvedCache.get(cacheKey);
      formId = source === 'first_source' ? config.sourceLinkedFormId : config.secondSourceLinkedFormId;
      formId = formId || linked.formId;
      let query = engineDb().from('form_submissions').select('submission_data, form_id');
      // Cross-references normally store submission reference IDs.
      query = query.eq('submission_ref_id', linked.refId);
      const { data: linkedRecord, error } = await query.maybeSingle();
      if (error) throw new Error(`Failed to load linked record: ${error.message}`);
      let record = linkedRecord;
      if (!record && UUID.test(linked.refId)) {
        const fallback = await engineDb().from('form_submissions').select('submission_data, form_id')
          .eq('id', linked.refId).maybeSingle();
        if (fallback.error) throw new Error(`Failed to load linked record: ${fallback.error.message}`);
        record = fallback.data;
      }
      if (!record) throw new Error('A linked record used for assignment was not found.');
      if (formId && record.form_id !== formId) throw new Error('A linked assignment record belongs to a different form.');
      data = record.submission_data || {};
      formId = record.form_id;
      const result = await this.resolveData(data, formId);
      this.resolvedCache.set(cacheKey, result);
      return result;
    }

    if (!this.resolvedCache.has('parent')) {
      this.resolvedCache.set('parent', await this.resolveData(data, formId));
    }
    return this.resolvedCache.get('parent');
  }

  private async resolveData(data: any, formId: string): Promise<Assignment[]> {
    const sourceField = await this.field(this.settings.sourceFieldId, formId);
    if (!SOURCE_TYPES.includes(sourceField.field_type)) {
      throw new Error('Select a user, group, or access field to read the assignment from.');
    }
    const parsed = parseAssignees(data?.[sourceField.id], sourceField.field_type);
    const users = await this.normalizeUsers(parsed.users);
    const groups = parsed.groups;
    if (!users.length && !groups.length) return [];

    if (this.settings.mode === 'shared') {
      // Verify groups even when the shared record stores the original group.
      const expanded = new Set(users);
      for (const group of groups) {
        for (const user of await this.groupUsers(group)) expanded.add(user);
      }
      let value: any;
      if (USER_TYPES.includes(this.target.field_type)) {
        if (!expanded.size) return [];
        value = this.format([...expanded], []);
      } else {
        value = this.format(users, groups);
      }
      return [{ key: 'shared', value }];
    }

    const expanded = new Set(users);
    for (const group of groups) {
      for (const user of await this.groupUsers(group)) expanded.add(user);
    }
    return [...expanded].map(user => ({
      key: `user:${user}`,
      userId: user,
      value: this.format([user], []),
    }));
  }

  private idFor(assignment: Assignment, combination?: { first: any; second?: any }): string {
    const config: any = this.context.config;
    return deterministicId([
      'workflow-user-assignment',
      this.context.workflowId,
      this.context.nodeId,
      config.actionType,
      this.context.submissionId || this.context.executionId,
      config.targetFormId,
      assignment.key,
      combination ? [combination.first.refId, combination.second?.refId || null] : null,
    ]);
  }

  async prepare(entries: Array<{ assignment: Assignment; combination?: { first: any; second?: any } }>) {
    if (entries.length > 1000) {
      throw new Error('This action would create more than 1,000 assigned records. Reduce the number of users or linked records.');
    }
    const ids = entries.map(e => this.idFor(e.assignment, e.combination));
    for (let offset = 0; offset < ids.length; offset += 100) {
      const { data, error } = await engineDb().from('form_submissions')
        .select('id').in('id', ids.slice(offset, offset + 100));
      if (error) throw new Error(`Failed to check existing assigned records: ${error.message}`);
      for (const row of data || []) this.existing.add(row.id);
    }
  }

  reserve(assignment: Assignment, combination?: { first: any; second?: any }): string | null {
    const id = this.idFor(assignment, combination);
    if (this.preventDuplicates && (this.existing.has(id) || this.seen.has(id))) {
      this.skippedDuplicates++;
      return null;
    }
    this.seen.add(id);
    if (this.existing.has(id)) return randomUUID();
    this.existing.add(id);
    return id;
  }

  apply(data: Record<string, any>, assignment: Assignment, submittedBy: string | null) {
    const result = { ...data };
    if (this.settings.targetFieldId !== '__submitted_by__') {
      result[this.settings.targetFieldId] = assignment.value;
    }
    const assignSubmitter = this.settings.targetFieldId === '__submitted_by__' ||
      (this.settings.alsoSubmittedBy && assignment.userId);
    return {
      submission_data: result,
      submitted_by: assignSubmitter ? assignment.userId : submittedBy,
    };
  }
}
