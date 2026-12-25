import React from 'react';
import { useProject } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { Project } from '@/types/project';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { OpenLink } from '@/components/shared/OpenLink';
import { ProjectRowActions } from '@/components/projects/ProjectRowActions';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Calendar } from 'lucide-react';
import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { copyText } from '@/lib/copyText';
import { activeInactiveBadgeClass } from '@/lib/statusBadge';
import { ReorderButtons } from '@/components/shared/ReorderButtons';
import { StatusDot } from '@/components/shared/StatusDot';

interface ProjectsTableProps {
  projects: Project[];
  onSelectProject: (project: Project) => void;
  onRename: (project: Project) => void;
  onManageSolutions: (project: Project) => void;
  onDuplicate: (project: Project) => void;
  onToggleStatus: (project: Project) => void;
  busyProjectId?: string | null;
  canReorder?: boolean;
  reorderBusy?: boolean;
  onMove?: (projectId: string, direction: -1 | 1) => void;
}

export function ProjectsTable({
  projects,
  onSelectProject,
  onRename,
  onManageSolutions,
  onDuplicate,
  onToggleStatus,
  busyProjectId = null,
  canReorder = false,
  reorderBusy = false,
  onMove,
}: ProjectsTableProps) {
  const { userProfile } = useAuth();
  const { userProjectPermissions, deleteProject } = useProject();
  const navigate = useNavigate();
  const isAdmin = userProfile?.role === 'admin';

  const canManageAccess = (project: Project) => {
    if (!userProfile) return false;
    if (userProfile.role === 'admin') return true;
    if (project.created_by === userProfile.id) return true;
    const permissions = userProjectPermissions[project.id] || [];
    return permissions.includes('admin') || permissions.includes('manage_access');
  };

  const handleRowClick = (project: Project) => {
    onSelectProject(project);
    navigate(`/projects/${project.id}/overview`);
  };

  const handleCopyId = (e: React.MouseEvent, projectId: string) => {
    e.stopPropagation();
    void copyText(projectId)
      .then(() => toast.success('Project ID copied to clipboard'))
      .catch(() => toast.error('Could not copy project ID'));
  };

  const handleRename = (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    if (!isAdmin) {
      toast.error('Only administrators can rename projects');
      return;
    }
    onRename(project);
  };

  const handleManageSolutions = (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    if (!isAdmin) {
      toast.error('Only administrators can add or remove solutions');
      return;
    }
    onManageSolutions(project);
  };

  const handleDeleteProject = async (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    if (!isAdmin) {
      toast.error('Only administrators can delete projects');
      return;
    }

    const confirmMessage = `Are you sure you want to delete "${project.name}"? This action cannot be undone and will delete all forms, workflows, and reports in this project.`;
    if (!window.confirm(confirmMessage)) {
      return;
    }

    try {
      await deleteProject(project.id);
      toast.success('Project deleted successfully');
    } catch (error) {
      console.error('Error deleting project:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to delete project');
    }
  };

  const actionsFor = (project: Project, compact = false) => (
    <ProjectRowActions
      project={project}
      canManageAccess={canManageAccess(project)}
      isAdmin={isAdmin}
      compact={compact}
      onCopyId={handleCopyId}
      busy={busyProjectId === project.id}
      onRename={handleRename}
      onManageSolutions={handleManageSolutions}
      onDuplicate={(event, item) => {
        event.stopPropagation();
        onDuplicate(item);
      }}
      onToggleStatus={(event, item) => {
        event.stopPropagation();
        onToggleStatus(item);
      }}
      onDelete={handleDeleteProject}
    />
  );

  if (projects.length === 0) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <div className="text-muted-foreground">No projects found or you don't have access to any projects</div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div>
        <div className="sm:hidden space-y-3">
          {projects.map((project, index) => {
            const showActions = canManageAccess(project) || isAdmin;
            return (
              <Card
                key={project.id}
                className="cursor-pointer hover:bg-muted/30 transition-colors"
                onClick={() => handleRowClick(project)}
              >
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      {canReorder && onMove && (
                        <ReorderButtons
                          canMoveUp={index > 0}
                          canMoveDown={index < projects.length - 1}
                          disabled={reorderBusy}
                          onMoveUp={() => onMove(project.id, -1)}
                          onMoveDown={() => onMove(project.id, 1)}
                        />
                      )}
                      <StatusDot status={project.status} className="mt-1.5" />
                      <div className="min-w-0 flex-1">
                        <OpenLink to={`/projects/${project.id}/overview`} className="font-medium truncate">{project.name}</OpenLink>
                        {project.description && (
                          <div className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{project.description}</div>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <Badge className={`text-xs capitalize ${activeInactiveBadgeClass(project.status)}`}>{project.status}</Badge>
                    <span className="text-muted-foreground flex items-center gap-1">
                      <Calendar className="icon-xs" />
                      {format(new Date(project.created_at), 'MMM d, yyyy')}
                    </span>
                  </div>
                  {showActions && (
                    <div className="flex items-center gap-1 pt-1 border-t" onClick={(event) => event.stopPropagation()}>
                      {actionsFor(project, true)}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>

        <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {canReorder && <TableHead className="w-10" />}
              <TableHead>Project Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created Date</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.map((project, index) => {
              const showActions = canManageAccess(project) || isAdmin;

              return (
                <TableRow
                  key={project.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => handleRowClick(project)}
                >
                  {canReorder && onMove && (
                    <TableCell className="w-10 pr-0">
                      <ReorderButtons
                        canMoveUp={index > 0}
                        canMoveDown={index < projects.length - 1}
                        disabled={reorderBusy}
                        onMoveUp={() => onMove(project.id, -1)}
                        onMoveDown={() => onMove(project.id, 1)}
                      />
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="flex items-start gap-2">
                      <StatusDot status={project.status} className="mt-1.5" />
                      <div>
                        <OpenLink to={`/projects/${project.id}/overview`}>{project.name}</OpenLink>
                        {project.description && (
                          <div className="text-sm text-muted-foreground">
                            {project.description}
                          </div>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge className={activeInactiveBadgeClass(project.status)}>
                      <span className="capitalize">{project.status}</span>
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Calendar className="icon-md text-muted-foreground" />
                      <span className="text-sm">
                        {format(new Date(project.created_at), 'MMM d, yyyy')}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2" onClick={(event) => event.stopPropagation()}>
                      {showActions ? (
                        actionsFor(project)
                      ) : (
                        <span className="text-xs text-muted-foreground">Limited access</span>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </div>
    </div>
  );
}
