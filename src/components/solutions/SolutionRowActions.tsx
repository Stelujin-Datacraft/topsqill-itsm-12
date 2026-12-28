import type { MouseEvent } from 'react';
import { Copy, Files, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { ListActionButton } from '@/components/shared/ListActionButton';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';
import type { Solution } from '@/lib/solutions/solutionBoard';

interface SolutionRowActionsProps {
  solution: Solution;
  canManage: boolean;
  canDelete: boolean;
  canDuplicate?: boolean;
  compact?: boolean;
  busy?: boolean;
  onCopyId: (event: MouseEvent<HTMLButtonElement>, solutionId: string) => void;
  onDuplicate?: (event: MouseEvent<HTMLButtonElement>, solution: Solution) => void;
  onAddForms: (event: MouseEvent<HTMLButtonElement>, solution: Solution) => void;
  onEdit: (event: MouseEvent<HTMLButtonElement>, solution: Solution) => void;
  onToggleStatus?: (event: MouseEvent<HTMLButtonElement>, solution: Solution) => void;
  onDelete: (event: MouseEvent<HTMLButtonElement>, solution: Solution) => void;
}

export function SolutionRowActions({
  solution,
  canManage,
  canDelete,
  canDuplicate = false,
  compact = false,
  busy = false,
  onCopyId,
  onDuplicate,
  onAddForms,
  onEdit,
  onToggleStatus,
  onDelete,
}: SolutionRowActionsProps) {
  const inactive = solution.status === 'inactive';

  return (
    <div className="flex flex-nowrap items-center gap-2">
      <ListActionButton compact={compact} title="Copy Solution ID" onClick={(event) => onCopyId(event, solution.id)}>
        <Copy className="icon-md text-module-relationship" />
      </ListActionButton>
      {canDuplicate && onDuplicate && (
        <ListActionButton compact={compact} title="Duplicate solution" disabled={busy} onClick={(event) => onDuplicate(event, solution)}>
          <Files className="icon-md text-module-knowledge" />
        </ListActionButton>
      )}
      <ShareLinkButton
        assetType="solution"
        assetId={solution.id}
        assetName={solution.name}
        variant={compact ? 'ghost' : 'outline'}
        size="sm"
        className={compact ? 'h-8 px-2' : undefined}
      />
      {canManage && (
        <>
          <ListActionButton compact={compact} title="Add forms" onClick={(event) => onAddForms(event, solution)}>
            <Plus className="icon-md text-module-forms" />
          </ListActionButton>
          <ListActionButton compact={compact} title="Edit solution" onClick={(event) => onEdit(event, solution)}>
            <Pencil className="icon-md text-module-reports" />
          </ListActionButton>
          {onToggleStatus && (
            <ListActionButton
              compact={compact}
              title={inactive ? 'Activate solution' : 'Inactive solution'}
              disabled={busy}
              onClick={(event) => onToggleStatus(event, solution)}
            >
              {inactive ? <Play className="icon-md text-module-workflows" /> : <Pause className="icon-md text-module-performance" />}
            </ListActionButton>
          )}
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
