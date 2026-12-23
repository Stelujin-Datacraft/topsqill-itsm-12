
import React from 'react';
import { useParams } from 'react-router-dom';
import DashboardLayout from '@/components/DashboardLayout';
import { useWorkflowData } from '@/hooks/useWorkflowData';
import { WorkflowAccessManager } from '@/components/workflows/WorkflowAccessManager';
import { PageBackButton } from '@/components/PageBackButton';
import { LoadingScreen } from '@/components/LoadingScreen';

const WorkflowAccessManagement = () => {
  const { id } = useParams<{ id: string }>();
  const { workflows, isLoading: loading } = useWorkflowData();
  
  const workflow = workflows.find(w => w.id === id);

  if (loading) {
    return (
      <DashboardLayout title="Workflow Access Management">
        <LoadingScreen message="Loading workflow access..." />
      </DashboardLayout>
    );
  }

  if (!workflow) {
    return (
      <DashboardLayout title="Workflow Access Management">
        <div className="text-center py-12">
          <p className="text-muted-foreground">Workflow not found</p>
          <div className="mt-4">
            <PageBackButton to="/workflows">Back to Workflows</PageBackButton>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      title="Workflow Access Management"
      back={<PageBackButton to="/workflows">Back to Workflows</PageBackButton>}
    >
      <div className="space-y-6">
        <WorkflowAccessManager 
          workflowId={workflow.id} 
          workflowName={workflow.name}
        />
      </div>
    </DashboardLayout>
  );
};

export default WorkflowAccessManagement;
