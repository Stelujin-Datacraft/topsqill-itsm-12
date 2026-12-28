/* eslint-disable @typescript-eslint/no-explicit-any -- Database client shared by workflow runtimes. */
import { filterNeedsGroups, filterNeedsIdentity } from './typed-filters.ts';
import type { WorkflowFilter, WorkflowFilterParent } from './workflow-filters.ts';

async function allRows(makeQuery: () => any): Promise<any[]> {
  const result: any[] = [];
  for (let offset = 0; ;) {
    const { data, error } = await makeQuery().order('id').range(offset, offset + 499);
    if (error) throw new Error(`Failed to load users and groups for filtering: ${error.message}`);
    if (!data?.length) break;
    result.push(...data);
    offset += data.length;
  }
  return result;
}

export function filterNeedsContext(filter?: WorkflowFilter | null): boolean {
  return Boolean(filter?.conditions?.some(c =>
    filterNeedsIdentity(c.operator) ||
    (c.valueType === 'parent' && ['__submitted_by', '__submitted_at', '__approval'].some(f => f === c.parentField || f === c.parentFieldTo)) ||
    (c.valueType === 'parent' && (c.parentFieldTo === '__ref'))));
}

export async function loadFilterIdentity(
  db: any,
  filter: WorkflowFilter | null | undefined,
  context: any = {},
  explicitUserId?: string,
): Promise<WorkflowFilterParent> {
  const parentId = context.submissionId || context.triggerData?.submissionId || context.triggerData?.submission_id;
  const result: WorkflowFilterParent = { id: parentId };
  if (!filterNeedsContext(filter)) return result;

  let parent: any = null;
  if (parentId) {
    const { data, error } = await db.from('form_submissions')
      .select('id, submission_ref_id, submitted_by, submitted_at, approval_status')
      .eq('id', parentId).maybeSingle();
    if (error) throw new Error(`Failed to load the current record for filtering: ${error.message}`);
    parent = data;
  }
  if (parent) {
    result.submission_ref_id = parent.submission_ref_id;
    result.submitted_by = parent.submitted_by;
    result.submitted_at = parent.submitted_at;
    result.approval_status = parent.approval_status;
  }

  let workflow: any = null;
  if (context.workflowId) {
    const { data, error } = await db.from('workflows')
      .select('id, organization_id, created_by').eq('id', context.workflowId).maybeSingle();
    if (error) throw new Error(`Failed to load the workflow for filtering: ${error.message}`);
    workflow = data;
  }
  const trigger = context.triggerData || {};
  result.userId = explicitUserId || context.actorId || trigger.actorId || context.submitterId
    || trigger.submitterId || parent?.submitted_by || workflow?.created_by || undefined;

  if (filter?.conditions?.some(c => filterNeedsGroups(c.operator))) {
    let organizationId = workflow?.organization_id || context.organizationId;
    if (!organizationId && result.userId) {
      const { data, error } = await db.from('user_profiles').select('organization_id')
        .eq('id', result.userId).maybeSingle();
      if (error) throw new Error(`Failed to load the user's organization for filtering: ${error.message}`);
      organizationId = data?.organization_id;
    }
    if (!organizationId) throw new Error('Could not determine the organization for the group filter.');
    const groups = await allRows(() => db.from('groups').select('id').eq('organization_id', organizationId));
    const groupIds = groups.map(g => String(g.id));
    const allowed = new Set(groupIds);
    const direct = new Map<string, Array<{ id: string; type: string }>>();
    for (let i = 0; i < groupIds.length; i += 100) {
      const chunk = groupIds.slice(i, i + 100);
      const memberships = await allRows(() => db.from('group_memberships')
        .select('id, group_id, member_id, member_type').in('group_id', chunk));
      for (const m of memberships) {
        const key = String(m.group_id);
        if (!direct.has(key)) direct.set(key, []);
        direct.get(key)!.push({ id: String(m.member_id), type: m.member_type });
      }
    }
    const groupMembers: Record<string, string[]> = {};
    const userGroups: Record<string, string[]> = {};
    for (const group of groupIds) {
      const users = new Set<string>();
      const visited = new Set<string>();
      const visit = (id: string) => {
        if (visited.has(id) || !allowed.has(id)) return;
        visited.add(id);
        for (const member of direct.get(id) || []) {
          if (member.type === 'group') visit(member.id);
          else if (member.type === 'user') users.add(member.id);
        }
      };
      visit(group);
      groupMembers[group] = [...users];
      for (const user of users) (userGroups[user] ||= []).push(group);
    }
    result.groupMembers = groupMembers;
    result.userGroups = userGroups;
    result.groups = result.userId ? userGroups[result.userId] || [] : [];
  }
  return result;
}
