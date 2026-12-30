import React from 'react';

import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { SubmissionFormView } from '@/components/SubmissionFormView';
import DashboardLayout from '@/components/DashboardLayout';

const SubmissionView = () => {
  const { submissionId } = useParams<{ submissionId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isEditing = searchParams.get('edit') === 'true';

  if (!submissionId) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold mb-2">Invalid Submission</h2>
          <p className="text-muted-foreground mb-4">No submission ID provided.</p>
        </div>
      </div>
    );
  }

  const handleBack = () => {
    navigate(-1);
  };

  return (
    <DashboardLayout
      title={isEditing ? "Edit Submission" : "Submission Details"}
      compact
    >
      <div className="h-full flex flex-col min-h-0">
        <SubmissionFormView 
          submissionId={submissionId} 
          onBack={handleBack}
        />
      </div>
    </DashboardLayout>
  );
};

export default SubmissionView;
