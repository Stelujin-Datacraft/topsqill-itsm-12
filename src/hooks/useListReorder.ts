import { useState } from 'react';
import { toast } from 'sonner';
import { mergeMovedSubset, moveItem } from '@/lib/savedOrder';
import { reorderWorkspaceItems } from '@/lib/reorderWorkspace';

export function useListReorder(
  kind: 'projects' | 'solutions' | 'forms',
  refresh: () => Promise<unknown> | unknown,
) {
  const [busy, setBusy] = useState(false);

  const save = async (ids: string[]) => {
    setBusy(true);
    try {
      await reorderWorkspaceItems(kind, ids);
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the new order');
    } finally {
      setBusy(false);
    }
  };

  const move = async (ids: string[], index: number, direction: -1 | 1, fullIds = ids) => {
    const moved = moveItem(ids, index, direction);
    if (moved === ids) return;
    await save(fullIds === ids ? moved : mergeMovedSubset(fullIds, moved));
  };

  return { busy, move };
}
