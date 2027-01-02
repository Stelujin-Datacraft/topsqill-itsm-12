import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Plus, Edit, Trash2, Save, X, Shield, Users, FileText, Workflow, BarChart, FolderOpen, BookOpen, LayoutDashboard, Briefcase, AlertTriangle } from 'lucide-react';
import { useRoles, Role } from '@/hooks/useRoles';
import { fetchRolePermissions } from '@/lib/roles/fetchRolePermissions';
import { useCreateRole } from '@/hooks/useCreateRole';
import { useProject } from '@/contexts/ProjectContext';
import { useFormsData } from '@/hooks/useFormsData';
import { useWorkflowData } from '@/hooks/useWorkflowData';
import { useReports } from '@/hooks/useReports';
import { usePolicies } from '@/hooks/usePolicies';
import { useDashboards } from '@/hooks/useDashboards';
import { useSolutions } from '@/hooks/useSolutions';
import { groupFormsBySolution, groupSelectionState, solutionColor } from '@/lib/solutions/solutionBoard';
import { toast } from '@/hooks/use-toast';
import { backend as supabase } from '@/services/api';

interface ResourcePermissions {
  [key: string]: string[];
}

const RESOURCE_TYPES = [
  { id: 'dashboards', label: 'Dashboards & Reports', icon: LayoutDashboard },
  { id: 'forms', label: 'Forms', icon: FileText },
  { id: 'workflows', label: 'Workflows', icon: Workflow },
  { id: 'policies', label: 'Knowledge Base', icon: BookOpen },
];

