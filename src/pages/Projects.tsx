import { useState, type MouseEvent } from 'react';
import { useProject } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import DashboardLayout from '@/components/DashboardLayout';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CreateProjectDialog } from '@/components/projects/CreateProjectDialog';
import { ProjectsTable } from '@/components/projects/ProjectsTable';
import { RenameProjectDialog } from '@/components/projects/RenameProjectDialog';
import { ProjectSolutionsDialog } from '@/components/projects/ProjectSolutionsDialog';
import { ProjectRowActions } from '@/components/projects/ProjectRowActions';
import { Project } from '@/types/project';
import { PagePanel } from '@/components/shared/PagePanel';
import { PageSearch } from '@/components/shared/PageSearch';
import { PageToolbar } from '@/components/shared/PageToolbar';
import { ViewModeToggle, type ViewMode } from '@/components/shared/ViewModeToggle';
import { OpenLink } from '@/components/shared/OpenLink';
import { Calendar } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { copyText } from '@/lib/copyText';
import { activeInactiveBadgeClass } from '@/lib/statusBadge';
import { ReorderButtons } from '@/components/shared/ReorderButtons';
import { StatusDot } from '@/components/shared/StatusDot';
import { useListReorder } from '@/hooks/useListReorder';

const Projects = () => {
  const { projects, loading, setCurrentProject, deleteProject, duplicateProject, setProjectStatus, userProjectPermissions, loadProjects } = useProject();
  const { busy: reorderBusy, move: moveProject } = useListReorder('projects', loadProjects);
  const { userProfile } = useAuth();
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [renameTarget, setRenameTarget] = useState<Project | null>(null);
  const [solutionsTarget, setSolutionsTarget] = useState<Project | null>(null);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);

  const isAdmin = userProfile?.role === 'admin';

  const handleSelectProject = (project: Project) => {
    setCurrentProject(project);
  };

  const handleProjectCreated = (_projectId: string) => {};

  const canManageAccess = (project: Project) => {
    if (!userProfile) return false;
    if (userProfile.role === 'admin') return true;
    if (project.created_by === userProfile.id) return true;
    const permissions = userProjectPermissions[project.id] || [];
    return permissions.includes('admin') || permissions.includes('manage_access');
  };

  const handleCopyId = (event: MouseEvent, projectId: string) => {
    event.stopPropagation();
    void copyText(projectId)
      .then(() => toast.success('Project ID copied to clipboard'))
      .catch(() => toast.error('Could not copy project ID'));
  };

  const handleRenameClick = (event: MouseEvent, project: Project) => {
    event.stopPropagation();
    if (!isAdmin) {
      toast.error('Only administrators can rename projects');
      return;
    }
    setRenameTarget(project);
  };

  const handleSolutionsClick = (event: MouseEvent, project: Project) => {
    event.stopPropagation();
    if (!isAdmin) {
      toast.error('Only administrators can select or remove solutions');
      return;
    }
    setSolutionsTarget(project);
  };

  const handleDuplicateClick = async (event: MouseEvent, project: Project) => {
    event.stopPropagation();
    if (!isAdmin) {
      toast.error('Only administrators can duplicate projects');
      return;
    }
    setBusyProjectId(project.id);
    try {
      const created = await duplicateProject(project.id);
      toast.success(`Project "${created.name}" duplicated`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to duplicate project');
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleToggleStatus = async (event: MouseEvent, project: Project) => {
    event.stopPropagation();
    if (!isAdmin) {
      toast.error('Only administrators can change project status');
      return;
    }
    const nextStatus = project.status === 'inactive' ? 'active' : 'inactive';
    setBusyProjectId(project.id);
    try {
      await setProjectStatus(project.id, nextStatus);
      toast.success(nextStatus === 'inactive' ? 'Project marked inactive' : 'Project activated');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update project status');
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleDeleteClick = async (event: MouseEvent, project: Project) => {
    event.stopPropagation();
    if (!isAdmin) {
      toast.error('Only administrators can delete projects');
      return;
    }
    const confirmMessage = `Are you sure you want to delete "${project.name}"? This action cannot be undone and will delete all forms, workflows, and reports in this project.`;
    if (!window.confirm(confirmMessage)) return;
    try {
      await deleteProject(project.id);
      toast.success('Project deleted successfully');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete project');
    }
  };

  const filteredProjects = projects.filter((project) => {
    const term = searchTerm.toLowerCase();
    return (
      project.name.toLowerCase().includes(term) ||
      project.description?.toLowerCase().includes(term)
    );
  });
  const canReorder = isAdmin && !searchTerm.trim() && projects.length > 1;
  const projectIds = projects.map((project) => project.id);

  const renderProjectCard = (project: Project) => (
    <Card key={project.id} className="min-w-0 cursor-pointer overflow-hidden transition-shadow hover:shadow-md" onClick={() => handleSelectProject(project)}>
      <CardHeader className="space-y-2">
        <CardTitle className="flex items-center gap-2 text-lg leading-snug">
          {canReorder && (
            <ReorderButtons
              canMoveUp={projectIds.indexOf(project.id) > 0}
              canMoveDown={projectIds.indexOf(project.id) < projectIds.length - 1}
              disabled={reorderBusy}
              onMoveUp={() => void moveProject(projectIds, projectIds.indexOf(project.id), -1)}
              onMoveDown={() => void moveProject(projectIds, projectIds.indexOf(project.id), 1)}
            />
          )}
          <StatusDot status={project.status} />
          <OpenLink to={`/projects/${project.id}/access`}>{project.name}</OpenLink>
        </CardTitle>
        {project.description && <p className="line-clamp-2 text-sm text-muted-foreground">{project.description}</p>}
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span className="flex items-center gap-1">
            <Calendar className="h-3 w-3" />
            {format(new Date(project.created_at), 'MMM d, yyyy')}
          </span>
          <Badge className={`capitalize ${activeInactiveBadgeClass(project.status)}`}>{project.status}</Badge>
        </div>
        {(canManageAccess(project) || isAdmin) && (
          <div onClick={(event) => event.stopPropagation()}>
            <ProjectRowActions
              project={project}
              canManageAccess={canManageAccess(project)}
              isAdmin={isAdmin}
              busy={busyProjectId === project.id}
              onCopyId={handleCopyId}
              onDuplicate={handleDuplicateClick}
              onRename={handleRenameClick}
              onManageSolutions={handleSolutionsClick}
              onToggleStatus={handleToggleStatus}
              onDelete={handleDeleteClick}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );

  return (
    <DashboardLayout
      title="Projects"
      description="Manage your projects and collaborate with team members"
      actions={isAdmin ? <CreateProjectDialog onProjectCreated={handleProjectCreated} /> : undefined}
    >
      <PagePanel>
        <PageToolbar
          left={<ViewModeToggle value={viewMode} onChange={setViewMode} />}
          right={(
            <>
              <span className="whitespace-nowrap text-sm text-muted-foreground">
                {filteredProjects.length} {filteredProjects.length === 1 ? 'project' : 'projects'}
              </span>
              <PageSearch value={searchTerm} onChange={setSearchTerm} placeholder="Search projects" />
            </>
          )}
        />
        {loading ? (
          <div className="flex h-32 items-center justify-center">
            <div className="text-muted-foreground">Loading projects...</div>
          </div>
        ) : filteredProjects.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">
            {projects.length === 0 && isAdmin
              ? 'No projects yet. Use Create Project to add one.'
              : 'No projects match your search.'}
          </p>
        ) : viewMode === 'list' ? (
          <ProjectsTable
            projects={filteredProjects}
            onSelectProject={handleSelectProject}
            onRename={setRenameTarget}
            onManageSolutions={setSolutionsTarget}
            onDuplicate={(project) => {
              void handleDuplicateClick({ stopPropagation() {} } as MouseEvent, project);
            }}
            onToggleStatus={(project) => {
              void handleToggleStatus({ stopPropagation() {} } as MouseEvent, project);
            }}
            busyProjectId={busyProjectId}
            canReorder={canReorder}
            reorderBusy={reorderBusy}
            onMove={(projectId, direction) => {
              void moveProject(projectIds, projectIds.indexOf(projectId), direction);
            }}
          />
        ) : (
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {filteredProjects.map((project) => renderProjectCard(project))}
          </div>
        )}
      </PagePanel>
      <RenameProjectDialog
        project={renameTarget}
        open={!!renameTarget}
        onOpenChange={(open) => !open && setRenameTarget(null)}
      />
      <ProjectSolutionsDialog
        project={solutionsTarget}
        open={!!solutionsTarget}
        onOpenChange={(open) => !open && setSolutionsTarget(null)}
      />
    </DashboardLayout>
  );
};

export default Projects;
