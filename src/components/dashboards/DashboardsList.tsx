import React, { useState } from 'react';
import { DashboardWithReports } from '@/types/dashboard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { LayoutDashboard, Calendar, Edit, Trash2, FileText, Plus, Copy, Star } from 'lucide-react';
import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@/hooks/use-toast';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useDashboards } from '@/hooks/useDashboards';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';
import { OpenLink } from '@/components/shared/OpenLink';
import { CreateDashboardDialog } from './CreateDashboardDialog';
import { SetDefaultDashboardDialog } from './SetDefaultDashboardDialog';

export interface DashboardsListProps {
  dashboards: DashboardWithReports[];
  onView: (dashboard: DashboardWithReports) => void;
  onDelete: (dashboardId: string) => void;
  onCreate: () => boolean;
}

export function DashboardsList({
  dashboards = [],
  onView,
  onDelete,
  onCreate
}: DashboardsListProps) {
  const [loading, setLoading] = useState(false);
  const [defaultDashboard, setDefaultDashboard] = useState<DashboardWithReports | null>(null);
  const navigate = useNavigate();
  const { toast } = useToast();
  const { getButtonState, checkPermissionWithAlert } = useUnifiedAccessControl();
  const { deleteDashboard } = useDashboards();

  const handleCopyId = (dashboardId: string) => {
    navigator.clipboard.writeText(dashboardId);
    toast({
      title: "Copied",
      description: "Dashboard ID copied to clipboard",
    });
  };

  const handleEditClick = (dashboard: DashboardWithReports) => {
    if (!checkPermissionWithAlert('dashboards', 'update')) {
      return;
    }
    navigate(`/dashboard-view/${dashboard.id}?edit=1`);
  };

  const handleSetDefault = (dashboard: DashboardWithReports) => {
    if (!checkPermissionWithAlert('dashboards', 'update')) return;
    setDefaultDashboard(dashboard);
  };

  const handleDeleteClick = async (dashboard: DashboardWithReports) => {
    if (!checkPermissionWithAlert('dashboards', 'delete')) {
      return;
    }
    
    const reportCount = dashboard.reports?.length || 0;
    const confirmMessage = reportCount > 0 
      ? `Are you sure you want to delete "${dashboard.name}"? This will also delete ${reportCount} report(s) inside it.`
      : `Are you sure you want to delete "${dashboard.name}"?`;
    
    if (window.confirm(confirmMessage)) {
      try {
        setLoading(true);
        await deleteDashboard(dashboard.id);
        toast({
          title: "Success",
          description: "Dashboard deleted successfully"
        });
        onDelete(dashboard.id);
      } catch (error) {
        console.error('Error deleting dashboard:', error);
        toast({
          title: "Error",
          description: "Failed to delete dashboard",
          variant: "destructive"
        });
      } finally {
        setLoading(false);
      }
    }
  };

  const createButtonState = getButtonState('dashboards', 'create');

  const CreateDashboardButton = () => (
    <CreateDashboardDialog>
      <Button disabled={createButtonState.disabled}>
        <Plus className="h-4 w-4 mr-2" />
        Create Dashboard
      </Button>
    </CreateDashboardDialog>
  );

  const CreateFirstDashboardButton = () => (
    <CreateDashboardDialog>
      <Button disabled={createButtonState.disabled}>
        Create Your First Dashboard
      </Button>
    </CreateDashboardDialog>
  );

  return (
    <div className="space-y-6">

      {dashboards.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <div className="text-center space-y-4">
              <LayoutDashboard className="h-12 w-12 text-module-reports mx-auto" />
              <div>
                <h3 className="text-lg font-semibold">No dashboards yet</h3>
                <p className="text-muted-foreground">
                  Get started by creating your first dashboard to organize your reports.
                </p>
              </div>
              {createButtonState.disabled ? (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div>
                        <CreateFirstDashboardButton />
                      </div>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>{createButtonState.tooltip}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ) : (
                <CreateFirstDashboardButton />
              )}
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {dashboards.map(dashboard => {
            const editButtonState = getButtonState('dashboards', 'update');
            const deleteButtonState = getButtonState('dashboards', 'delete');
            const reportCount = dashboard.reports?.length || 0;
            const isDefault = (dashboard as any).is_default;
            
            return (
              <Card key={dashboard.id} className={`min-w-0 overflow-hidden hover:shadow-md transition-shadow cursor-pointer ${isDefault ? 'ring-2 ring-primary' : ''}`} onClick={() => onView(dashboard)}>
                <CardHeader className="space-y-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-start gap-2">
                      <LayoutDashboard className="mt-1 h-4 w-4 shrink-0 text-module-reports" />
                      <CardTitle className="min-w-0 text-lg leading-snug">
                        <OpenLink to={`/dashboard-view/${dashboard.id}`} className="break-words">{dashboard.name}</OpenLink>
                      </CardTitle>
                      {isDefault && <Badge variant="default" className="shrink-0 text-[10px]">Default</Badge>}
                    </div>
                    {dashboard.description && (
                      <CardDescription className="line-clamp-2">{dashboard.description}</CardDescription>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => handleSetDefault(dashboard)} disabled={editButtonState.disabled || loading}>
                            <Star className={`h-4 w-4 ${isDefault ? 'fill-primary text-primary' : 'text-primary'}`} />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>{isDefault ? 'Remove as Default' : 'Set as Default'}</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => handleCopyId(dashboard.id)} title="Copy Dashboard ID">
                      <Copy className="h-4 w-4 text-module-relationship" />
                    </Button>
                    <ShareLinkButton assetType="dashboard" assetId={dashboard.id} assetName={dashboard.name} className="h-8 w-8 p-0" />
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => handleEditClick(dashboard)} disabled={editButtonState.disabled}>
                            <Edit className="h-4 w-4 text-module-reports" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>{editButtonState.disabled ? editButtonState.tooltip : "Edit Dashboard"}</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => handleDeleteClick(dashboard)} disabled={deleteButtonState.disabled || loading}>
                            <Trash2 className="h-4 w-4 text-module-compliance" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>{deleteButtonState.disabled ? deleteButtonState.tooltip : "Delete Dashboard"}</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    <div className="flex items-center space-x-4">
                      <div className="flex items-center space-x-1">
                        <FileText className="h-3 w-3 text-module-forms" />
                        <span>{reportCount} report{reportCount !== 1 ? 's' : ''}</span>
                      </div>
                      <div className="flex items-center space-x-1">
                        <Calendar className="h-3 w-3 text-module-workflows" />
                        <span>{format(new Date(dashboard.created_at), 'MMM d, yyyy')}</span>
                      </div>
                    </div>
                    {dashboard.is_public && <Badge variant="secondary">Public</Badge>}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Set Default Dashboard Dialog */}
      <SetDefaultDashboardDialog
        dashboard={defaultDashboard}
        isOpen={!!defaultDashboard}
        onClose={() => setDefaultDashboard(null)}
      />
    </div>
  );
}
