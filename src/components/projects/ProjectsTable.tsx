
import React from 'react';
import { useProject } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { Project } from '@/types/project';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { OpenLink } from '@/components/shared/OpenLink';
import { 
  Settings, 
  Shield, 
  Eye, 
  Calendar,
  User,
  CheckCircle,
  AlertCircle,
  Trash2,
  Copy
} from 'lucide-react';
import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { backend as supabase } from '@/services/api';
import { toast } from 'sonner';

interface ProjectsTableProps {
  projects: Project[];
  currentProject: Project | null;
  onSelectProject: (project: Project) => void;
  onManageAccess: (project: Project) => void;
  onManageSettings: (project: Project) => void;
}

export function ProjectsTable({ 
  projects, 
  currentProject, 
  onSelectProject, 
  onManageAccess, 
  onManageSettings 
}: ProjectsTableProps) {
  const { userProfile } = useAuth();
  const { userProjectPermissions, loadProjects } = useProject();
  const navigate = useNavigate();

  const getUserProjectRole = (project: Project) => {
    if (!userProfile) return 'No Access';
    
    // Check if user is organization admin
    if (userProfile.role === 'admin') {
      return 'Organization Admin';
    }
    
    // Check if user is project creator
    if (project.created_by === userProfile.id) {
      return 'Project Creator';
    }
    
    // Check permissions from context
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

  const canManageProject = (project: Project) => {
    if (!userProfile) return false;
    
    // Organization admin can manage all projects
    if (userProfile.role === 'admin') return true;
    
    // Project creator can manage their project
    if (project.created_by === userProfile.id) return true;
    
    // Check if user has admin permissions on this project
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
    console.log('Navigating to access management for project:', project.id);
    navigate(`/projects/${project.id}/access`);
  };

  const handleManageSettings = (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    console.log('Navigating to settings for project:', project.id);
    // For now, just show console log since settings page isn't implemented
    console.log('Settings page not yet implemented for project:', project.id);
  };
  const handleCopyId = (e: React.MouseEvent, projectId: string) => {
    e.stopPropagation();
    navigator.clipboard.writeText(projectId);
    toast.success('Project ID copied to clipboard');
  };

  const handleDeleteProject = async (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    
    const confirmMessage = `Are you sure you want to delete "${project.name}"? This action cannot be undone and will delete all forms, workflows, and reports in this project.`;
    
    if (!window.confirm(confirmMessage)) {
      return;
    }

    try {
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
      
      // Refresh the projects list
      await loadProjects();
    } catch (error) {
      console.error('Error deleting project:', error);
      toast.error('An unexpected error occurred');
    }
  };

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
    <Card>
      <CardHeader>
        <CardTitle>Your Projects</CardTitle>
      </CardHeader>
      <CardContent>
        {/* Mobile cards */}
        <div className="sm:hidden space-y-3">
          {projects.map((project) => {
            const userRole = getUserProjectRole(project);
            const canManage = canManageProject(project);
            const isCurrent = currentProject?.id === project.id;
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
                  {canManage && (
                    <div className="flex items-center gap-1 pt-1 border-t">
                      <Button size="sm" variant="ghost" className="h-8 px-2" onClick={(e) => handleCopyId(e, project.id)} title="Copy ID">
                        <Copy className="icon-md text-module-relationship" />
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8 px-2" onClick={(e) => handleManageAccess(e, project)} title="Access">
                        <Shield className="icon-md text-module-compliance" />
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8 px-2 ml-auto" onClick={(e) => handleDeleteProject(e, project)} title="Delete">
                        <Trash2 className="icon-md text-module-compliance" />
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Desktop table */}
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
              const canManage = canManageProject(project);
              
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
                    <div className="flex items-center gap-2">
                      {canManage ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(e) => handleCopyId(e, project.id)}
                            title="Copy Project ID"
                          >
                            <Copy className="icon-md text-module-relationship" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(e) => handleManageAccess(e, project)}
                            title="Manage Access"
                          >
                            <Shield className="icon-md text-module-forms" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(e) => handleDeleteProject(e, project)}
                            title="Delete Project"
                            className="text-primary hover:text-primary"
                          >
                            <Trash2 className="icon-md text-module-compliance" />
                          </Button>
                        </>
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
      </CardContent>
    </Card>
  );
}
