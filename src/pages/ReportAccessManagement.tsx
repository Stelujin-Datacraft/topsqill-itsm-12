
import React from 'react';
import { useParams } from 'react-router-dom';
import DashboardLayout from '@/components/DashboardLayout';
import { useReports } from '@/hooks/useReports';
import { ReportAccessManager } from '@/components/reports/ReportAccessManager';
import { PageBackButton } from '@/components/PageBackButton';
import { LoadingScreen } from '@/components/LoadingScreen';

const ReportAccessManagement = () => {
  const { id } = useParams<{ id: string }>();
  const { reports, loading } = useReports();
  
  const report = reports.find(r => r.id === id);

  if (loading) {
    return (
      <DashboardLayout title="Report Access Management">
        <LoadingScreen message="Loading report access..." />
      </DashboardLayout>
    );
  }

  if (!report) {
    return (
      <DashboardLayout title="Report Access Management">
        <div className="text-center py-12">
          <p className="text-muted-foreground">Report not found</p>
          <div className="mt-4">
            <PageBackButton to="/reports">Back to Reports</PageBackButton>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      title="Report Access Management"
      back={<PageBackButton to="/reports">Back to Reports</PageBackButton>}
    >
      <ReportAccessManager 
        reportId={report.id} 
        reportName={report.name}
      />
    </DashboardLayout>
  );
};

export default ReportAccessManagement;
