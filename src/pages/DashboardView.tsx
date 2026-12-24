import React, { useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import DashboardLayout from '@/components/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Plus, FileText, Eye, Edit, Trash2, Calendar, Copy, Star } from 'lucide-react';
import { PageBackButton } from '@/components/PageBackButton';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { backend as supabase } from '@/services/api';
import { LoadingScreen } from '@/components/LoadingScreen';
import { CreateReportDialog } from '@/components/reports/CreateReportDialog';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';
import { SetDefaultReportDialog } from '@/components/dashboards/SetDefaultReportDialog';
import { EditDashboardDialog } from '@/components/dashboards/EditDashboardDialog';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';

const DashboardView = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [defaultReportTarget, setDefaultReportTarget] = useState<any>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const { hasPermission, getButtonState, checkPermissionWithAlert, loading: permissionLoading } = useUnifiedAccessControl();
  const dashboardEditState = getButtonState('dashboards', 'update', id);
  const isEditing = searchParams.get('edit') === '1' && !dashboardEditState.disabled;

  const { data: dashboard, isLoading } = useQuery({
    queryKey: ['dashboard', id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('dashboards')
        .select(`*, reports:reports(id, name, description, created_at, updated_at, is_public, is_default_report)`)
        .eq('id', id)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!id,
  });

  const handleCopyReportId = (reportId: string) => {
    navigator.clipboard.writeText(reportId);
    toast({
      title: "Copied",
      description: "Report ID copied to clipboard",
    });
  };

  const handleViewReport = (reportId: string) => {
    navigate(`/report-view/${reportId}`);
  };

  const handleEditReport = (reportId: string) => {
    if (!checkPermissionWithAlert('reports', 'update', reportId)) {
      return;
    }
    navigate(`/report-editor/${reportId}`);
  };

  const handleDeleteReport = async (reportId: string, reportName: string) => {
    if (!checkPermissionWithAlert('reports', 'delete', reportId)) {
      return;
    }
    
    if (window.confirm(`Are you sure you want to delete "${reportName}"?`)) {
      try {
        setDeleting(reportId);

        // Delete report components first
        const { error: componentsError } = await supabase
          .from('report_components')
          .delete()
          .eq('report_id', reportId);

        if (componentsError) {
          console.error('Error deleting report components:', componentsError);
          toast({
            title: "Error",
            description: "Failed to delete report components",
            variant: "destructive"
          });
          return;
        }

        // Delete the report
        const { error: reportError } = await supabase
          .from('reports')
          .delete()
          .eq('id', reportId);

        if (reportError) {
          console.error('Error deleting report:', reportError);
          toast({
            title: "Error",
            description: "Failed to delete report",
            variant: "destructive"
          });
          return;
        }

        toast({
          title: "Success",
          description: "Report deleted successfully"
        });

        // Refresh the dashboard data
        queryClient.invalidateQueries({ queryKey: ['dashboard', id] });
      } catch (error) {
        console.error('Error deleting report:', error);
        toast({
          title: "Error",
          description: "An unexpected error occurred",
          variant: "destructive"
        });
      } finally {
        setDeleting(null);
      }
    }
  };

  const createButtonState = getButtonState('reports', 'create');

  if (!permissionLoading && !hasPermission('dashboards', 'read', id)) {
    return (
      <DashboardLayout title="Access Denied">
        <div className="text-center py-12">
          <p>You do not have permission to view this dashboard.</p>
          <div className="mt-4">
            <PageBackButton to="/reports">Back to Dashboards</PageBackButton>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  if (isLoading) {
    return <DashboardLayout title="Loading..."><LoadingScreen /></DashboardLayout>;
  }

  if (!dashboard) {
    return (
      <DashboardLayout title="Dashboard Not Found">
        <div className="text-center py-12">
          <p>Dashboard not found</p>
          <div className="mt-4">
            <PageBackButton to="/reports">Back to Dashboards</PageBackButton>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const CreateReportButton = () => (
    <CreateReportDialog dashboardId={dashboard.id}>
      <Button disabled={createButtonState.disabled}>
        <Plus className="icon-md mr-2 text-module-workflows" />
        Add Report
      </Button>
    </CreateReportDialog>
  );

  const headerActions = (
    <div className="flex items-center gap-2">
      {isEditing ? (
        <>
          <Button variant="outline" onClick={() => setRenameOpen(true)}>
            <Edit className="icon-md mr-2" />
            Rename
          </Button>
          {createButtonState.disabled ? (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div><CreateReportButton /></div>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{createButtonState.tooltip}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ) : (
            <CreateReportButton />
          )}
          <Button variant="outline" onClick={() => navigate(`/dashboard-view/${dashboard.id}`)}>
            Done
          </Button>
        </>
      ) : (
        <Button
          onClick={() => {
            if (!checkPermissionWithAlert('dashboards', 'update', id)) return;
            navigate(`/dashboard-view/${dashboard.id}?edit=1`);
          }}
          disabled={dashboardEditState.disabled}
          title={dashboardEditState.tooltip || 'Edit Dashboard'}
        >
          <Edit className="icon-md mr-2" />
          Edit Dashboard
        </Button>
      )}
    </div>
  );

  return (
    <DashboardLayout
      title={dashboard.name}
      actions={headerActions}
      back={<PageBackButton to="/reports">Back to Dashboards</PageBackButton>}
    >
      <div className="space-y-6">
        {isEditing && (
          <div className="rounded-lg border border-blue-200 bg-blue-100 p-3 text-sm text-blue-800 dark:border-blue-800 dark:bg-blue-900 dark:text-blue-200">
            Editing this dashboard. Rename it, add reports, and use Edit on a report to change that report.
          </div>
        )}
        {dashboard.description && (
          <p className="text-muted-foreground">{dashboard.description}</p>
        )}

        {dashboard.reports?.filter((report: any) => hasPermission('reports', 'read', report.id)).length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="font-semibold">No reports in this dashboard</h3>
              <p className="text-muted-foreground mb-4">
                {isEditing ? 'Add reports to start building your dashboard' : 'Edit this dashboard to add reports.'}
              </p>
              {isEditing && (createButtonState.disabled ? (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div>
                        <CreateReportDialog dashboardId={dashboard.id}>
                          <Button disabled={createButtonState.disabled}>Add First Report</Button>
                        </CreateReportDialog>
                      </div>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>{createButtonState.tooltip}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ) : (
                <CreateReportDialog dashboardId={dashboard.id}>
                  <Button>Add First Report</Button>
                </CreateReportDialog>
              ))}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {dashboard.reports?.filter((report: any) => hasPermission('reports', 'read', report.id)).map((report: any) => {
              const editButtonState = getButtonState('reports', 'update', report.id);
              const deleteButtonState = getButtonState('reports', 'delete', report.id);
              const isDeleting = deleting === report.id;
              const isDefaultReport = report.is_default_report;

              return (
                <Card key={report.id} className={`hover:shadow-md transition-shadow ${isDefaultReport ? 'ring-2 ring-primary' : ''}`}>
                  <CardHeader>
                    <div className="flex items-start justify-between">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <CardTitle className="text-lg">{report.name}</CardTitle>
                          {isDefaultReport && <Badge variant="default" className="text-[10px]">Default</Badge>}
                        </div>
                        {report.description && <CardDescription>{report.description}</CardDescription>}
                      </div>
                      <div className="flex space-x-1">
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                onClick={() => {
                                  if (!checkPermissionWithAlert('reports', 'update')) return;
                                  setDefaultReportTarget(report);
                                }}
                                disabled={editButtonState.disabled}
                              >
                                <Star className={`h-4 w-4 ${isDefaultReport ? 'fill-module-performance text-module-performance' : 'text-module-performance'}`} />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>{isDefaultReport ? 'Remove as Default Report' : 'Set as Default Report'}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                        <Button 
                          variant="ghost" 
                          size="sm" 
                          onClick={() => handleCopyReportId(report.id)} 
                          title="Copy Report ID"
                        >
                          <Copy className="icon-md text-module-relationship" />
                        </Button>
                        <ShareLinkButton 
                          assetType="report" 
                          assetId={report.id} 
                          assetName={report.name} 
                        />
                        <Button 
                          variant="ghost" 
                          size="sm" 
                          onClick={() => handleViewReport(report.id)} 
                          title="View Report"
                        >
                          <Eye className="icon-md text-module-overview" />
                        </Button>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                onClick={() => handleEditReport(report.id)} 
                                disabled={editButtonState.disabled}
                              >
                                <Edit className="icon-md text-module-reports" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>{editButtonState.disabled ? editButtonState.tooltip : "Edit Report"}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                onClick={() => handleDeleteReport(report.id, report.name)} 
                                disabled={deleteButtonState.disabled || isDeleting}
                              >
                                <Trash2 className="icon-md text-module-compliance" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>{deleteButtonState.disabled ? deleteButtonState.tooltip : "Delete Report"}</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center justify-between text-sm text-muted-foreground">
                      <div className="flex items-center space-x-1">
                        <Calendar className="icon-xs text-module-workflows" />
                        <span>{format(new Date(report.created_at), 'MMM d, yyyy')}</span>
                      </div>
                      {report.is_public && <Badge variant="secondary">Public</Badge>}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Set Default Report Dialog */}
      <SetDefaultReportDialog
        report={defaultReportTarget}
        dashboardId={dashboard.id}
        isOpen={!!defaultReportTarget}
        onClose={() => setDefaultReportTarget(null)}
      />

      <EditDashboardDialog
        dashboard={dashboard}
        isOpen={renameOpen}
        onClose={() => setRenameOpen(false)}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['dashboard', id] });
        }}
      />
    </DashboardLayout>
  );
};

export default DashboardView;
