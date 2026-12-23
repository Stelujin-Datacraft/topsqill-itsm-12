
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useForm } from '@/contexts/FormContext';
import { EnhancedFormUserAccess } from '@/components/EnhancedFormUserAccess';
import DashboardLayout from '@/components/DashboardLayout';
import { PageBackButton } from '@/components/PageBackButton';
import { Card, CardContent } from '@/components/ui/card';
import { AlertTriangle } from 'lucide-react';
import { Form } from '@/types/form';

const FormAccessManagement = () => {
  const { id } = useParams<{ id: string }>();
  const { forms, updateForm } = useForm();
  const [form, setForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (id && forms.length > 0) {
      const foundForm = forms.find(f => f.id === id);
      setForm(foundForm || null);
    }
    setLoading(false);
  }, [id, forms]);

  const handleUpdateForm = async (updates: Partial<Form>) => {
    if (!form) return;
    
    try {
      await updateForm(form.id, updates);
      setForm(prev => prev ? { ...prev, ...updates } : null);
    } catch (error) {
      console.error('Error updating form:', error);
    }
  };

  const back = (
    <PageBackButton to={`/form-builder/${id}`}>
      Back to Form Builder
    </PageBackButton>
  );

  if (loading) {
    return (
      <DashboardLayout title="Access Management" back={back}>
        <div className="flex items-center justify-center h-64">
          <div className="text-muted-foreground">Loading...</div>
        </div>
      </DashboardLayout>
    );
  }

  if (!form) {
    return (
      <DashboardLayout title="Form Not Found" back={back}>
        <Card>
          <CardContent className="p-8 text-center">
            <AlertTriangle className="h-12 w-12 text-destructive mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">Form Not Found</h3>
            <p className="text-muted-foreground mb-4">
              The form you're looking for doesn't exist or you don't have permission to access it.
            </p>
            <PageBackButton to="/forms">Back to Forms</PageBackButton>
          </CardContent>
        </Card>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout title="Access Management" back={back}>
      <EnhancedFormUserAccess form={form} onUpdateForm={handleUpdateForm} />
    </DashboardLayout>
  );
};

export default FormAccessManagement;
