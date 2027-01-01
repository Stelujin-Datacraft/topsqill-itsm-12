import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '@/components/DashboardLayout';
import { LoadingScreen } from '@/components/LoadingScreen';
import NoProjectSelected from '@/components/NoProjectSelected';
import { PagePanel } from '@/components/shared/PagePanel';
import { useProject } from '@/contexts/ProjectContext';
import { backend as supabase } from '@/services/api';
import { ENTITY_QUESTIONNAIRE_REFERENCE_ID } from '@/lib/grc/entityManagementCatalog';
import { formOpenPath } from '@/lib/formOpenPath';

export default function GeneratedAssessments() {
  const navigate = useNavigate();
  const { currentProject } = useProject();
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!currentProject?.id) return;
    let cancelled = false;
    void supabase
      .from('forms')
      .select('id')
      .eq('project_id', currentProject.id)
      .eq('reference_id', ENTITY_QUESTIONNAIRE_REFERENCE_ID)
      .limit(1)
      .then(({ data, error }) => {
        if (cancelled) return;
        const form = Array.isArray(data) ? data[0] : data;
        if (error || !form?.id) {
          setMissing(true);
          return;
        }
        navigate(formOpenPath(String(form.id)), { replace: true });
      });
    return () => {
      cancelled = true;
    };
  }, [currentProject?.id, navigate]);

  if (!currentProject) {
    return (
      <DashboardLayout title="Assessments">
        <NoProjectSelected />
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout title="Assessments" description="Assessments generated for each entity and Risk Assessment.">
      <PagePanel>
        {missing ? <p className="text-sm text-muted-foreground">No generated assessments are available in this project.</p> : <LoadingScreen message="Opening generated assessments" />}
      </PagePanel>
    </DashboardLayout>
  );
}
