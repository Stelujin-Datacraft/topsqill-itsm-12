import { backend as supabase } from '@/services/api';

export async function reorderWorkspaceItems(kind: 'projects' | 'solutions' | 'forms', ids: string[]) {
  const { error } = await supabase.rpc('reorder_workspace_items', {
    p_kind: kind,
    p_ids: ids,
  });
  if (error) throw new Error(error.message || 'Could not save the new order');
}
