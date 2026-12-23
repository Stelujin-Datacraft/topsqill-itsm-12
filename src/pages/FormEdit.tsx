
import { useParams, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useForm } from '@/contexts/FormContext';
import DashboardLayout from '@/components/DashboardLayout';
import { FormBuilder } from '@/components/FormBuilder';
import { PageBackButton } from '@/components/PageBackButton';

const FormEdit = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { forms, setCurrentForm, currentForm } = useForm();
  
  useEffect(() => {
    if (id) {
      const form = forms.find(f => f.id === id);
      if (form) {
        console.log('FormEdit: Setting current form to:', form);
        setCurrentForm(form);
      } else {
        console.log('FormEdit: Form not found, redirecting to forms list');
        navigate('/forms');
      }
    }
  }, [id, forms, setCurrentForm, navigate]);

  const back = <PageBackButton to="/forms">Back to Forms</PageBackButton>;
  
  return (
    <DashboardLayout title={`Edit Form: ${currentForm?.name || 'Loading...'}`} back={back}>
      <FormBuilder formId={id} />
    </DashboardLayout>
  );
};

export default FormEdit;
