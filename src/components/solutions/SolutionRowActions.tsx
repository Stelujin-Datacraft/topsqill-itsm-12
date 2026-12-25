import type { MouseEvent } from 'react';
import { Copy, FolderInput, Pencil, Trash2 } from 'lucide-react';
import { ListActionButton } from '@/components/shared/ListActionButton';
import type { Solution } from '@/lib/solutions/solutionBoard';

interface SolutionRowActionsProps {
  solution: Solution;
  canManage: boolean;
  canDelete: boolean;
  compact?: boolean;
  onCopyId: (event: MouseEvent<HTMLButtonElement>, solutionId: string) => void;
  onAddForms: (event: MouseEvent<HTMLButtonElement>, solution: Solution) => void;
  onEdit: (event: MouseEvent<HTMLButtonElement>, solution: Solution) => void;
  onDelete: (event: MouseEvent<HTMLButtonElement>, solution: Solution) => void;
}

export function SolutionRowActions({
  solution,
  canManage,
  canDelete,
  compact = false,
  onCopyId,
  onAddForms,
  onEdit,
  onDelete,
}: SolutionRowActionsProps) {
  return (
    <div className="flex items-center gap-2">
      <ListActionButton compact={compact} title="Copy Solution ID" onClick={(event) => onCopyId(event, solution.id)}>
        <Copy className="icon-md text-module-relationship" />
      </ListActionButton>
      {canManage && (
        <>
          <ListActionButton compact={compact} title="Add forms" onClick={(event) => onAddForms(event, solution)}>
            <FolderInput className="icon-md" />
          </ListActionButton>
          <ListActionButton compact={compact} title="Edit solution" onClick={(event) => onEdit(event, solution)}>
            <Pencil className="icon-md" />
          </ListActionButton>
        </>
      )}
      {canDelete && (
        <ListActionButton compact={compact} destructive title="Delete solution" onClick={(event) => onDelete(event, solution)}>
          <Trash2 className="icon-md text-module-compliance" />
        </ListActionButton>
      )}
    </div>
  );
}
