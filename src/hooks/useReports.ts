
import { useState, useEffect, useCallback, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { backend as supabase } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { useProject } from '@/contexts/ProjectContext';
import { Report, ReportComponent } from '@/types/reports';
import { useForm } from '@/contexts/FormContext';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';

export function useReports() {
  const { userProfile } = useAuth();
  const { currentProject } = useProject();
  const { forms } = useForm();
  const { getVisibleResources, loading: permissionLoading } = useUnifiedAccessControl();
  const queryClient = useQueryClient();

  const { data: reports = [], isLoading: loading, refetch: refetchReports } = useQuery({
    queryKey: ['reports', currentProject?.id],
    queryFn: async () => {
      if (!currentProject) return [];
      
      const { data, error } = await supabase
        .from('reports')
        .select('*')
        .eq('project_id', currentProject.id)
        .order('updated_at', { ascending: false });

      if (error) throw error;
      return data || [];
    },
    enabled: !!currentProject,
  });

  const createReport = async (reportData: { name: string; description?: string; dashboardId?: string | null }) => {
    if (!userProfile?.organization_id || !currentProject) {
      throw new Error('Organization and project required');
    }

    const { data, error } = await supabase
      .from('reports')
      .insert({
        name: reportData.name,
        description: reportData.description,
        project_id: currentProject.id,
        organization_id: userProfile.organization_id,
        created_by: userProfile.id,
        // Non-admin users' reports are shared (public within project) by default
        is_public: userProfile.role !== 'admin' ? true : false,
        ...(reportData.dashboardId !== undefined ? { dashboard_id: reportData.dashboardId } : {}),
      })
      .select()
      .single();

    if (error) throw error;
    
    // Invalidate queries to refresh the reports list
    await queryClient.invalidateQueries({ queryKey: ['reports'] });
    
    return data;
  };

  const placeReportOnDefaultDashboard = async (reportId: string) => {
    if (!userProfile?.organization_id || !currentProject) return;

    const { data: existingDefault, error: findError } = await supabase
      .from('dashboards')
      .select('id')
      .eq('project_id', currentProject.id)
      .eq('name', 'Default Dashboard')
      .maybeSingle();
    if (findError) throw findError;

    let dashboardId = existingDefault?.id as string | undefined;
    if (!dashboardId) {
      const { data: created, error: createError } = await supabase
        .from('dashboards')
        .insert({
          name: 'Default Dashboard',
          description: 'Auto-created dashboard for form default reports',
          project_id: currentProject.id,
          organization_id: userProfile.organization_id,
          created_by: String(userProfile.id),
        })
        .select('id')
        .single();
      if (createError) throw createError;
      dashboardId = created?.id;
    }

    if (!dashboardId) return;

    const { error: updateError } = await supabase
      .from('reports')
      .update({ dashboard_id: dashboardId })
      .eq('id', reportId);
    if (updateError) throw updateError;

    await queryClient.invalidateQueries({ queryKey: ['reports'] });
    await queryClient.invalidateQueries({ queryKey: ['dashboards'] });
    await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
  };

  const updateReport = async (reportId: string, updates: { name?: string; description?: string }) => {
    const { data, error } = await supabase
      .from('reports')
      .update(updates)
      .eq('id', reportId)
      .select()
      .single();

    if (error) throw error;
    
    // Invalidate queries to refresh the reports list
    await queryClient.invalidateQueries({ queryKey: ['reports'] });
    
    return data;
  };

  const deleteReport = async (reportId: string) => {
    // First delete all report components
    const { error: componentsError } = await supabase
      .from('report_components')
      .delete()
      .eq('report_id', reportId);

    if (componentsError) throw componentsError;

    // Then delete the report
    const { error: reportError } = await supabase
      .from('reports')
      .delete()
      .eq('id', reportId);

    if (reportError) throw reportError;
    
    // Invalidate queries to refresh the reports list
    await queryClient.invalidateQueries({ queryKey: ['reports'] });
  };

  const loadReports = async () => {
    await queryClient.invalidateQueries({ queryKey: ['reports'] });
  };

  const fetchReportComponents = async (reportId: string) => {
    const { data, error } = await supabase
      .from('report_components')
      .select('*')
      .eq('report_id', reportId)
      .order('created_at', { ascending: true });

    if (error) throw error;
    return data || [];
  };

  const saveReportComponent = async (componentData: Omit<ReportComponent, 'id' | 'created_at' | 'updated_at'>) => {
    const { data, error } = await supabase
      .from('report_components')
      .insert(componentData)
      .select()
      .single();

    if (error) throw error;
    return data;
  };

  const updateReportComponent = async (componentId: string, updates: Partial<ReportComponent>) => {
    const { data, error } = await supabase
      .from('report_components')
      .update(updates)
      .eq('id', componentId)
      .select()
      .single();

    if (error) throw error;
    return data;
  };

  const deleteReportComponent = async (componentId: string) => {
    const { error } = await supabase
      .from('report_components')
      .delete()
      .eq('id', componentId);

    if (error) throw error;
  };

  const getFormSubmissionData = useCallback(async (formId: string) => {
    const PAGE_SIZE = 1000;
    const allRows: Record<string, unknown>[] = [];
    let from = 0;

    while (true) {
      const { data, error } = await supabase
        .from('form_submissions')
        .select('id, form_id, submitted_at, submitted_by, approval_status, submission_data, submission_ref_id')
        .eq('form_id', formId)
        .order('submitted_at', { ascending: false })
        .range(from, from + PAGE_SIZE - 1);

      if (error) throw error;
      if (!data?.length) break;
      allRows.push(...data);
      if (data.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }

    return allRows;
  }, []);

  const getChartData = useCallback(async (
    formId: string,
    dimensions: string[] = [],
    metrics: string[] = [],
    aggregation: string = 'count',
    filters: any[] = [],
    drilldownPath: string[] = [],
    drilldownValues: string[] = [],
    metricAggregations: any[] = [],
    groupByField?: string
  ) => {
    const { data, error } = await supabase.rpc('get_chart_data', {
      p_form_id: formId,
      p_dimensions: dimensions,
      p_metrics: metrics,
      p_aggregation: aggregation,
      p_filters: filters,
      p_drilldown_path: drilldownPath,
      p_drilldown_values: drilldownValues,
      p_metric_aggregations: metricAggregations,
      p_group_by_field: groupByField
    });

    if (error) {
      console.error('Error fetching chart data:', error);
      throw error;
    }

    return data || [];
  }, []);

  // Use a ref to access forms without causing re-renders
  const formsRef = useRef(forms);
  formsRef.current = forms;
  
  const getFormFields = useCallback(async (formId: string) => {
    // First try to get from cached forms (using ref to avoid dependency)
    const form = formsRef.current.find(f => f.id === formId);
    if (form?.fields && form.fields.length > 0) {
      return form.fields;
    }
    
    // If not in cache, fetch directly from database
    // This handles cases where user has report access but not direct form access
    const { data, error } = await supabase
      .from('form_fields')
      .select('*')
      .eq('form_id', formId)
      .order('field_order', { ascending: true });
    
    if (error) {
      console.error('Error fetching form fields:', error);
      return [];
    }
    
    return data || [];
  }, []);

  const getAvailableForms = useCallback(async () => {
    // Return forms from context
    const contextForms = forms.map(form => ({
      id: form.id,
      name: form.name,
      description: form.description
    }));
    
    // Also fetch forms directly that the user can access via RLS
    // This ensures all accessible forms are available for report charts
    if (!currentProject) return contextForms;
    
    const { data, error } = await supabase
      .from('forms')
      .select('id, name, description')
      .eq('project_id', currentProject.id)
      .eq('organization_id', currentProject.organization_id)
      .order('name', { ascending: true });
    
    if (error) {
      console.error('Error fetching forms:', error);
      return contextForms;
    }
    
    // Merge and deduplicate
    const allForms = [...contextForms];
    (data || []).forEach(form => {
      if (!allForms.some(f => f.id === form.id)) {
        allForms.push({
          id: form.id,
          name: form.name,
          description: form.description || undefined
        });
      }
    });
    
    return allForms;
  }, [forms, currentProject]);

  const visibleReports = getVisibleResources('reports', reports);

  return {
    reports: visibleReports,
    loading: loading || permissionLoading,
    forms,
    refetchReports,
    createReport,
    placeReportOnDefaultDashboard,
    updateReport,
    deleteReport,
    loadReports,
    fetchReportComponents,
    saveReportComponent,
    updateReportComponent,
    deleteReportComponent,
    getFormSubmissionData,
    getChartData,
    getFormFields,
    getAvailableForms,
  };
}
