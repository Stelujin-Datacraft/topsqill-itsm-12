
import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useProject } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { Project } from '@/types/project';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { 
  ArrowLeft, 
  Shield, 
  Users, 
  Calendar, 
  User,
  FileText,
  Boxes,
  Trash2,
  Plus,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { solutionColor } from '@/lib/solutions/solutionBoard';
import { format } from 'date-fns';
import DashboardLayout from '@/components/DashboardLayout';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { backend as supabase } from '@/services/api';
import { toast } from 'sonner';

interface ProjectUser {
  id: string;
  email: string;
  first_name?: string;
  last_name?: string;
  role: string;
}

interface ProjectSolution {
  id: string;
  name: string;
  description: string | null;
  color: string;
  formCount: number;
}

export default function ProjectOverview() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { projects, getProjectUsers, loadProjects, setCurrentProject } = useProject();
  const { userProfile } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [teamMembers, setTeamMembers] = useState<ProjectUser[]>([]);
  const [solutions, setSolutions] = useState<ProjectSolution[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [creatorEmail, setCreatorEmail] = useState<string>('');
  const { isProjectAdmin, isOrgAdmin } = useUnifiedAccessControl(projectId);

  useEffect(() => {
    if (projectId && projects.length > 0) {
      const foundProject = projects.find(p => p.id === projectId);
      setProject(foundProject || null);
      
      if (foundProject) {
        setCurrentProject(foundProject);
        loadTeamMembers(foundProject.id);
        loadCreatorEmail(foundProject.created_by);
        loadProjectAssets(foundProject.id);
      }
    }
    setLoading(false);
  }, [projectId, projects]);

  const loadProjectAssets = async (id: string) => {
    setAssetsLoading(true);
    try {
      const { data: solutionsData, error: solutionsError } = await supabase
        .from('solutions')
        .select('id, name, description, color')
        .eq('project_id', id)
        .order('name', { ascending: true });

      if (solutionsError) {
        console.error('Error loading solutions:', solutionsError);
        setSolutions([]);
        return;
      }

      const rows = solutionsData || [];
      const ids = rows.map((row) => row.id);
      const formCountBySolution = new Map<string, number>();
      if (ids.length) {
        const { data: links, error: linksError } = await supabase
          .from('solution_forms')
          .select('solution_id')
          .in('solution_id', ids);
        if (linksError) {
          console.error('Error loading solution forms:', linksError);
        } else {
          for (const link of links || []) {
            formCountBySolution.set(link.solution_id, (formCountBySolution.get(link.solution_id) || 0) + 1);
          }
        }
      }

      setSolutions(
        rows.map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description,
          color: row.color || 'teal',
          formCount: formCountBySolution.get(row.id) || 0,
        })),
      );
    } catch (error) {
      console.error('Error loading project solutions:', error);
      setSolutions([]);
    } finally {
      setAssetsLoading(false);
    }
  };

  const loadTeamMembers = async (id: string) => {
    try {
      const users = await getProjectUsers(id);
      setTeamMembers(users);
    } catch (error) {
      console.error('Error loading team members:', error);
    }
  };

  const loadCreatorEmail = async (creatorId: string) => {
    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('email')
        .eq('id', creatorId)
        .single();

      if (error) {
        console.error('Error loading creator email:', error);
        setCreatorEmail(creatorId); // fallback to ID
      } else {
        setCreatorEmail(data.email);
      }
    } catch (error) {
      console.error('Error loading creator email:', error);
      setCreatorEmail(creatorId); // fallback to ID
    }
  };

  const canDeleteProject = () => {
    return isProjectAdmin || isOrgAdmin;
  };

  const handleManageAccess = () => {
    if (project) {
      console.log('Navigating to access management for project:', project.id);
      navigate(`/projects/${project.id}/access`);
    }
  };

  const handleDeleteProject = async () => {
    if (!project) return;

    const confirmMessage = `Are you sure you want to delete "${project.name}"? This action cannot be undone and will delete the solutions and forms in this project.`;
    
    if (!window.confirm(confirmMessage)) {
      return;
    }

    try {
      setDeleting(true);

      // Delete the project
      const { error } = await supabase
        .from('projects')
        .delete()
        .eq('id', project.id);

      if (error) {
        console.error('Error deleting project:', error);
        toast.error('Failed to delete project');
        return;
      }

      toast.success('Project deleted successfully');
      
      // Refresh the projects list and navigate
      await loadProjects();
      navigate('/projects');
    } catch (error) {
      console.error('Error deleting project:', error);
      toast.error('An unexpected error occurred');
    } finally {
      setDeleting(false);
    }
  };

  const getInitials = (firstName?: string, lastName?: string, email?: string) => {
    if (firstName && lastName) {
      return `${firstName[0]}${lastName[0]}`.toUpperCase();
    }
    if (firstName) {
      return firstName[0].toUpperCase();
    }
    if (email) {
      return email[0].toUpperCase();
    }
    return '?';
  };

  if (loading) {
    return (
      <DashboardLayout title="Project Overview">
        <div className="flex items-center justify-center h-64">
          <div className="text-muted-foreground">Loading project...</div>
        </div>
      </DashboardLayout>
    );
  }

  if (!project) {
    return (
      <DashboardLayout title="Project Not Found">
        <Card>
          <CardContent className="p-8 text-center">
            <div className="text-muted-foreground mb-4">Project not found</div>
            <Button onClick={() => navigate('/projects')}>
              <ArrowLeft className="icon-md mr-2" />
              Back to Projects
            </Button>
          </CardContent>
        </Card>
      </DashboardLayout>
    );
  }

  const hasAdminAccess = isProjectAdmin || isOrgAdmin;
  const canDelete = canDeleteProject();

  return (
    <DashboardLayout 
      title={project.name}
      actions={
        <div className="flex items-center gap-2">
          {hasAdminAccess && (
            <Button onClick={handleManageAccess}>
              <Shield className="icon-md mr-2" />
              Manage Access
            </Button>
          )}
          {canDelete && (
            <Button 
              variant="destructive" 
              onClick={handleDeleteProject}
              disabled={deleting}
            >
              <Trash2 className="icon-md mr-2" />
              {deleting ? 'Deleting...' : 'Delete Project'}
            </Button>
          )}
          <Button variant="outline" onClick={() => navigate('/projects')}>
            <ArrowLeft className="icon-md mr-2" />
            Back to Projects
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Debug Info - Remove in production */}
        {/* {process.env.NODE_ENV === 'development' && (
          <Card className="border-yellow-200 bg-yellow-50">
            <CardContent className="p-4">
              <div className="text-sm space-y-1">
                <div><strong>Debug Info:</strong></div>
                <div>Project ID: {project.id}</div>
                <div>Project Created By: {project.created_by}</div>
                <div>User ID: {userProfile?.id}</div>
                <div>User Role: {userProfile?.role}</div>
                <div>Has Admin Access: {hasAdminAccess ? 'Yes' : 'No'}</div>
                <div>Can Delete Project: {canDelete ? 'Yes' : 'No'}</div>
              </div>
            </CardContent>
          </Card>
        )} */}

        {/* Project Info */}
        <Card>
          <CardHeader>
            <CardTitle>Project Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label className="text-sm font-medium text-muted-foreground">Status</label>
                <div className="flex items-center gap-2 mt-1">
                  <Badge variant={project.status === 'active' ? 'default' : 'secondary'}>
                    {project.status}
                  </Badge>
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-muted-foreground">Created By</label>
                <div className="flex items-center gap-2 mt-1">
                  <User className="icon-md text-muted-foreground" />
                  <span className="text-sm">{creatorEmail || project.created_by}</span>
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-muted-foreground">Created Date</label>
                <div className="flex items-center gap-2 mt-1">
                  <Calendar className="icon-md text-muted-foreground" />
                  <span className="text-sm">
                    {format(new Date(project.created_at), 'MMM d, yyyy')}
                  </span>
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-muted-foreground">Team Size</label>
                <div className="flex items-center gap-2 mt-1">
                  <Users className="icon-md text-muted-foreground" />
                  <span className="text-sm">{teamMembers.length} members</span>
                </div>
              </div>
            </div>
            {project.description && (
              <div>
                <label className="text-sm font-medium text-muted-foreground">Description</label>
                <p className="mt-1 text-sm">{project.description}</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Team Members */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="icon-lg" />
              Team Members
            </CardTitle>
          </CardHeader>
          <CardContent>
            {teamMembers.length > 0 ? (
              <div className="space-y-3">
                {teamMembers.map((member) => (
                  <div key={member.id} className="flex items-center justify-between p-3 border rounded-lg">
                    <div className="flex items-center gap-3">
                      <Avatar className="size-8">
                        <AvatarFallback>
                          {getInitials(member.first_name, member.last_name, member.email)}
                        </AvatarFallback>
                      </Avatar>
                      <div>
                        <div className="font-medium">
                          {member.first_name && member.last_name
                            ? `${member.first_name} ${member.last_name}`
                            : member.email
                          }
                        </div>
                        <div className="text-sm text-muted-foreground">{member.email}</div>
                      </div>
                    </div>
                    <Badge variant="outline">{member.role}</Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-4 text-muted-foreground">
                No team members found
              </div>
            )}
          </CardContent>
        </Card>

        {/* Solutions in this project */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <Boxes className="icon-lg" />
              Solutions
            </CardTitle>
            <Button variant="outline" size="sm" onClick={() => navigate('/form-solutions')}>
              View all
            </Button>
          </CardHeader>
          <CardContent>
            {assetsLoading ? (
              <div className="flex items-center justify-center py-8">
                <div className="animate-spin h-6 w-6 border-2 border-primary border-t-transparent rounded-full" />
              </div>
            ) : solutions.length > 0 ? (
              <div className="space-y-3">
                {solutions.map((solution) => (
                  <button
                    key={solution.id}
                    type="button"
                    onClick={() => navigate(`/form-solutions/${solution.id}`)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left hover:bg-muted/50"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={cn('size-3 shrink-0 rounded-full', solutionColor(solution.color).dot)} />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{solution.name}</div>
                        {solution.description && (
                          <div className="truncate text-sm text-muted-foreground">{solution.description}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
                      <FileText className="icon-md" />
                      {solution.formCount} {solution.formCount === 1 ? 'form' : 'forms'}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-muted-foreground">
                <Boxes className="mx-auto mb-2 size-8 text-muted-foreground/50" />
                <p>No solutions in this project yet.</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate('/form-solutions')}>
                  <Plus className="icon-md mr-1" />
                  Create solution
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
