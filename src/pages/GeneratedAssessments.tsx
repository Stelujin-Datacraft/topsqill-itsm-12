import DashboardLayout from '@/components/DashboardLayout';
import NoProjectSelected from '@/components/NoProjectSelected';
import { PagePanel } from '@/components/shared/PagePanel';
import { FormsList } from '@/components/FormsList';
import { useProject } from '@/contexts/ProjectContext';

export default function GeneratedAssessments() {
  const { currentProject } = useProject();

  if (!currentProject) {
    return (
      <DashboardLayout title="Assessments">
        <NoProjectSelected />
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      title="Assessments"
      description="Choose a generated assessment form to open its records."
    >
      <PagePanel>
        <FormsList generatedAssessments />
      </PagePanel>
    </DashboardLayout>
  );
}