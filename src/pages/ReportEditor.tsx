
import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import DashboardLayout from '@/components/DashboardLayout';
import { useReports } from '@/hooks/useReports';
import { Report } from '@/types/reports';
import { PageBackButton } from '@/components/PageBackButton';
import { ReportEditor } from '@/components/reports/ReportEditor';
import { useToast } from '@/hooks/use-toast';
import { backend as supabase } from '@/services/api';

const ReportEditorPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { reports, updateReport } = useReports();
  const { toast } = useToast();
  
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (id) {
      loadReportData();
    }
  }, [id, reports]);

  const loadReportData = async () => {
    try {
      setLoading(true);
      
      // Handle "new" report creation - redirect to reports page
      if (id === 'new') {
        navigate('/reports');
        return;
      } else {
        const foundReport = reports.find(r => r.id === id);
        if (foundReport) {
          setReport(foundReport);
        } else {
          // Fallback: fetch directly (e.g., just-created report not yet in cached list)
          const { data, error } = await supabase
            .from('reports')
            .select('*')
            .eq('id', id)
            .maybeSingle();
          if (error) throw error;
          if (data) setReport(data as Report);
        }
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

  const dashboardId = (report as (Report & { dashboard_id?: string | null }) | null)?.dashboard_id;

  useEffect(() => {
    if (dashboardId) {
      navigate(`/dashboard-view/${dashboardId}?edit=1`, { replace: true });
    }
  }, [dashboardId, navigate]);

  const handleSave = async () => {
    if (!report || !id || id === 'new') {
      toast({
        title: "Error",
        description: "Cannot save report. Please create the report first.",
        variant: "destructive",
      });
      return;
    }

    try {
      const updatedReport = await updateReport(id, {
        name: report.name,
        description: report.description || ''
      });

      if (updatedReport) {
        setReport(updatedReport);
        toast({
          title: "Success",
          description: "Report saved successfully",
        });
      }
    } catch (error) {
      console.error('Error saving report:', error);
      toast({
        title: "Error",
        description: "Failed to save report",
        variant: "destructive",
      });
    }
  };

  if (loading) {
    return (
      <DashboardLayout title="Report Editor">
        <div className="flex items-center justify-center h-64">
          <div className="text-muted-foreground">Loading report...</div>
        </div>
      </DashboardLayout>
    );
  }

  if (dashboardId) {
    return (
      <DashboardLayout title="Dashboard">
        <div className="flex items-center justify-center h-64">
          <div className="text-muted-foreground">Opening dashboard...</div>
        </div>
      </DashboardLayout>
    );
  }

  if (!report && id !== 'new') {
    return (
      <DashboardLayout title="Report Editor">
        <div className="text-center py-12">
          <p className="text-muted-foreground">Report not found</p>
          <div className="mt-4">
            <PageBackButton to="/reports">Back to Dashboards</PageBackButton>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      title="Report"
      back={<PageBackButton to="/reports">Back to Dashboards</PageBackButton>}
    >
      <div className="h-full flex flex-col">
        <ReportEditor
          reportId={report!.id}
          reportName={report!.name}
          onSave={handleSave}
        />
      </div>
    </DashboardLayout>
  );
};

export default ReportEditorPage;
