import type { MouseEvent } from 'react';
import { Boxes, Copy, Files, Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { ListActionButton } from '@/components/shared/ListActionButton';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';
import type { Project } from '@/types/project';

interface ProjectRowActionsProps {
  project: Project;
  canManageAccess: boolean;
  isAdmin: boolean;
  compact?: boolean;
  busy?: boolean;
  onCopyId: (event: MouseEvent, projectId: string) => void;
  onDuplicate: (event: MouseEvent, project: Project) => void;
  onRename: (event: MouseEvent, project: Project) => void;
  onManageSolutions: (event: MouseEvent, project: Project) => void;
  onToggleStatus: (event: MouseEvent, project: Project) => void;
  onDelete: (event: MouseEvent, project: Project) => void;
}

export function ProjectRowActions({
  project,
  canManageAccess,
  isAdmin,
  compact = false,
  busy = false,
  onCopyId,
  onDuplicate,
  onRename,
  onManageSolutions,
  onToggleStatus,
  onDelete,
}: ProjectRowActionsProps) {
  if (!canManageAccess && !isAdmin) return null;

  const inactive = project.status === 'inactive';

  return (
    <div className="flex flex-nowrap items-center gap-2">
      {canManageAccess && (
        <ListActionButton compact={compact} title="Copy Project ID" onClick={(event) => onCopyId(event, project.id)}>
          <Copy className="icon-md text-module-relationship" />
        </ListActionButton>
      )}
      {isAdmin && (
        <>
          <ListActionButton compact={compact} title="Duplicate project" disabled={busy} onClick={(event) => onDuplicate(event, project)}>
            <Files className="icon-md text-module-knowledge" />
          </ListActionButton>
          <ShareLinkButton
            assetType="project"
            assetId={project.id}
            assetName={project.name}
            variant={compact ? 'ghost' : 'outline'}
            size="sm"
            className={compact ? 'h-8 px-2' : undefined}
          />
          <ListActionButton compact={compact} title="Rename Project" onClick={(event) => onRename(event, project)}>
            <Pencil className="icon-md text-module-reports" />
          </ListActionButton>
          <ListActionButton compact={compact} title="Manage Solutions" onClick={(event) => onManageSolutions(event, project)}>
            <Boxes className="icon-md text-module-forms" />
          </ListActionButton>
          <ListActionButton
            compact={compact}
            title={inactive ? 'Activate project' : 'Inactive project'}
            disabled={busy}
            onClick={(event) => onToggleStatus(event, project)}
          >
            {inactive ? <Play className="icon-md text-module-workflows" /> : <Pause className="icon-md text-module-performance" />}
          </ListActionButton>
          <ListActionButton compact={compact} destructive title="Delete Project" onClick={(event) => onDelete(event, project)}>
            <Trash2 className="icon-md text-module-compliance" />
          </ListActionButton>
        </>
      )}
    </div>
  );
}
