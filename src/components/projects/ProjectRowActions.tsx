import type { MouseEvent } from 'react';
import { Boxes, Copy, Pencil, Shield, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Project } from '@/types/project';

interface ProjectRowActionsProps {
  project: Project;
  canManageAccess: boolean;
  isAdmin: boolean;
  compact?: boolean;
  onCopyId: (event: MouseEvent, projectId: string) => void;
  onManageAccess: (event: MouseEvent, project: Project) => void;
  onRename: (event: MouseEvent, project: Project) => void;
  onManageSolutions: (event: MouseEvent, project: Project) => void;
  onDelete: (event: MouseEvent, project: Project) => void;
}

export function ProjectRowActions({
  project,
  canManageAccess,
  isAdmin,
  compact = false,
  onCopyId,
  onManageAccess,
  onRename,
  onManageSolutions,
  onDelete,
}: ProjectRowActionsProps) {
  if (!canManageAccess && !isAdmin) return null;

  const variant = compact ? 'ghost' : 'outline';
  const sizeClass = compact ? 'h-8 px-2' : '';

  return (
    <div className="flex items-center gap-2">
      {canManageAccess && (
        <>
          <Button size="sm" variant={variant} className={sizeClass} onClick={(event) => onCopyId(event, project.id)} title="Copy Project ID">
            <Copy className="icon-md text-module-relationship" />
          </Button>
          <Button size="sm" variant={variant} className={sizeClass} onClick={(event) => onManageAccess(event, project)} title="Manage Access">
            <Shield className="icon-md text-module-forms" />
          </Button>
        </>
      )}
      {isAdmin && (
        <>
          <Button size="sm" variant={variant} className={sizeClass} onClick={(event) => onRename(event, project)} title="Rename Project">
            <Pencil className="icon-md" />
          </Button>
          <Button size="sm" variant={variant} className={sizeClass} onClick={(event) => onManageSolutions(event, project)} title="Manage Solutions">
            <Boxes className="icon-md" />
          </Button>
          <Button size="sm" variant={variant} className={`${sizeClass} text-primary hover:text-primary`} onClick={(event) => onDelete(event, project)} title="Delete Project">
            <Trash2 className="icon-md text-module-compliance" />
          </Button>
        </>
      )}
    </div>
  );
}
