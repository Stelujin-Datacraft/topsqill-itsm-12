import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Responsive, WidthProvider } from 'react-grid-layout';
import DashboardLayout from '@/components/DashboardLayout';
import { useReports } from '@/hooks/useReports';
import { Report, ReportComponent } from '@/types/reports';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { 
  Share2, 
  Download, 
  Calendar, 
  User, 
  Eye,
  ExternalLink,
  Copy,
  Link
} from 'lucide-react';
import { PageBackButton } from '@/components/PageBackButton';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';
import { ChartPreview } from '@/components/reports/ChartPreview';
import { MetricCard } from '@/components/reports/MetricCard';
import { QueryChartComponent } from '@/components/reports/QueryChartComponent';
import { DynamicTable } from '@/components/reports/DynamicTable';
import { FormSubmissionsTable } from '@/components/reports/FormSubmissionsTable';
import { EnhancedDynamicTable } from '@/components/reports/EnhancedDynamicTable';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { resolveDrilldownState } from '@/components/reports/utils/drilldownState';
import { 
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';

const ResponsiveGridLayout = WidthProvider(Responsive);

const ReportViewerPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { reports, fetchReportComponents } = useReports();
  const { toast } = useToast();
  const { hasPermission, getButtonState, loading: permissionLoading } = useUnifiedAccessControl();
  
  const [report, setReport] = useState<Report | null>(null);
  const [components, setComponents] = useState<ReportComponent[]>([]);
  const [loading, setLoading] = useState(true);
  const [drilldownStates, setDrilldownStates] = useState<Record<string, { path: string[]; values: string[] }>>({});

  useEffect(() => {
    if (id) {
      loadReportData();
    }
  }, [id, reports]);

  const loadReportData = async () => {
    try {
      setLoading(true);
      
      const foundReport = reports.find(r => r.id === id);
      if (foundReport) {
        setReport(foundReport);
        
        // Load report components
        const componentsData = await fetchReportComponents(foundReport.id);
        const typedComponents: ReportComponent[] = componentsData.map(component => ({
          ...component,
          type: component.type as ReportComponent['type'],
          config: typeof component.config === 'string' 
            ? JSON.parse(component.config)
            : component.config as any,
          layout: typeof component.layout === 'string' 
            ? JSON.parse(component.layout)
            : typeof component.layout === 'object' && component.layout !== null
            ? component.layout as { x: number; y: number; w: number; h: number }
            : { x: 0, y: 0, w: 6, h: 4 }
        }));
        setComponents(typedComponents);
      }
    } catch (error) {
      console.error('Error loading report:', error);
      toast({
        title: "Error",
        description: "Failed to load report data",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleShareReport = () => {
    const reportUrl = `${window.location.origin}/report-view/${id}`;
    navigator.clipboard.writeText(reportUrl);
    toast({
      title: "Link copied",
      description: "Report sharing link copied to clipboard",
    });
  };

  const handleCopyLink = () => {
    const reportUrl = `${window.location.origin}/report-view/${id}`;
    navigator.clipboard.writeText(reportUrl);
    toast({
      title: "Link copied",
      description: "Report link copied to clipboard",
    });
  };

  const handleDownload = () => {
    // Placeholder for download functionality
    toast({
      title: "Download",
      description: "Download functionality coming soon",
    });
  };

  const handleDrilldown = (componentId: string, drilldownLevel: string, drilldownValue: string) => {
    setDrilldownStates(prev => {
      const currentState = prev[componentId] || { path: [], values: [] };
      const component = components.find(c => c.id === componentId);
      const config = component?.config as any;

      const drilldownLevels =
        (config?.drilldownConfig?.drilldownLevels?.length > 0 ? config.drilldownConfig.drilldownLevels : null) ||
        (config?.drilldownConfig?.levels?.length > 0 ? config.drilldownConfig.levels : null) ||
        (config?.crossRefConfig?.drilldownLevels?.length > 0 ? config.crossRefConfig.drilldownLevels : null) ||
        [];

      const isCrossRef = config?.crossRefConfig?.enabled && config?.crossRefConfig?.crossRefFieldId;
      const nextState = resolveDrilldownState({
        currentState,
        drilldownLevel,
        drilldownValue,
        drilldownLevels,
        isCrossRef,
      });

      return {
        ...prev,
        [componentId]: {
          path: nextState.path,
          values: nextState.values,
        },
      };
    });
  };

  const renderComponent = (component: ReportComponent) => {
    switch (component.type) {
      case 'chart':
        return (
          <ChartPreview 
            key={component.id}
            config={component.config as any}
            onDrilldown={(level, value) => handleDrilldown(component.id, level, value)}
            drilldownState={drilldownStates[component.id]}
          />
        );
      
      case 'query-chart':
        return (
          <QueryChartComponent
            key={component.id}
            config={component.config as any}
          />
        );
      
      case 'metric-card':
        return (
          <MetricCard 
            key={component.id}
            config={component.config as any}
          />
        );
      
      case 'table':
        return (
          <DynamicTable 
            key={component.id}
            config={component.config as any}
          />
        );
      
      case 'form-submissions':
        return (
          <FormSubmissionsTable 
            key={component.id}
            config={component.config as any}
          />
        );
      
      case 'text':
        const textConfig = component.config as any;
        return (
          <div 
            key={component.id}
            className="h-full"
            style={{
              backgroundColor: textConfig.backgroundColor,
              color: textConfig.color,
              fontSize: getFontSize(textConfig.fontSize),
              fontWeight: textConfig.fontWeight,
              textAlign: textConfig.textAlign as any,
              padding: '1rem'
            }}
          >
            <div 
              className="prose"
              dangerouslySetInnerHTML={{ 
                __html: textConfig.content || 'Text content' 
              }}
            />
          </div>
        );
      
      default:
        return (
          <div key={component.id} className="h-full flex items-center justify-center">
            <p className="text-sm text-muted-foreground">
              Component type: {component.type}
            </p>
          </div>
        );
    }
  };

  const getFontSize = (size: string) => {
    const sizes = {
      small: '14px',
      medium: '16px',
      large: '20px',
      xl: '24px',
      '2xl': '32px'
    };
    return sizes[size as keyof typeof sizes] || '16px';
  };

  if (loading) {
    return (
      <DashboardLayout title="Loading Report...">
        <div className="flex items-center justify-center h-64">
          <div className="text-muted-foreground">Loading report...</div>
        </div>
      </DashboardLayout>
    );
  }

  if (!permissionLoading && !hasPermission('reports', 'read', id)) {
    return (
      <DashboardLayout title="Access Denied">
        <div className="text-center py-12">
          <p className="text-muted-foreground mb-4">You do not have permission to view this report</p>
          <PageBackButton to="/reports">Back to Dashboards</PageBackButton>
        </div>
      </DashboardLayout>
    );
  }

  if (!report) {
    return (
      <DashboardLayout title="Report Not Found">
        <div className="text-center py-12">
          <p className="text-muted-foreground mb-4">Report not found</p>
          <PageBackButton to="/reports">Back to Dashboards</PageBackButton>
        </div>
      </DashboardLayout>
    );
  }

  const editButtonState = getButtonState('reports', 'update', id);
  const dashboardId = (report as Report & { dashboard_id?: string | null }).dashboard_id;
  const backTarget = dashboardId ? `/dashboard-view/${dashboardId}` : '/reports';
  const backLabel = dashboardId ? 'Back to Dashboard' : 'Back to Dashboards';

  const headerActions = (
    <div className="flex items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <Share2 className="icon-md mr-2 text-module-relationship" />
            Share
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={handleCopyLink}>
            <Copy className="icon-md mr-2 text-module-relationship" />
            Copy Link
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleShareReport}>
            <Link className="icon-md mr-2" />
            Share Report
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handleDownload}>
            <Download className="icon-md mr-2 text-module-knowledge" />
            Download
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => window.open(`/report-view/${id}`, '_blank')}>
            <ExternalLink className="icon-md mr-2 text-module-relationship" />
            Open in New Tab
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      
      <Button onClick={() => navigate(dashboardId ? `/dashboard-view/${dashboardId}?edit=1` : `/report-editor/${id}`)} disabled={editButtonState.disabled} title={editButtonState.tooltip || undefined}>
        Edit Report
      </Button>
    </div>
  );

  return (
    <DashboardLayout
      title={dashboardId ? 'Dashboard report' : report.name}
      actions={headerActions}
      back={<PageBackButton to={backTarget}>{backLabel}</PageBackButton>}
    >
      <div className="space-y-6">

        {/* Report Metadata */}
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4 text-sm text-muted-foreground">
            {report.description && (
              <p className="text-muted-foreground">{report.description}</p>
            )}
            {report.is_public && (
              <Badge variant="secondary">
                <Eye className="icon-xs mr-1 text-module-overview" />
                Public
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-4 text-sm text-muted-foreground">
            <div className="flex items-center gap-1">
              <Calendar className="icon-md" />
              <span>Created {format(new Date(report.created_at), 'MMM d, yyyy')}</span>
            </div>
            <div className="flex items-center gap-1">
              <Calendar className="icon-md" />
              <span>Updated {format(new Date(report.updated_at), 'MMM d, yyyy')}</span>
            </div>
            <div className="flex items-center gap-1">
              <User className="icon-md" />
              <span>By {report.created_by}</span>
            </div>
          </div>
        </div>

        {/* Report Components */}
        <div className="space-y-6">
          {components.length === 0 ? (
            <Card>
              <CardContent className="py-12">
                <div className="text-center space-y-4">
                  <div className="text-muted-foreground">
                    This report doesn't have any components yet.
                  </div>
                  <Button onClick={() => navigate(dashboardId ? `/dashboard-view/${dashboardId}?edit=1` : `/report-editor/${id}`)} disabled={editButtonState.disabled} title={editButtonState.tooltip || undefined}>
                    Add Components
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <ResponsiveGridLayout
              className="layout"
              layouts={{
                lg: components.map(component => ({
                  i: component.id,
                  x: component.layout.x,
                  y: component.layout.y,
                  w: component.layout.w,
                  h: component.layout.h,
                  static: true,
                })),
                md: components.map(component => ({
                  i: component.id,
                  x: Math.min(component.layout.x, 10 - component.layout.w),
                  y: component.layout.y,
                  w: Math.min(component.layout.w, 10),
                  h: component.layout.h,
                  static: true,
                })),
                sm: components.map(component => ({
                  i: component.id,
                  x: 0,
                  y: component.layout.y,
                  w: 6,
                  h: component.layout.h,
                  static: true,
                })),
              }}
              breakpoints={{ lg: 1200, md: 996, sm: 768, xs: 480, xxs: 0 }}
              cols={{ lg: 12, md: 10, sm: 6, xs: 4, xxs: 2 }}
              rowHeight={60}
              isDraggable={false}
              isResizable={false}
            >
              {components.map((component) => (
                <div key={component.id}>
                  <Card className="h-full overflow-hidden">
                    <CardContent className="p-4 h-full">
                      {renderComponent(component)}
                    </CardContent>
                  </Card>
                </div>
              ))}
            </ResponsiveGridLayout>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
};

export default ReportViewerPage;