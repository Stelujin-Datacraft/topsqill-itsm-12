import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import DashboardLayout from '@/components/DashboardLayout';
import { SmartPanel, SmartPanelFooter } from '@/components/ui/smart-panel';
import { InitialsAvatar } from '@/components/ui/initials-avatar';
import { StatusBadge } from '@/components/ui/status-badge';
import { AppIcon } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { UserRolesTab } from '@/components/roles/UserRolesTab';
import { GroupRolesTab } from '@/components/roles/GroupRolesTab';
import { CreateRolesTab } from '@/components/roles/CreateRolesTab';
import { useRoles } from '@/hooks/useRoles';
import { useUserRoleAssignments } from '@/hooks/useUserRoleAssignments';
import { backend as supabase } from '@/services/api';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Search, Trash2, UserPlus, Users as UsersIcon, UserCheck, UserX, UserMinus, Clock, Shield, User, ChevronDown, Upload, RefreshCw, Mail, BarChart2, Monitor, ClipboardList, Eye, Pencil } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import UserInviteDialog from '@/components/users/UserInviteDialog';
import UserRequestsDialog from '@/components/users/UserRequestsDialog';
import UserCreateDialog from '@/components/users/UserCreateDialog';
import { UserImportDialog } from '@/components/users/UserImportDialog';
import { UserUpdateDialog } from '@/components/users/UserUpdateDialog';
import { useUserManagement } from '@/hooks/useUserManagement';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';
import { SecurityParametersDialog } from '@/components/users/SecurityParametersDialog';
import { SecurityTemplatesManager } from '@/components/users/SecurityTemplatesManager';
import { AssignSecurityTemplatesTab } from '@/components/users/AssignSecurityTemplatesTab';
import { useSecurityTemplates } from '@/hooks/useSecurityTemplates';
import { useAllSecurityParameters } from '@/hooks/useSecurityParameters';
import { UserEditDialog } from '@/components/users/UserEditDialog';
import { UsersExportButton } from '@/components/users/UsersExportButton';

