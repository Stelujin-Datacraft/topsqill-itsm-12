import type { MouseEvent } from 'react';
import { Copy, Edit, Files, Trash2 } from 'lucide-react';
import { ListActionButton } from '@/components/shared/ListActionButton';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';

interface FormRowActionsProps {
  formId: string;
  formName: string;
  compact?: boolean;
  copying?: boolean;
  editDisabled?: boolean;
  editTitle: string;
  deleteDisabled?: boolean;
  deleteTitle: string;
  duplicateTitle: string;
  onCopyId: (event: MouseEvent<HTMLButtonElement>, formId: string) => void;
  onDuplicate: (event: MouseEvent<HTMLButtonElement>) => void;
  onEdit: (event: MouseEvent<HTMLButtonElement>) => void;
  onDelete: (event: MouseEvent<HTMLButtonElement>) => void;
}

export function FormRowActions({
  formId,
  formName,
  compact = false,
  copying = false,
  editDisabled = false,
  editTitle,
  deleteDisabled = false,
  deleteTitle,
  duplicateTitle,
  onCopyId,
  onDuplicate,
  onEdit,
  onDelete,
}: FormRowActionsProps) {
  return (
    <div className="flex items-center gap-2">
      <ListActionButton compact={compact} title="Copy Form ID" onClick={(event) => onCopyId(event, formId)}>
        <Copy className="icon-md text-module-relationship" />
      </ListActionButton>
      <ListActionButton compact={compact} title={duplicateTitle} disabled={copying} onClick={onDuplicate}>
        <Files className="icon-md text-module-knowledge" />
      </ListActionButton>
      <ListActionButton compact={compact} title={editTitle} disabled={editDisabled} onClick={onEdit}>
        <Edit className="icon-md text-module-reports" />
      </ListActionButton>
      <ShareLinkButton
        assetType="form"
        assetId={formId}
        assetName={formName}
        variant={compact ? 'ghost' : 'outline'}
        size="sm"
        className={compact ? 'h-8 px-2' : undefined}
      />
      <ListActionButton compact={compact} destructive title={deleteTitle} disabled={deleteDisabled} onClick={onDelete}>
        <Trash2 className="icon-md text-module-compliance" />
      </ListActionButton>
    </div>
  );
}
