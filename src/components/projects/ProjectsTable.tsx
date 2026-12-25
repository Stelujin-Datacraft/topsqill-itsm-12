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
import {
  Eye,
  Calendar,
  User,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';
import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

interface ProjectsTableProps {
  projects: Project[];
  currentProject: Project | null;
  onSelectProject: (project: Project) => void;
  onManageAccess: (project: Project) => void;
  onManageSettings: (project: Project) => void;
  onRename: (project: Project) => void;
  onManageSolutions: (project: Project) => void;
}

export function ProjectsTable({
  projects,
  currentProject,
  onSelectProject,
  onRename,
  onManageSolutions,
}: ProjectsTableProps) {
  const { userProfile } = useAuth();
  const { userProjectPermissions, deleteProject } = useProject();
  const navigate = useNavigate();
  const isAdmin = userProfile?.role === 'admin';

  const getUserProjectRole = (project: Project) => {
    if (!userProfile) return 'No Access';

    if (userProfile.role === 'admin') {
      return 'Organization Admin';
    }

    if (project.created_by === userProfile.id) {
      return 'Project Creator';
    }

    const permissions = userProjectPermissions[project.id] || [];
    if (permissions.includes('admin')) {
      return 'Project Admin';
    } else if (permissions.includes('editor')) {
      return 'Project Editor';
    } else if (permissions.includes('viewer')) {
      return 'Project Viewer';
    }

    return 'Member';
  };

  const canManageAccess = (project: Project) => {
    if (!userProfile) return false;
    if (userProfile.role === 'admin') return true;
    if (project.created_by === userProfile.id) return true;
    const permissions = userProjectPermissions[project.id] || [];
    return permissions.includes('admin') || permissions.includes('manage_access');
  };

  const getStatusIcon = (status: string) => {
    return status === 'active' ? (
      <CheckCircle className="icon-md text-success" />
    ) : (
      <AlertCircle className="icon-md text-warning" />
    );
  };

  const handleRowClick = (project: Project) => {
    onSelectProject(project);
    navigate(`/projects/${project.id}/overview`);
  };

  const handleManageAccess = (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    navigate(`/projects/${project.id}/access`);
  };

  const handleCopyId = (e: React.MouseEvent, projectId: string) => {
    e.stopPropagation();
    navigator.clipboard.writeText(projectId);
    toast.success('Project ID copied to clipboard');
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
      onManageAccess={handleManageAccess}
      onRename={handleRename}
      onManageSolutions={handleManageSolutions}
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
          {projects.map((project) => {
            const userRole = getUserProjectRole(project);
            const isCurrent = currentProject?.id === project.id;
            const showActions = canManageAccess(project) || isAdmin;
            return (
              <Card
                key={project.id}
                className={`cursor-pointer hover:bg-muted/30 transition-colors ${isCurrent ? 'border-primary/50 bg-primary/5' : ''}`}
                onClick={() => handleRowClick(project)}
              >
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <OpenLink to={`/projects/${project.id}/overview`} className="font-medium truncate">{project.name}</OpenLink>
                      {project.description && (
                        <div className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{project.description}</div>
                      )}
                    </div>
                    {isCurrent && (
                      <Badge variant="outline" className="shrink-0 text-xs">
                        <Eye className="icon-xs mr-1" />Current
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <div className="flex items-center gap-1">
                      {getStatusIcon(project.status)}
                      <Badge variant={project.status === 'active' ? 'default' : 'secondary'} className="text-xs">{project.status}</Badge>
                    </div>
                    <Badge variant="outline" className="text-xs">{userRole}</Badge>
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
              <TableHead>Project Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Your Role</TableHead>
              <TableHead>Created Date</TableHead>
              <TableHead>Selected</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.map((project) => {
              const userRole = getUserProjectRole(project);
              const showActions = canManageAccess(project) || isAdmin;

              return (
                <TableRow
                  key={project.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => handleRowClick(project)}
                >
                  <TableCell>
                    <div>
                      <OpenLink to={`/projects/${project.id}/overview`}>{project.name}</OpenLink>
                      {project.description && (
                        <div className="text-sm text-muted-foreground">
                          {project.description}
                        </div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      {getStatusIcon(project.status)}
                      <Badge variant={project.status === 'active' ? 'default' : 'secondary'}>
                        {project.status}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <User className="icon-md text-muted-foreground" />
                      <Badge
                        variant={userRole.includes('Admin') ? 'default' : 'outline'}
                        className={
        userRole.includes('Admin')
          ? 'bg-primary/10 text-foreground hover:bg-primary/20'
          : userRole.includes('Editor')
          ? 'bg-success/10 text-foreground hover:bg-success/20'
          : userRole.includes('Viewer')
          ? 'bg-warning/10 text-foreground hover:bg-warning/20'
          : 'bg-muted text-foreground hover:bg-muted/80'
      }
                      >
                        {userRole}
                      </Badge>
                    </div>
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
                    {currentProject?.id === project.id && (
                      <Badge variant="outline">
                        <Eye className="icon-xs mr-1" />
                        Current
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2" onClick={(event) => event.stopPropagation()}>
                      {showActions ? (
                        actionsFor(project)
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {userRole === 'No Access' ? 'No access' : 'Limited access'}
                        </span>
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
