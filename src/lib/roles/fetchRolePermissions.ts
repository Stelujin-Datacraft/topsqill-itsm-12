import { backend as supabase } from '@/services/api';

const PAGE_SIZE = 1000;

export interface RolePermissionQuery {
  resourceType?: string;
  permissionType?: string;
}

/** Loads every matching role permission. The API returns at most 1000 rows per request. */
export async function fetchRolePermissions(roleIds: string[], query: RolePermissionQuery | string = {}) {
  if (roleIds.length === 0) return [];
  const options = typeof query === 'string' ? { resourceType: query } : query;
  const rows: Array<Record<string, any>> = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let request = supabase
      .from('role_permissions')
      .select('*')
      .in('role_id', roleIds)
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (options.resourceType) request = request.eq('resource_type', options.resourceType);
    if (options.permissionType) request = request.eq('permission_type', options.permissionType);
    const { data, error } = await request;
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}