const Users = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { userProfile } = useAuth();
  const { isImpersonating, impersonatedUser } = useImpersonation();
  const effectiveProfile = isImpersonating && impersonatedUser ? impersonatedUser : userProfile;
  const effectiveRole = effectiveProfile?.role || 'user';
  const isAdmin = effectiveRole === 'admin';
  const { currentOrganization } = useOrganization();
  const { toast } = useToast();
  const {
    users,
    requests,
    loading,
    handleInviteUser,
    handleCancelInvitation,
    handleApproveRequest,
    handleRejectRequest,
    handleRoleChange,
    handleCreateUser,
    handleDeleteUser,
    handleBulkImportUsers,
    handleBulkUpdateUsers,
    loadUsers
  } = useUserManagement();

  const [searchTerm, setSearchTerm] = useState('');
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isRequestsOpen, setIsRequestsOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isUpdateOpen, setIsUpdateOpen] = useState(false);
  const [selectedRequests, setSelectedRequests] = useState<Set<string>>(new Set());
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [userToDelete, setUserToDelete] = useState<{ id: string; name: string } | null>(null);
  const [securityDialogOpen, setSecurityDialogOpen] = useState(false);
  const [selectedUserForSecurity, setSelectedUserForSecurity] = useState<{ id: string; name: string; email: string } | null>(null);
  const [templatesManagerOpen, setTemplatesManagerOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [selectedUserForEdit, setSelectedUserForEdit] = useState<any>(null);
  const [activeTab, setActiveTab] = useState('users');

  const { roles } = useRoles();
  const { assignments: roleAssignments, refetch: refetchRoleAssignments } = useUserRoleAssignments();
  const { templates: securityTemplates } = useSecurityTemplates();
  const { allParameters: securityParams, refetch: refetchSecurityParams } = useAllSecurityParameters();

  const [userGroupsMap, setUserGroupsMap] = useState<Record<string, string[]>>({});
  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data, error } = await supabase
        .from('group_memberships')
        .select('member_id, member_type, groups!inner(name)')
        .eq('member_type', 'user');
      if (error || !mounted) return;
      const map: Record<string, string[]> = {};
      for (const row of (data as any[]) || []) {
        const uid = row.member_id;
        const gname = row.groups?.name;
        if (!uid || !gname) continue;
        (map[uid] ||= []).push(gname);
      }
      setUserGroupsMap(map);
    })();
    return () => { mounted = false; };
  }, []);

  const getAssignedTemplate = (userId: string) => {
    const p = securityParams.find((a: any) => a.user_id === userId);
    if (!p?.security_template_id) return null;
    return securityTemplates.find(t => t.id === p.security_template_id) || null;
  };

  const getAssignedRoles = (userId: string) => {
    const ids = roleAssignments
      .filter((r: any) => r.user_id === userId)
      .map((r: any) => r.role_id);
    return roles.filter(r => ids.includes(r.id));
  };

  const handleAssignCustomRole = async (userId: string, roleId: string) => {
    // Remove any existing then insert
    await supabase.from('user_role_assignments').delete().eq('user_id', userId);
    const { error } = await supabase.from('user_role_assignments').insert({
      user_id: userId,
      role_id: roleId,
      assigned_by: userProfile?.id,
    });
    if (error) {
      toast({ title: t('common.error'), description: t('users.failedAssignRole'), variant: 'destructive' });
    } else {
      toast({ title: t('users.roleAssignedTitle'), description: t('users.roleAssignedDesc') });
      await refetchRoleAssignments();
    }
  };

  const handleRemoveCustomRole = async (userId: string) => {
    const { error } = await supabase.from('user_role_assignments').delete().eq('user_id', userId);
    if (error) {
      toast({ title: t('common.error'), description: t('users.failedRemoveRole'), variant: 'destructive' });
    } else {
      toast({ title: t('users.roleRemoved') });
      await refetchRoleAssignments();
    }
  };

  const filteredUsers = users.filter(user =>
    (user.first_name?.toLowerCase().includes(searchTerm.toLowerCase()) || '') ||
    (user.last_name?.toLowerCase().includes(searchTerm.toLowerCase()) || '') ||
    user.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Stats
  const totalUsers = users.length;
  const activeUsers = users.filter(u => u.status === 'active').length;
  const pendingUsers = users.filter(u => u.status === 'pending').length;
  const inactiveUsers = users.filter(u => u.status === 'inactive').length;
  const adminUsers = users.filter(u => u.role === 'admin').length;
  const regularUsers = users.filter(u => u.role === 'user').length;

  const handleApproveSelected = async () => {
    const selectedRequestsList = requests.filter(req => selectedRequests.has(req.id));
    for (const request of selectedRequestsList) {
      await handleApproveRequest(request);
    }
    setSelectedRequests(new Set());
  };

  const handleApproveAll = async () => {
    for (const request of requests) {
      await handleApproveRequest(request);
    }
    setSelectedRequests(new Set());
  };

  const toggleRequestSelection = (requestId: string) => {
    setSelectedRequests(prev => {
      const newSet = new Set(prev);
      if (newSet.has(requestId)) {
        newSet.delete(requestId);
      } else {
        newSet.add(requestId);
      }
      return newSet;
    });
  };

  const handleImportUsers = async (importedUsers: Array<{ 
    email: string; 
    firstName: string; 
    lastName: string; 
    role: string;
    password?: string;
    nationality?: string;
    mobile?: string;
    gender?: string;
    timezone?: string;
  }>) => {
    const results = await handleBulkImportUsers(importedUsers);
    const failedPart = results.failed > 0 ? t('users.failedPart', { failed: results.failed }) : '';
    toast({
      title: results.failed === 0 ? t('common.success') : t('common.partialSuccess'),
      description: t('users.importSuccess', { successful: results.successful, failedPart }),
      variant: results.failed === 0 ? 'default' : 'destructive'
    });
    if (results.errors.length > 0) {
      console.error('Import errors:', results.errors);
    }
  };

  const handleUpdateUsers = async (updates: Array<{
    email: string;
    firstName?: string;
    lastName?: string;
    role?: string;
    nationality?: string;
    mobile?: string;
    gender?: string;
    timezone?: string;
  }>) => {
    const results = await handleBulkUpdateUsers(updates);
    const failedPart = results.failed > 0 ? t('users.failedPart', { failed: results.failed }) : '';
    toast({
      title: results.failed === 0 ? t('common.success') : t('common.partialSuccess'),
      description: t('users.updateSuccess', { successful: results.successful, failedPart }),
      variant: results.failed === 0 ? 'default' : 'destructive'
    });
    if (results.errors.length > 0) {
      console.error('Update errors:', results.errors);
    }
  };

  const getInitials = (firstName?: string, lastName?: string, email?: string) => {
    if (firstName && lastName) return `${firstName[0]}${lastName[0]}`.toUpperCase();
    if (firstName) return firstName[0].toUpperCase();
    if (email) return email[0].toUpperCase();
    return 'U';
  };

  const getStatusBadge = (status: string) => {
    const styles: Record<string, string> = {
      active: 'bg-emerald-500/10 text-success border-emerald-500/20',
      pending: 'bg-amber-500/10 text-amber-600 border-amber-500/20',
      inactive: 'bg-destructive/10 text-destructive border-destructive/20',
    };
    return styles[status] || styles.inactive;
  };

  const getRoleBadge = (role: string) => {
    const styles: Record<string, string> = {
      admin: 'bg-primary/10 text-primary border-primary/20',
      moderator: 'bg-blue-500/10 text-info border-blue-500/20',
      user: 'bg-muted text-muted-foreground border-border',
    };
    return styles[role] || styles.user;
  };

  const confirmDelete = (userId: string, userName: string) => {
    setUserToDelete({ id: userId, name: userName });
    setDeleteDialogOpen(true);
  };

  const executeDelete = () => {
    if (userToDelete) {
      handleDeleteUser(userToDelete.id, userToDelete.name);
      setDeleteDialogOpen(false);
      setUserToDelete(null);
    }
  };

  if (loading) {
    return (
      <DashboardLayout title={t('users.title')}>
        <div className="flex items-center justify-center py-24">
          <div className="animate-spin h-8 w-8 border-2 border-primary border-t-transparent rounded-full" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout 
      title={t('users.title')} 
      description={t('users.description')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
          <UsersExportButton
            users={users as any}
            userGroupsMap={userGroupsMap}
            getAssignedRoles={getAssignedRoles}
            getAssignedTemplate={getAssignedTemplate}
          />
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <BarChart2 className="icon-md mr-2 text-module-access" />
                {t('common.dataAnalytics')}
                <ChevronDown className="icon-md ml-2" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 bg-background border border-border shadow-lg z-50">
              <div className="px-3 py-2 border-b border-border">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{t('users.teamStatistics')}</p>
              </div>
              <div className="p-2 space-y-1">
                <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <UsersIcon className="icon-md text-module-access" />
                    <span className="text-sm">{t('users.totalMembers')}</span>
                  </div>
                  <Badge variant="secondary" className="font-semibold">{totalUsers}</Badge>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <UserCheck className="icon-md text-module-access" />
                    <span className="text-sm">{t('users.active')}</span>
                  </div>
                  <Badge variant="secondary" className="font-semibold bg-primary/10 text-primary">{activeUsers}</Badge>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <Clock className="icon-md text-module-access" />
                    <span className="text-sm">{t('users.pending')}</span>
                  </div>
                  <Badge variant="secondary" className="font-semibold">{pendingUsers}</Badge>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <UserMinus className="icon-md text-destructive" />
                    <span className="text-sm">{t('users.inactive')}</span>
                  </div>
                  <Badge variant="secondary" className="font-semibold bg-destructive/10 text-destructive">{inactiveUsers}</Badge>
                </div>
                <DropdownMenuSeparator />
                <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <User className="icon-md text-module-access" />
                    <span className="text-sm">{t('users.tabUsers')}</span>
                  </div>
                  <Badge variant="secondary" className="font-semibold">{regularUsers}</Badge>
                </div>
                <div className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-muted/50">
                  <div className="flex items-center gap-2">
                    <Shield className="icon-md text-module-compliance" />
                    <span className="text-sm">{t('users.admins')}</span>
                  </div>
                  <Badge variant="secondary" className="font-semibold bg-primary/10 text-primary">{adminUsers}</Badge>
                </div>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Shield className="icon-md mr-2 text-module-compliance" />
                {t('users.administration')}
                <ChevronDown className="icon-md ml-2" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 bg-background border border-border shadow-lg z-50">
              <DropdownMenuItem onClick={() => navigate('/investigate-access')} className="cursor-pointer">
                <Eye className="icon-md mr-2 text-module-access" />
                {isAdmin ? t('users.investigateAccess') : t('users.myAccess')}
              </DropdownMenuItem>
              {isAdmin && (
                <>
                  <DropdownMenuItem onClick={() => navigate('/manage-sessions')} className="cursor-pointer">
                    <Monitor className="icon-md mr-2 text-module-access" />
                    {t('users.manageSessions')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate('/audit-logs')} className="cursor-pointer">
                    <ClipboardList className="icon-md mr-2 text-module-access" />
                    {t('users.auditLogs')}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {isAdmin && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm">
                <UserPlus className="icon-md mr-2" />
                {t('common.create')}
                <ChevronDown className="icon-md ml-2" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 bg-background border border-border shadow-lg z-50">
              <DropdownMenuItem onClick={() => setIsCreateOpen(true)} className="cursor-pointer">
                <UserPlus className="icon-md mr-2 text-module-forms" />
                {t('users.createUser')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setIsInviteOpen(true)} className="cursor-pointer">
                <Mail className="icon-md mr-2 text-module-forms" />
                {t('users.inviteUser')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setIsImportOpen(true)} className="cursor-pointer">
                <Upload className="icon-md mr-2 text-module-forms" />
                {t('users.importUsers')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setIsUpdateOpen(true)} className="cursor-pointer">
                <RefreshCw className="icon-md mr-2 text-module-forms" />
                {t('users.updateUsers')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setIsRequestsOpen(true)} className="cursor-pointer">
                <Clock className="icon-md mr-2 text-module-forms" />
                {t('users.pendingRequests')}
                {requests.length > 0 && (
                  <Badge variant="secondary" className="ml-2 h-5 min-w-5 px-1.5 flex items-center justify-center text-xs bg-primary/10 text-primary border-0">
                    {requests.length}
                  </Badge>
                )}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-2 sm:grid-cols-4 h-auto gap-1">
            <TabsTrigger value="users">{t('users.tabUsers')}</TabsTrigger>
            {isAdmin && <TabsTrigger value="roles">{t('users.tabRoles')}</TabsTrigger>}
            {isAdmin && <TabsTrigger value="groups">{t('users.tabGroups')}</TabsTrigger>}
            {isAdmin && <TabsTrigger value="security-templates">{t('users.tabSecurityTemplates')}</TabsTrigger>}
          </TabsList>

          <TabsContent value="users" className="space-y-6">
        <SmartPanel
          title={t('users.tabUsers')}
          description={t('users.description')}
          footer={
            <SmartPanelFooter
              left={<span>{filteredUsers.length} {t('users.totalMembers').toLowerCase()}</span>}
            />
          }
        >
            <div className="p-4 border-b border-border/60 bg-muted/30">
              <div className="relative max-w-sm">
                <AppIcon icon={Search} size="md" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder={t('users.searchMembers')}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 bg-background border-border focus-visible:ring-primary/20"
                />
              </div>
            </div>

            {/* Mobile card view */}
            <div className="sm:hidden divide-y divide-border/40">
              {filteredUsers.length === 0 ? (
                <div className="text-center py-16 text-muted-foreground">
                  <div className="flex flex-col items-center gap-2">
                    <UsersIcon className="h-10 w-10 text-muted-foreground/50" />
                    <p>{searchTerm ? t('users.noMembersMatch') : t('users.noMembersFound')}</p>
                  </div>
                </div>
              ) : (
                filteredUsers.map((user) => (
                  <div key={user.id} className="p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      <InitialsAvatar
                        firstName={user.first_name}
                        lastName={user.last_name}
                        email={user.email}
                        size="lg"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm truncate">
                          {user.first_name && user.last_name ? `${user.first_name} ${user.last_name}` : user.email.split('@')[0]}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">{user.email}</p>
                        <div className="flex items-center gap-2 mt-2 flex-wrap">
                          <StatusBadge
                            status={user.status as 'active' | 'pending' | 'inactive'}
                            label={t(`users.statuses.${user.status}`, user.status)}
                          />
                          <span className="text-xs text-muted-foreground">
                            {t('users.joined')} {new Date(user.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      {isAdmin ? (
                        <Select value={user.role} onValueChange={(value) => handleRoleChange(user.id, value)}>
                          <SelectTrigger className="w-[110px] h-8 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="user">{t('users.roleUser')}</SelectItem>
                            <SelectItem value="admin">{t('users.roleAdmin')}</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <Badge variant="secondary" className="text-xs">
                          {user.role === 'admin' ? t('users.roleAdmin') : t('users.roleUser')}
                        </Badge>
                      )}
                      {isAdmin && (
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="icon" className="size-8" onClick={() => { setSelectedUserForEdit(user); setEditDialogOpen(true); }} title={t('users.editUser')}>
                          <Pencil className="icon-md text-module-reports" />
                        </Button>
                        <Button variant="ghost" size="icon" className="size-8" onClick={() => { setSelectedUserForSecurity({ id: user.id, name: user.first_name && user.last_name ? `${user.first_name} ${user.last_name}` : user.email.split('@')[0], email: user.email }); setSecurityDialogOpen(true); }} title={t('users.security')}>
                          <Shield className="icon-md text-module-compliance" />
                        </Button>
                        <Button variant="ghost" size="icon" className="size-8" onClick={() => confirmDelete(user.id, user.first_name && user.last_name ? `${user.first_name} ${user.last_name}` : user.email)}>
                          <Trash2 className="icon-md text-module-compliance" />
                        </Button>
                      </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop table view */}
            <div className="hidden sm:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent border-border/40 bg-muted/20">
                    <TableHead className="font-semibold text-foreground/80">{t('users.member')}</TableHead>
                    <TableHead className="font-semibold text-foreground/80">{t('users.role')}</TableHead>
                    <TableHead className="font-semibold text-foreground/80">{t('users.roleAssigned')}</TableHead>
                    <TableHead className="font-semibold text-foreground/80">{t('users.groupAssigned')}</TableHead>
                    <TableHead className="font-semibold text-foreground/80">{t('users.template')}</TableHead>
                    <TableHead className="font-semibold text-foreground/80">{t('users.statusLabel')}</TableHead>
                    <TableHead className="font-semibold text-foreground/80">{t('users.joined')}</TableHead>
                    <TableHead className="w-[100px] font-semibold text-foreground/80">{t('users.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUsers.length === 0 ? (
                    <TableRow>
                        <TableCell colSpan={8} className="text-center py-16 text-muted-foreground">
                        <div className="flex flex-col items-center gap-2">
                          <UsersIcon className="h-10 w-10 text-muted-foreground/50" />
                          <p>{searchTerm ? t('users.noMembersMatch') : t('users.noMembersFound')}</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredUsers.map((user) => (
                      <TableRow key={user.id} className="border-border/40 hover:bg-muted/30 transition-colors">
                        <TableCell className="py-4">
                          <div className="flex items-center gap-3">
                            <InitialsAvatar
                              firstName={user.first_name}
                              lastName={user.last_name}
                              email={user.email}
                              size="lg"
                            />
                            <div>
                              <p className="font-medium text-sm">
                                {user.first_name && user.last_name 
                                  ? `${user.first_name} ${user.last_name}` 
                                  : user.email.split('@')[0]
                                }
                              </p>
                              <p className="text-xs text-muted-foreground mt-0.5">{user.email}</p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          {isAdmin ? (
                            <Select 
                              value={user.role} 
                              onValueChange={(value) => handleRoleChange(user.id, value)}
                            >
                              <SelectTrigger className="w-[120px] h-8 text-xs border-border/50 bg-background hover:bg-muted/50 transition-colors">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="user">{t('users.roleUser')}</SelectItem>
                                <SelectItem value="admin">{t('users.roleAdmin')}</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            <Badge variant="secondary" className="text-xs">
                              {user.role === 'admin' ? t('users.roleAdmin') : t('users.roleUser')}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          {(() => {
                            const assignedRoles = getAssignedRoles(user.id);
                            if (user.role === 'admin') {
                              return <Badge variant="secondary" className="text-xs">{t('users.noRole')}</Badge>;
                            }
                            if (assignedRoles.length === 0) {
                              return <Badge variant="secondary" className="text-xs">{t('users.noRole')}</Badge>;
                            }
                            return (
                              <Popover>
                                <PopoverTrigger asChild>
                                  <Button variant="outline" size="sm" className="flex items-center gap-2">
                                    <Shield className="icon-md text-module-compliance" />
                                    {t('users.viewRoles', { count: assignedRoles.length })}
                                    <ChevronDown className="icon-md" />
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent align="start" className="w-72 p-2">
                                  <div className="space-y-1 max-h-64 overflow-y-auto">
                                    {assignedRoles.map(r => (
                                      <div
                                        key={r.id}
                                        className="flex items-center gap-2 p-2 rounded border bg-background"
                                      >
                                        <Shield className="icon-md text-module-compliance shrink-0" />
                                        <span className="text-sm font-medium truncate">{r.name}</span>
                                      </div>
                                    ))}
                                  </div>
                                </PopoverContent>
                              </Popover>
                            );
                          })()}
                        </TableCell>
                        <TableCell>
                          {(() => {
                            const groupNames = userGroupsMap[user.id] || [];
                            if (groupNames.length === 0) {
                              return <Badge variant="secondary" className="text-xs">{t('users.noGroup')}</Badge>;
                            }
                            return (
                              <Popover>
                                <PopoverTrigger asChild>
                                  <Button variant="outline" size="sm" className="flex items-center gap-2">
                                    <UsersIcon className="icon-md text-module-access" />
                                    {t('users.viewGroups', { count: groupNames.length })}
                                    <ChevronDown className="icon-md" />
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent align="start" className="w-72 p-2">
                                  <div className="space-y-1 max-h-64 overflow-y-auto">
                                    {groupNames.map((g, i) => (
                                      <div
                                        key={i}
                                        className="flex items-center gap-2 p-2 rounded border bg-background"
                                      >
                                        <UsersIcon className="icon-md text-module-access shrink-0" />
                                        <span className="text-sm font-medium truncate">{g}</span>
                                      </div>
                                    ))}
                                  </div>
                                </PopoverContent>
                              </Popover>
                            );
                          })()}
                        </TableCell>
                        <TableCell>
                          {(() => {
                            const tpl = getAssignedTemplate(user.id);
                            return tpl ? (
                              <Badge variant="default" className="text-xs">{tpl.name}</Badge>
                            ) : (
                              <Badge variant="secondary" className="text-xs">{t('users.noTemplate')}</Badge>
                            );
                          })()}
                        </TableCell>
                        <TableCell>
                          <StatusBadge
                            status={user.status as 'active' | 'pending' | 'inactive'}
                            label={t(`users.statuses.${user.status}`, user.status)}
                          />
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {new Date(user.created_at).toLocaleDateString('en-US', { 
                            year: 'numeric', 
                            month: 'short', 
                            day: 'numeric' 
                          })}
                        </TableCell>
                        <TableCell>
                          {isAdmin ? (
                          <div className="flex items-center gap-1">
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="size-8"
                              onClick={() => {
                                setSelectedUserForEdit(user);
                                setEditDialogOpen(true);
                              }}
                              title={t('users.editUser')}
                            >
                              <Pencil className="icon-md text-module-reports" />
                            </Button>
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="size-8"
                              onClick={() => {
                                setSelectedUserForSecurity({
                                  id: user.id,
                                  name: user.first_name && user.last_name 
                                    ? `${user.first_name} ${user.last_name}` 
                                    : user.email.split('@')[0],
                                  email: user.email
                                });
                                setSecurityDialogOpen(true);
                              }}
                              title={t('users.securityParameters')}
                            >
                              <Shield className="icon-md text-module-forms" />
                            </Button>
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="size-8"
                              onClick={() => confirmDelete(
                                user.id, 
                                user.first_name && user.last_name 
                                  ? `${user.first_name} ${user.last_name}` 
                                  : user.email
                              )}
                            >
                              <Trash2 className="icon-md text-module-compliance" />
                            </Button>
                          </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
        </SmartPanel>
          </TabsContent>

          {isAdmin && (
            <TabsContent value="roles" className="space-y-6">
              <Tabs defaultValue="create-roles" className="space-y-4">
                <TabsList className="grid w-full grid-cols-2 sm:w-auto sm:inline-flex h-auto gap-1">
                  <TabsTrigger value="create-roles">{t('users.createRoles')}</TabsTrigger>
                  <TabsTrigger value="assign-roles">{t('users.assignRoles')}</TabsTrigger>
                </TabsList>
                <TabsContent value="create-roles" className="space-y-6">
                  <CreateRolesTab />
                </TabsContent>
                <TabsContent value="assign-roles" className="space-y-6">
                  <UserRolesTab />
                </TabsContent>
              </Tabs>
            </TabsContent>
          )}

          {isAdmin && (
            <TabsContent value="groups" className="space-y-6">
              <GroupRolesTab />
            </TabsContent>
          )}

          {isAdmin && (
            <TabsContent value="security-templates" className="space-y-6">
              <Tabs defaultValue="create-templates" className="w-full">
                <TabsList>
                  <TabsTrigger value="create-templates">{t('users.createTemplates')}</TabsTrigger>
                  <TabsTrigger value="assign-templates">{t('users.assignTemplates')}</TabsTrigger>
                </TabsList>
                <TabsContent value="create-templates" className="mt-4">
                  <SecurityTemplatesManager inline />
                </TabsContent>
                <TabsContent value="assign-templates" className="mt-4">
                  <AssignSecurityTemplatesTab />
                </TabsContent>
              </Tabs>
            </TabsContent>
          )}
        </Tabs>
      </div>

      {/* Dialogs */}
      <UserRequestsDialog
        isOpen={isRequestsOpen}
        onOpenChange={setIsRequestsOpen}
        requests={requests}
        onCancelInvitation={handleCancelInvitation}
      />
      
      <UserCreateDialog
        isOpen={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        onCreate={handleCreateUser}
      />
      
      <UserInviteDialog
        isOpen={isInviteOpen}
        onOpenChange={setIsInviteOpen}
        onInvite={handleInviteUser}
        organizationName={currentOrganization?.name}
      />

      <UserImportDialog
        isOpen={isImportOpen}
        onOpenChange={setIsImportOpen}
        onImportComplete={handleImportUsers}
      />

      <UserUpdateDialog
        isOpen={isUpdateOpen}
        onOpenChange={setIsUpdateOpen}
        onUpdateComplete={handleUpdateUsers}
      />

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('users.removeMember')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('users.removeMemberConfirm', { name: userToDelete?.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction 
              onClick={executeDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t('common.remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Security Parameters Dialog */}
      {selectedUserForSecurity && (
        <SecurityParametersDialog
          open={securityDialogOpen}
          onOpenChange={(open) => {
            setSecurityDialogOpen(open);
            if (!open) refetchSecurityParams();
          }}
          userId={selectedUserForSecurity.id}
          userName={selectedUserForSecurity.name}
          userEmail={selectedUserForSecurity.email}
        />
      )}

      {/* Edit User Dialog */}
      <UserEditDialog
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        user={selectedUserForEdit}
        onUserUpdated={() => loadUsers()}
      />

      {/* Security Templates Manager */}
      <SecurityTemplatesManager
        open={templatesManagerOpen}
        onOpenChange={setTemplatesManagerOpen}
      />
    </DashboardLayout>
  );
};

export default Users;
