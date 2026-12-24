import React, { useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import DashboardLayout from '@/components/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Plus, FileText, Edit } from 'lucide-react';
import { PageBackButton } from '@/components/PageBackButton';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { backend as supabase } from '@/services/api';
import { LoadingScreen } from '@/components/LoadingScreen';
import { CreateReportDialog } from '@/components/reports/CreateReportDialog';
import { EditDashboardDialog } from '@/components/dashboards/EditDashboardDialog';
import { DashboardReportCanvas, type DashboardReportCanvasHandle } from '@/components/dashboards/DashboardReportCanvas';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useToast } from '@/hooks/use-toast';

const DashboardView = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [renameOpen, setRenameOpen] = useState(false);
  const [configureReportId, setConfigureReportId] = useState<string | null>(null);
  const canvasRef = useRef<DashboardReportCanvasHandle>(null);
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

  const handleDeleteReport = async (reportId: string, reportName: string) => {
    if (!checkPermissionWithAlert('reports', 'delete', reportId)) {
      return;
    }
    
    if (window.confirm(`Are you sure you want to delete "${reportName}"?`)) {
      try {
        // Delete report components first
        const { error: componentsError } = await supabase
          .from('report_components')
          .delete()
          .eq('report_id', reportId)
          .allowEmpty();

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
        // Keep the dashboard canvas in place after a failed delete.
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

  const handleReportCreated = (report: { id: string }) => {
    setConfigureReportId(report.id);
    void queryClient.invalidateQueries({ queryKey: ['dashboard', id] });
  };

  const CreateReportButton = () => (
    <CreateReportDialog dashboardId={dashboard.id} onCreated={handleReportCreated}>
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
          <Button
            variant="outline"
            onClick={() => {
              void (async () => {
                await canvasRef.current?.saveLayout();
                navigate(`/dashboard-view/${dashboard.id}`);
              })();
            }}
          >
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
            Editing this dashboard. Drag a report onto another report to swap them, resize a report from its corner, rename a report in its box, and use Configure to change a chart or table.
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
                        <CreateReportDialog dashboardId={dashboard.id} onCreated={handleReportCreated}>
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
                <CreateReportDialog dashboardId={dashboard.id} onCreated={handleReportCreated}>
                  <Button>Add First Report</Button>
                </CreateReportDialog>
              ))}
            </CardContent>
          </Card>
        ) : (
          <DashboardReportCanvas
            ref={canvasRef}
            dashboardId={dashboard.id}
            reports={(dashboard.reports || []).filter((report: any) => hasPermission('reports', 'read', report.id))}
            savedLayout={dashboard.layout}
            isEditing={isEditing}
            configureReportId={configureReportId}
            onConfigureHandled={() => setConfigureReportId(null)}
            onDeleteReport={isEditing ? handleDeleteReport : undefined}
            onReportsChanged={() => queryClient.invalidateQueries({ queryKey: ['dashboard', id] })}
          />
        )}
      </div>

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