export function CreateRolesTab() {
  const [isCreating, setIsCreating] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleDescription, setRoleDescription] = useState('');
  const [resourcePermissions, setResourcePermissions] = useState<ResourcePermissions>({});
  const [selectedAssetTypes, setSelectedAssetTypes] = useState<Record<string, string>>({});
  const [roleToDelete, setRoleToDelete] = useState<Role | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { roles, loading, refetchRoles } = useRoles();
  const { createRole, updateRole, loading: createLoading } = useCreateRole();
  const { projects, currentProject } = useProject();
  // Only show the currently-selected project when creating/editing a role
  const visibleProjects = currentProject
    ? projects.filter(p => p.id === currentProject.id)
    : [];
  const { forms } = useFormsData();
  const { workflows } = useWorkflowData();
  const { reports } = useReports();
  const { policies } = usePolicies();
  const { dashboards } = useDashboards();
  const { solutions, links: solutionLinks } = useSolutions();
  const handleStartCreate = () => {
    setIsCreating(true);
    setEditingRole(null);
    resetForm();
  };

  const handleStartEdit = (role: Role) => {
    setEditingRole(role);
    setIsCreating(false);
    setRoleName(role.name);
    setRoleDescription(role.description || '');
    
    // Convert role permissions to the expected format
    const perms: ResourcePermissions = {};
    const assetTypes: Record<string, string> = {};
    
    // Initialize asset type selections for each project - default to dashboards
    projects.forEach(project => {
      assetTypes[project.id] = 'dashboards';
    });
    
    // Process existing permissions from the role
    role.permissions.forEach(permission => {
      // Map database resource types to frontend resource types for the key
      let frontendResourceType: string;
      const resType = permission.resource_type as string;
      if (resType === 'form') {
        frontendResourceType = 'forms';
      } else if (resType === 'workflow') {
        frontendResourceType = 'workflows';
      } else if (resType === 'report') {
        frontendResourceType = 'reports';
      } else if (resType === 'policy') {
        frontendResourceType = 'policies';
      } else if (resType === 'project') {
        frontendResourceType = 'projects';
      } else if (resType === 'dashboard') {
        frontendResourceType = 'dashboards';
      } else {
        frontendResourceType = resType;
      }
      
      const key = `${frontendResourceType}:${permission.resource_id || 'all'}`;
      if (!perms[key]) {
        perms[key] = [];
      }
      perms[key].push(permission.permission_type);
      
      // Set asset type based on resource type if it's an asset-specific permission
      if (permission.resource_id && permission.resource_type !== 'project') {
        // Find which project this asset belongs to
        projects.forEach(project => {
          let assetExists = false;
          
          if (resType === 'form') {
            assetExists = forms.some(form => form.id === permission.resource_id && form.projectId === project.id);
            if (assetExists) assetTypes[project.id] = 'forms';
          } else if (resType === 'workflow') {
            assetExists = workflows.some(workflow => 
              workflow && typeof workflow === 'object' && 
              'id' in workflow && workflow.id === permission.resource_id &&
              'projectId' in workflow && String(workflow.projectId) === project.id
            );
            if (assetExists) assetTypes[project.id] = 'workflows';
          } else if (resType === 'report') {
            assetExists = reports.some(report => report.id === permission.resource_id && report.project_id === project.id);
            if (assetExists) assetTypes[project.id] = 'reports';
          } else if (resType === 'policy') {
            assetExists = policies.some(policy => policy.id === permission.resource_id && policy.project_id === project.id);
            if (assetExists) assetTypes[project.id] = 'policies';
          } else if (resType === 'dashboard') {
            assetExists = (dashboards as any[]).some(dashboard => dashboard.id === permission.resource_id && dashboard.project_id === project.id);
            if (assetExists) assetTypes[project.id] = 'dashboards';
          }
        });
      }
    });
    
    setResourcePermissions(perms);
    setSelectedAssetTypes(assetTypes);
  };

  const resetForm = () => {
    setRoleName('');
    setRoleDescription('');
    setResourcePermissions({});
    
    // Initialize asset type selections for each project
    const initialAssetTypes: Record<string, string> = {};
    projects.forEach(project => {
      initialAssetTypes[project.id] = 'dashboards';
    });
    setSelectedAssetTypes(initialAssetTypes);
  };

  const handleCancel = () => {
    setIsCreating(false);
    setEditingRole(null);
    resetForm();
  };

  const handlePermissionChange = (resourceType: string, resourceId: string, permission: string, checked: boolean) => {
    const key = `${resourceType}:${resourceId}`;
    setResourcePermissions(prev => {
      const updated = { ...prev };
      if (!updated[key]) {
        updated[key] = [];
      }
      
      if (checked) {
        if (!updated[key].includes(permission)) {
          updated[key] = [...updated[key], permission];
        }
      } else {
        updated[key] = updated[key].filter(p => p !== permission);
        if (updated[key].length === 0) {
          delete updated[key];
        }
      }
      
      return updated;
    });
  };

  const isPermissionChecked = (resourceType: string, resourceId: string, permission: string): boolean => {
    const key = `${resourceType}:${resourceId}`;
    return resourcePermissions[key]?.includes(permission) || false;
  };

  const handleAssetTypeChange = (projectId: string, assetType: string) => {
    setSelectedAssetTypes(prev => ({
      ...prev,
      [projectId]: assetType
    }));
  };

  const getAssetsForProject = (projectId: string, assetType: string) => {
    switch (assetType) {
      case 'dashboards':
        return (dashboards as any[]).filter(d => d.project_id === projectId).map(d => ({ id: d.id, name: d.name }));
      case 'forms':
        return forms.filter(form => form.projectId === projectId);
      case 'workflows':
        return workflows.filter(workflow => {
          if (workflow && typeof workflow === 'object' && 'projectId' in workflow) {
            return String(workflow.projectId) === projectId;
          }
          return false;
        });
      case 'reports':
        return reports.filter(report => report.project_id === projectId);
      case 'policies':
        return policies.filter(policy => policy.project_id === projectId).map(p => ({ id: p.id, name: p.name || p.policy_number || 'Untitled Policy' }));
      default:
        return [];
    }
  };

  const getReportsForDashboard = (dashboardId: string) => {
    return reports.filter(report => (report as any).dashboard_id === dashboardId);
  };

  const renderPermissionRow = (resourceType: string, asset: { id: string; name: string }, label?: string, forceHideCreate?: boolean) => {
    const readChecked = isPermissionChecked(resourceType, asset.id, 'read');
    const updateChecked = isPermissionChecked(resourceType, asset.id, 'update');
    const deleteChecked = isPermissionChecked(resourceType, asset.id, 'delete');
    const disableRead = updateChecked || deleteChecked;
    // Hide per-row Create checkbox for global/universal modules.
    // Creation of these is governed by a single global Create toggle in the section header.
    const hideCreate = forceHideCreate || ['dashboards', 'reports', 'policies', 'workflows'].includes(resourceType);

    return (
      <div key={asset.id} className="flex items-center justify-between p-2 border rounded">
        <div className="flex items-center gap-3">
          {label && <Badge variant="outline" className="text-xs">{label}</Badge>}
          <span className="text-sm">{asset.name}</span>
        </div>
        <div className="flex gap-4">
          {!hideCreate && (
            <div className="flex items-center space-x-2">
              <Checkbox checked={isPermissionChecked(resourceType, asset.id, 'create')} onCheckedChange={(checked) => { if (checked && !readChecked) handlePermissionChange(resourceType, asset.id, 'read', true); handlePermissionChange(resourceType, asset.id, 'create', checked as boolean); }} />
              <Label className="text-sm">Create</Label>
            </div>
          )}
          <div className="flex items-center space-x-2">
            <Checkbox checked={readChecked} onCheckedChange={(checked) => handlePermissionChange(resourceType, asset.id, 'read', checked as boolean)} disabled={disableRead} />
            <Label className="text-sm">Read</Label>
          </div>
          <div className="flex items-center space-x-2">
            <Checkbox checked={updateChecked} onCheckedChange={(checked) => { if (checked && !readChecked) handlePermissionChange(resourceType, asset.id, 'read', true); handlePermissionChange(resourceType, asset.id, 'update', checked as boolean); }} />
            <Label className="text-sm">Update</Label>
          </div>
          <div className="flex items-center space-x-2">
            <Checkbox checked={deleteChecked} onCheckedChange={(checked) => { if (checked && !readChecked) handlePermissionChange(resourceType, asset.id, 'read', true); handlePermissionChange(resourceType, asset.id, 'delete', checked as boolean); }} />
            <Label className="text-sm">Delete</Label>
          </div>
        </div>
      </div>
    );
  };

  const setFormsRead = (formIds: string[], checked: boolean) => {
    setResourcePermissions(prev => {
      const updated = { ...prev };
      for (const formId of formIds) {
        const key = `forms:${formId}`;
        if (checked) {
          if (!updated[key]?.includes('read')) updated[key] = [...(updated[key] || []), 'read'];
        } else {
          delete updated[key];
        }
      }
      return updated;
    });
  };

  const renderFormsBySolution = (projectForms: { id: string; name: string }[]) => {
    const groups = groupFormsBySolution(solutions, solutionLinks, projectForms).filter(group => group.forms.length > 0);
    return groups.map(group => {
      const formIds = group.forms.map(form => form.id);
      const state = groupSelectionState(formIds, formId => isPermissionChecked('forms', formId, 'read'));
      const title = group.solution ? group.solution.name : 'Not in a solution';
      return (
        <div key={group.id} className="space-y-2">
          <div className="flex items-center justify-between gap-3 rounded-md bg-muted/50 px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              {group.solution && (
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${solutionColor(group.solution.color).dot}`} />
              )}
              {group.solution ? (
                <OpenLink to={`/form-solutions/${group.solution.id}`} className="truncate text-sm">
                  {title}
                </OpenLink>
              ) : (
                <span className="truncate text-sm font-medium">{title}</span>
              )}
              <Badge variant="secondary" className="text-xs">{group.forms.length}</Badge>
            </div>
            <div className="flex shrink-0 items-center space-x-2">
              <Checkbox
                id={`solution-read-${group.id}`}
                checked={state}
                onCheckedChange={(checked) => setFormsRead(formIds, checked === true)}
              />
              <Label htmlFor={`solution-read-${group.id}`} className="text-sm">
                Read all {group.forms.length} form{group.forms.length === 1 ? '' : 's'}
              </Label>
            </div>
          </div>
          <div className="ml-4 space-y-1 border-l-2 border-muted pl-4">
            {group.forms.map(form => renderPermissionRow('forms', form))}
          </div>
        </div>
      );
    });
  };

  const handleSubmit = async () => {
    if (!roleName.trim()) {
      toast({
        title: "Error",
        description: "Role name is required",
        variant: "destructive",
      });
      return;
    }

    try {
      const roleData = {
        name: roleName,
        description: roleDescription,
        topLevelAccess: 'no_access' as const,
        resourcePermissions,
      };

      if (editingRole) {
        await updateRole({ ...roleData, roleId: editingRole.id });
        toast({
          title: "Success",
          description: "Role updated successfully",
        });
      } else {
        await createRole(roleData);
        toast({
          title: "Success", 
          description: "Role created successfully",
        });
      }

      refetchRoles();
      handleCancel();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to save role",
        variant: "destructive",
      });
    }
  };

  const handleDeleteRole = async () => {
    if (!roleToDelete) return;
    setDeleting(true);
    try {
      // 1) Snapshot affected users + permissions BEFORE delete so we can notify/audit them.
      const { data: affectedAssignments } = await supabase
        .from('user_role_assignments')
        .select('user_id')
        .eq('role_id', roleToDelete.id);

      const revokedPermissions = await fetchRolePermissions([roleToDelete.id]);

      const affectedUserIds = Array.from(
        new Set((affectedAssignments || []).map((a: any) => a.user_id).filter(Boolean))
      );

      // 2) Atomically delete the role AND revoke dependent access
      //    (project memberships, project-level grants, top-level perms, asset perms)
      //    only for projects/assets no other remaining role still grants the user.
      const { data: revokeResult, error } = await supabase.rpc(
        'revoke_role_and_dependent_access',
        { _role_id: roleToDelete.id }
      );

      if (error) throw error;

      // 3) Notify each affected user that their access has been revoked.
      if (affectedUserIds.length > 0) {
        const notifications = affectedUserIds.map((userId) => ({
          user_id: userId,
          type: 'role_revoked',
          title: 'Role removed',
          message: `The role "${roleToDelete.name}" was deleted by an administrator. Access granted solely by this role has been revoked.`,
          data: {
            roleId: roleToDelete.id,
            roleName: roleToDelete.name,
            revokedPermissions: revokedPermissions || [],
            summary: revokeResult || null,
          },
        }));
        await supabase.from('notifications').insert(notifications);
      }

      // 4) Write an audit entry per affected user for traceability.
      const { data: authData } = await supabase.auth.getUser();
      const actorId = authData?.user?.id ?? null;
      if (actorId && affectedUserIds.length > 0) {
        const auditRows = affectedUserIds.map((userId) => ({
          project_id: null,
          user_id: userId,
          permission_type: 'organization_role_revocation',
          action: 'revoked',
          permission_details: {
            roleId: roleToDelete.id,
            roleName: roleToDelete.name,
            reason: 'role_deleted',
            revokedPermissions: revokedPermissions || [],
            cascadeSummary: revokeResult || null,
            timestamp: new Date().toISOString(),
          },
          changed_by: actorId,
        }));
        await supabase.from('permission_audit_log').insert(auditRows);
      }

      const summary: any = revokeResult || {};
      toast({
        title: "Success",
        description:
          affectedUserIds.length > 0
            ? `Role "${roleToDelete.name}" deleted. ${affectedUserIds.length} user${affectedUserIds.length === 1 ? '' : 's'} affected · ${summary.memberships_revoked ?? 0} project membership${(summary.memberships_revoked ?? 0) === 1 ? '' : 's'} revoked · ${summary.assets_revoked ?? 0} asset grant${(summary.assets_revoked ?? 0) === 1 ? '' : 's'} removed.`
            : `Role "${roleToDelete.name}" deleted successfully`,
      });

      setRoleToDelete(null);
      refetchRoles();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to delete role",
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <div className="animate-spin h-6 w-6 border-2 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-xl font-semibold">Create and Manage Roles</h2>
          <p className="text-sm text-muted-foreground">
            Define custom roles with specific permissions for your organization
          </p>
        </div>
        <Button onClick={handleStartCreate}>
            <Plus className="h-4 w-4 mr-2" />
            Create New Role
        </Button>
      </div>

      {/* Create/Edit Role Modal */}
      <Dialog
        open={isCreating || !!editingRole}
        onOpenChange={(open) => { if (!open) handleCancel(); }}
      >
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-module-compliance" />
              {editingRole ? 'Edit Role' : 'Create New Role'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-6">
            {/* Basic Info */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="roleName">Role Name *</Label>
                <Input
                  id="roleName"
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                  placeholder="e.g., Form Manager"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="roleDescription">Description</Label>
              <Textarea
                id="roleDescription"
                value={roleDescription}
                onChange={(e) => setRoleDescription(e.target.value.slice(0, 250))}
                placeholder="Briefly describe this role"
                rows={2}
                className="resize-none min-h-[60px]"
              />
              <p className="text-xs text-muted-foreground mt-1 text-right">
                {roleDescription.length}/250
              </p>
            </div>

            {/* Project Permissions */}
            <div>
              <h3 className="text-lg font-semibold mb-4">Project Permissions</h3>
              <div className="space-y-6">
                {visibleProjects.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    Select a project from the top bar to configure permissions.
                  </p>
                )}
                {visibleProjects.map(project => {
                  const selectedAssetType = selectedAssetTypes[project.id] || 'forms';
                  const assets = getAssetsForProject(project.id, selectedAssetType);
                  
                  return (
                    <Card key={project.id}>
                      <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-base">
                          <FolderOpen className="h-4 w-4" />
                          Project: {project.name}
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="space-y-4">
                          {/* Project Level Permissions - Updated message */}
                          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 bg-muted/50 rounded-lg">
                            <div className="flex items-center gap-2">
                              <Shield className="h-4 w-4 text-module-compliance" />
                              <span className="text-sm text-muted-foreground">
                                Only Admin can Manage Project
                              </span>
                            </div>

                            {/* Asset Type Dropdown */}
                            <div className="w-full sm:w-64">
                              <Select
                                value={selectedAssetType}
                                onValueChange={(value) => handleAssetTypeChange(project.id, value)}
                              >
                                <SelectTrigger className="w-full bg-background">
                                  <SelectValue placeholder="Select asset type" />
                                </SelectTrigger>
                                <SelectContent className="bg-popover z-50">
                                  <SelectItem value="dashboards">
                                    <span className="flex items-center gap-2">
                                      <LayoutDashboard className="h-4 w-4" /> Dashboards & Reports
                                    </span>
                                  </SelectItem>
                                  <SelectItem value="forms">
                                    <span className="flex items-center gap-2">
                                      <FileText className="h-4 w-4" /> Forms
                                    </span>
                                  </SelectItem>
                                  <SelectItem value="workflows">
                                    <span className="flex items-center gap-2">
                                      <Workflow className="h-4 w-4" /> Workflows
                                    </span>
                                  </SelectItem>
                                  <SelectItem value="policies">
                                    <span className="flex items-center gap-2">
                                      <BookOpen className="h-4 w-4" /> Knowledge Base
                                    </span>
                                  </SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>

                          {/* Asset Level Permissions */}
{/* Nested rendering for Dashboards & Reports */}
{selectedAssetType === 'dashboards' && assets.map(dashboard => {
  const dashReports = getReportsForDashboard(dashboard.id);
  return (
    <div key={dashboard.id} className="space-y-2">
      {renderPermissionRow('dashboards', dashboard, 'Dashboard')}
      {dashReports.length > 0 && (
        <div className="ml-6 space-y-1 border-l-2 border-muted pl-4">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Reports in {dashboard.name}</span>
          {dashReports.map(report => renderPermissionRow('reports', report, 'Report'))}
        </div>
      )}
    </div>
  );
})}

{/* Nested rendering for Knowledge Base (Policies) */}
{selectedAssetType === 'policies' && (() => {
  const proj = projects.find(p => p.id === project.id);
  const projPolicies = getAssetsForProject(project.id, 'policies');
  return (
    <div className="space-y-2">
      {proj && renderPermissionRow('projects', { id: proj.id, name: proj.name }, 'Project', true)}
      {projPolicies.length > 0 && (
        <div className="ml-6 space-y-1 border-l-2 border-muted pl-4">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Policies</span>
          {projPolicies.map(policy => renderPermissionRow('policies', policy, 'Policy'))}
        </div>
      )}
    </div>
  );
})()}

{/* Global Create toggle for universal modules (Dashboards & Reports, Knowledge Base) */}
{(['dashboards', 'policies'] as const).includes(selectedAssetType as any) && (() => {
  const moduleLabel =
    selectedAssetType === 'workflows' ? 'Workflows'
    : selectedAssetType === 'dashboards' ? 'Dashboards & Reports'
    : 'Knowledge Base';
  const checked = isPermissionChecked(selectedAssetType, 'all', 'create');
  return (
    <div className="flex items-center justify-between p-3 border rounded-lg bg-primary/5">
      <div className="flex flex-col">
        <span className="text-sm font-medium">Create {moduleLabel}</span>
        <span className="text-xs text-muted-foreground">
          Allow this role to create new {moduleLabel.toLowerCase()} (global permission)
        </span>
      </div>
      <div className="flex items-center space-x-2">
        <Checkbox
          checked={checked}
          onCheckedChange={(c) => handlePermissionChange(selectedAssetType, 'all', 'create', c as boolean)}
        />
        <Label className="text-sm">Create</Label>
      </div>
    </div>
  );
})()}

{selectedAssetType === 'forms' && solutions.length > 0 && (
  <p className="text-xs text-muted-foreground">
    Forms are grouped by solution. A user sees a solution in the Solutions tab when this role gives them access to at least one of its forms. Selecting all forms of a solution grants those forms only; forms added to the solution later are not included. Clearing it removes every permission on those forms.
  </p>
)}
{selectedAssetType === 'forms' && solutions.length > 0 && renderFormsBySolution(assets)}

{/* Flat rendering for Forms & Workflows */}
{selectedAssetType !== 'dashboards' && selectedAssetType !== 'policies' && !(selectedAssetType === 'forms' && solutions.length > 0) && assets.map(asset =>
  renderPermissionRow(selectedAssetType, asset)
)}

                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-2">
              <Button onClick={handleSubmit} disabled={createLoading}>
                <Save className="h-4 w-4 mr-2" />
                {editingRole ? 'Update Role' : 'Create Role'}
              </Button>
              <Button variant="outline" onClick={handleCancel}>
                <X className="h-4 w-4 mr-2" />
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Existing Roles List */}
      <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-module-access" />
              Existing Roles ({roles.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {roles.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Shield className="h-12 w-12 mx-auto mb-4 opacity-50 text-module-compliance" />
                <p>No roles created yet</p>
                <p className="text-sm">Create your first role to get started</p>
              </div>
            ) : (
              <div className="space-y-4">
                {roles.map(role => (
                  <div key={role.id} className="p-4 border rounded-lg">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="font-semibold">{role.name}</h3>
                        <p className="text-sm text-muted-foreground">{role.description}</p>
                        <div className="flex items-center gap-2 mt-2">
                          <Badge variant="secondary">{role.permissions.length} permissions</Badge>
                          <span className="text-xs text-muted-foreground">
                            Created by {role.creator_name}
                          </span>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleStartEdit(role)}
                        >
                          <Edit className="h-4 w-4 mr-2 text-module-reports" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setRoleToDelete(role)}
                        >
                          <Trash2 className="h-4 w-4 mr-2 text-module-compliance" />
                          Delete
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
      </Card>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!roleToDelete} onOpenChange={(open) => !open && setRoleToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Delete Role?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete the role{' '}
              <strong className="text-foreground">"{roleToDelete?.name}"</strong>?
              <br />
              <br />
              This action cannot be undone. All users assigned to this role will lose its
              {roleToDelete ? ` ${roleToDelete.permissions.length}` : ''} associated permissions.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleDeleteRole(); }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? 'Deleting...' : 'Delete Role'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
