import type { MouseEvent } from 'react';
import { Copy, Files, Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { ListActionButton } from '@/components/shared/ListActionButton';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';

interface FormRowActionsProps {
  formId: string;
  formName: string;
  inactive?: boolean;
  compact?: boolean;
  copying?: boolean;
  editDisabled?: boolean;
  editTitle: string;
  deleteDisabled?: boolean;
  deleteTitle: string;
  duplicateTitle: string;
  statusDisabled?: boolean;
  onCopyId: (event: MouseEvent<HTMLButtonElement>, formId: string) => void;
  onDuplicate: (event: MouseEvent<HTMLButtonElement>) => void;
  onEdit: (event: MouseEvent<HTMLButtonElement>) => void;
  onToggleStatus: (event: MouseEvent<HTMLButtonElement>) => void;
  onDelete: (event: MouseEvent<HTMLButtonElement>) => void;
}

export function FormRowActions({
  formId,
  formName,
  inactive = false,
  compact = false,
  copying = false,
  editDisabled = false,
  editTitle,
  deleteDisabled = false,
  deleteTitle,
  duplicateTitle,
  statusDisabled = false,
  onCopyId,
  onDuplicate,
  onEdit,
  onToggleStatus,
  onDelete,
}: FormRowActionsProps) {
  return (
    <div className="flex flex-nowrap items-center gap-2">
      <ListActionButton compact={compact} title="Copy Form ID" onClick={(event) => onCopyId(event, formId)}>
        <Copy className="icon-md text-module-relationship" />
      </ListActionButton>
      <ListActionButton compact={compact} title={duplicateTitle} disabled={copying} onClick={onDuplicate}>
        <Files className="icon-md text-module-knowledge" />
      </ListActionButton>
      <ListActionButton compact={compact} title={editTitle} disabled={editDisabled} onClick={onEdit}>
        <Pencil className="icon-md text-module-reports" />
      </ListActionButton>
      <ShareLinkButton
        assetType="form"
        assetId={formId}
        assetName={formName}
        variant={compact ? 'ghost' : 'outline'}
        size="sm"
        className={compact ? 'h-8 px-2' : undefined}
      />
      <ListActionButton
        compact={compact}
        title={inactive ? 'Activate form' : 'Inactive form'}
        disabled={statusDisabled || copying}
        onClick={onToggleStatus}
      >
        {inactive ? <Play className="icon-md text-module-workflows" /> : <Pause className="icon-md text-module-performance" />}
      </ListActionButton>
      <ListActionButton compact={compact} destructive title={deleteTitle} disabled={deleteDisabled} onClick={onDelete}>
        <Trash2 className="icon-md text-module-compliance" />
      </ListActionButton>
    </div>
  );
}
