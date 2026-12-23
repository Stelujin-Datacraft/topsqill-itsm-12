
import { useParams } from 'react-router-dom';
import { useForm } from '@/contexts/FormContext';
import { Card, CardContent } from '@/components/ui/card';
import { AlertCircle } from 'lucide-react';
import { FormPreview } from '@/components/FormPreview';
import DashboardLayout from '@/components/DashboardLayout';
import { PageBackButton } from '@/components/PageBackButton';

const FormPreviewPage = () => {
  const { id } = useParams<{ id: string }>();
  const { getFormById } = useForm();

  const form = id ? getFormById(id) : null;

  const back = <PageBackButton to="/dashboard">Back to Dashboard</PageBackButton>;

  if (!form) {
    return (
      <DashboardLayout title="Form Not Found" back={back}>
        <Card>
          <CardContent className="text-center py-12">
            <AlertCircle className="h-16 w-16 text-destructive mx-auto mb-4" />
            <h2 className="text-2xl font-bold text-destructive mb-2">Form Not Found</h2>
            <p className="text-muted-foreground mb-6">
              The form you're looking for doesn't exist or has been removed.
            </p>
          </CardContent>
        </Card>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout title={`Preview: ${form.name}`} back={back}>
      <div className="space-y-4">
        <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg dark:bg-blue-900/20 dark:border-blue-800">
          <p className="text-blue-800 font-medium dark:text-blue-200">Preview Mode</p>
          <p className="text-info text-sm dark:text-blue-300">This is a preview of your form. Submissions will not be saved.</p>
        </div>
        
        <FormPreview form={form} />
      </div>
    </DashboardLayout>
  );
};

export default FormPreviewPage;
