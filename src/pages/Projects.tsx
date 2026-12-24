import React, { useState } from 'react';
import { useProject } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '@/components/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CreateProjectDialog } from '@/components/projects/CreateProjectDialog';
import { ProjectsTable } from '@/components/projects/ProjectsTable';
import { Project } from '@/types/project';
import { PagePanel } from '@/components/shared/PagePanel';
import { PageSearch } from '@/components/shared/PageSearch';
import { PageToolbar } from '@/components/shared/PageToolbar';
import { StatusKanban } from '@/components/shared/StatusKanban';
import { ViewModeToggle, type ViewMode } from '@/components/shared/ViewModeToggle';
import { OpenLink } from '@/components/shared/OpenLink';
import { Calendar } from 'lucide-react';
import { format } from 'date-fns';

const Projects = () => {
  const { projects, loading, setCurrentProject, currentProject } = useProject();
  const { userProfile } = useAuth();
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');

  const canCreateProject = userProfile?.role === 'admin';

  const handleSelectProject = (project: Project) => {
    setCurrentProject(project);
  };

  const handleManageAccess = (project: Project) => {
    navigate(`/projects/${project.id}/access`);
  };

  const handleManageSettings = (_project: Project) => {
    // Navigate to settings page when implemented
  };

  const handleProjectCreated = (_projectId: string) => {};

  const filteredProjects = projects.filter((project) => {
    const term = searchTerm.toLowerCase();
    return (
      project.name.toLowerCase().includes(term) ||
      project.description?.toLowerCase().includes(term)
    );
  });

  const renderProjectCard = (project: Project) => (
    <Card key={project.id} className="min-w-0 cursor-pointer overflow-hidden transition-shadow hover:shadow-md" onClick={() => handleSelectProject(project)}>
      <CardHeader className="space-y-2">
        <CardTitle className="text-lg leading-snug">
          <OpenLink to={`/projects/${project.id}/access`}>{project.name}</OpenLink>
        </CardTitle>
        {project.description && <p className="line-clamp-2 text-sm text-muted-foreground">{project.description}</p>}
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
        <span className="flex items-center gap-1">
          <Calendar className="h-3 w-3" />
          {format(new Date(project.created_at), 'MMM d, yyyy')}
        </span>
        <Badge variant={project.status === 'active' ? 'default' : 'secondary'}>{project.status}</Badge>
      </CardContent>
    </Card>
  );

  return (
    <DashboardLayout
      title="Projects"
      description="Manage your projects and collaborate with team members"
      actions={canCreateProject ? <CreateProjectDialog onProjectCreated={handleProjectCreated} /> : undefined}
    >
      <PagePanel>
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold">Your Projects</h2>
            <p className="text-sm text-muted-foreground">
              {filteredProjects.length} {filteredProjects.length === 1 ? 'project' : 'projects'}
              {searchTerm && ` matching "${searchTerm}"`}
            </p>
          </div>
        </div>
        <PageToolbar
          left={<ViewModeToggle value={viewMode} onChange={setViewMode} />}
          right={<PageSearch value={searchTerm} onChange={setSearchTerm} placeholder="Search projects by name or description..." />}
        />
        {loading ? (
          <div className="flex h-32 items-center justify-center">
            <div className="text-muted-foreground">Loading projects...</div>
          </div>
        ) : filteredProjects.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">No projects match your search.</p>
        ) : viewMode === 'list' ? (
          <ProjectsTable
            projects={filteredProjects}
            currentProject={currentProject}
            onSelectProject={handleSelectProject}
            onManageAccess={handleManageAccess}
            onManageSettings={handleManageSettings}
          />
        ) : viewMode === 'kanban' ? (
          <StatusKanban
            columns={[
              { key: 'active', label: 'Active', items: filteredProjects.filter((project) => project.status === 'active') },
              { key: 'archived', label: 'Archived', items: filteredProjects.filter((project) => project.status === 'archived') },
            ]}
            renderItem={renderProjectCard}
          />
        ) : (
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {filteredProjects.map((project) => renderProjectCard(project))}
          </div>
        )}
      </PagePanel>
    </DashboardLayout>
  );
};

export default Projects;
