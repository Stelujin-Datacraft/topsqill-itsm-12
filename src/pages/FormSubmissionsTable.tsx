import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { FileText, Save } from 'lucide-react';
import { PageBackButton } from '@/components/PageBackButton';
import { useAuth } from '@/contexts/AuthContext';
import { useForm } from '@/contexts/FormContext';
import { useFormLoader } from '@/hooks/useFormLoader';
import { useFormSubmissionAccess } from '@/hooks/useFormSubmissionAccess';
import { useAccessibleForms } from '@/hooks/useAccessibleForms';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useFormWorkspaceReports } from '@/hooks/useFormWorkspaceReports';
import { useDashboards } from '@/hooks/useDashboards';
import { DynamicTable } from '@/components/reports/DynamicTable';
import { ReportSaveDialog } from '@/components/ReportSaveDialog';
import { FormReportsPicker } from '@/components/submissions/FormReportsPicker';
import { FormSavedReportsMenu } from '@/components/submissions/FormSavedReportsMenu';
import { deleteRecordMenuReport, syncRecordMenuDefaultFlags } from '@/lib/recordMenuDefault';
import { recordMenuReportIds, recordMenuViewFromConfig } from '@/lib/formDefaultReport';
import { parseShareSettings } from '@/lib/formShareSettings';
import { readRecordMenuUserDefault, writeRecordMenuUserDefault } from '@/lib/recordMenuUserDefault';
import { useQueryClient } from '@tanstack/react-query';
import {
  FormWorkspaceCharts,
  getWorkspaceCharts,
  INSIGHT_MAX_CARDS,
  type InsightLayoutMap,
} from '@/components/submissions/FormWorkspaceCharts';
import DashboardLayout from '@/components/DashboardLayout';
import { toast } from 'sonner';

export default function FormSubmissionsTable() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialFormId = searchParams.get('formId') || '';
  const submissionRef = searchParams.get('submissionRef');
  const [selectedFormId, setSelectedFormId] = useState(initialFormId);
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([]);
  const [chartLayouts, setChartLayouts] = useState<InsightLayoutMap>({});
  const [savingReports, setSavingReports] = useState(false);
  const [makingDefaultId, setMakingDefaultId] = useState<string | null>(null);
  const [activeRecordMenuId, setActiveRecordMenuId] = useState<string | null>(null);
  const [recordMenuApplySeq, setRecordMenuApplySeq] = useState(0);
  const [userDefaultReportId, setUserDefaultReportId] = useState<string | null>(null);
  const [liveColumns, setLiveColumns] = useState<string[]>([]);
  const queryClient = useQueryClient();

  const { userProfile } = useAuth();
  const { forms, updateForm } = useForm();
  const { form: loadedForm } = useFormLoader(selectedFormId || undefined);
  const { accessibleForms } = useAccessibleForms();
  const { canViewSubmissions, canCreateRecords } = useFormSubmissionAccess(selectedFormId);
  const { isOrgAdmin, isProjectAdmin } = useUnifiedAccessControl();
  const canSelectReports = isOrgAdmin || isProjectAdmin;
  const selectedForm = forms.find(f => f.id === selectedFormId)
    || (loadedForm?.id === selectedFormId ? loadedForm : undefined);
  const preferredDefaultReportId = parseShareSettings(selectedForm?.shareSettings).submissionsDefaultReportId;
  const { reports, linkedReports, defaultReport, savedReports, componentsByReport } = useFormWorkspaceReports(
    selectedFormId || undefined,
    preferredDefaultReportId,
    userProfile?.id,
  );
  const { detachRecordMenuReports } = useDashboards();

  useEffect(() => {
    void detachRecordMenuReports();
  }, [detachRecordMenuReports]);

  const savedReportIds = selectedForm?.shareSettings?.submissionsViewReportIds || [];
  const menuReportIds = useMemo(
    () => new Set(recordMenuReportIds(
      Object.entries(componentsByReport).flatMap(([reportId, components]) =>
        components.map((component) => ({ report_id: reportId, config: component.config })),
      ),
    )),
    [componentsByReport],
  );
  const chartReports = useMemo(
    () => reports.filter((report) => !menuReportIds.has(report.id)),
    [reports, menuReportIds],
  );
  const chartLinkedReports = useMemo(
    () => linkedReports.filter((report) => !menuReportIds.has(report.id)),
    [linkedReports, menuReportIds],
  );

  useEffect(() => {
    if (selectedFormId || accessibleForms.length === 0) return;
    setSelectedFormId(accessibleForms[0].id);
  }, [accessibleForms, selectedFormId]);

  useEffect(() => {
    if (selectedFormId) {
      const newParams = new URLSearchParams(searchParams);
      newParams.set('formId', selectedFormId);
      navigate(`/form-submissions?${newParams.toString()}`, {
        replace: true,
      });
    }
  }, [selectedFormId, navigate, searchParams]);

  const savedLayouts = selectedForm?.shareSettings?.submissionsChartLayouts || {};

  const reportsDirty = useMemo(() => {
    const a = [...selectedReportIds].sort().join(',');
    const b = [...savedReportIds].sort().join(',');
    return a !== b || JSON.stringify(chartLayouts) !== JSON.stringify(savedLayouts);
  }, [selectedReportIds, savedReportIds, chartLayouts, savedLayouts]);

  const extraChartCount = useMemo(
    () => getWorkspaceCharts({
      reports: chartReports,
      linkedReports: chartLinkedReports,
      selectedIds: selectedReportIds.filter((id) => !menuReportIds.has(id)),
      defaultReportId: defaultReport?.id,
      componentsByReport,
    }).cards.length,
    [chartReports, chartLinkedReports, selectedReportIds, menuReportIds, defaultReport?.id, componentsByReport],
  );

  const insightCardCount = Math.min(extraChartCount, INSIGHT_MAX_CARDS);

  const persistLayouts = (next: InsightLayoutMap) => {
    setChartLayouts(next);
    if (!selectedFormId) return;
    try {
      localStorage.setItem(`form-submissions-chart-layouts:${selectedFormId}`, JSON.stringify(next));
    } catch {
      /* ignore quota */
    }
  };

  const handleReportsChange = (ids: string[]) => {
    if (ids.length > INSIGHT_MAX_CARDS) {
      toast.warning(`Only ${INSIGHT_MAX_CARDS} report cards allowed.`);
      return;
    }
    setSelectedReportIds(ids);
  };

  useEffect(() => {
    setActiveRecordMenuId(null);
    setUserDefaultReportId(readRecordMenuUserDefault(userProfile?.id, selectedFormId));
  }, [selectedFormId, userProfile?.id]);

  const appliedRecordMenuId = useMemo(() => {
    const visibleIds = new Set(savedReports.map((report) => report.id));
    if (activeRecordMenuId && visibleIds.has(activeRecordMenuId)) return activeRecordMenuId;
    if (userDefaultReportId && visibleIds.has(userDefaultReportId)) return userDefaultReportId;
    return defaultReport?.id || null;
  }, [activeRecordMenuId, userDefaultReportId, savedReports, defaultReport?.id]);

  const savedTableConfig = useMemo(() => {
    if (!appliedRecordMenuId) return null;
    const table = (componentsByReport[appliedRecordMenuId] || []).find(
      (component) => component.type === 'table' || component.type === 'dynamic-table',
    );
    return (table?.config || null) as { selectedColumns?: string[] } | null;
  }, [appliedRecordMenuId, componentsByReport]);

  const appliedRecordMenuView = useMemo(() => {
    if (!appliedRecordMenuId) return null;
    const table = (componentsByReport[appliedRecordMenuId] || []).find(
      (component) => component.type === 'table' || component.type === 'dynamic-table',
    );
    return recordMenuViewFromConfig(table?.config);
  }, [appliedRecordMenuId, componentsByReport]);

  const recordMenuReportsDirty = useMemo(() => {
    if (!appliedRecordMenuView) return reportsDirty;
    const currentIds = [...selectedReportIds].sort().join(',');
    const savedIds = [...appliedRecordMenuView.reportIds].sort().join(',');
    return currentIds !== savedIds || JSON.stringify(chartLayouts) !== JSON.stringify(appliedRecordMenuView.chartLayouts);
  }, [appliedRecordMenuView, reportsDirty, selectedReportIds, chartLayouts]);

  const openRecordMenu = (reportId: string) => {
    setActiveRecordMenuId(reportId);
    setRecordMenuApplySeq((seq) => seq + 1);
  };

  useEffect(() => {
    setLiveColumns([]);
  }, [selectedFormId, appliedRecordMenuId, recordMenuApplySeq]);

  useEffect(() => {
    if (appliedRecordMenuId && !savedTableConfig) return;
    if (appliedRecordMenuView) {
      setSelectedReportIds(appliedRecordMenuView.reportIds.filter((id) => !menuReportIds.has(id)));
      setChartLayouts(appliedRecordMenuView.chartLayouts);
      return;
    }
    setSelectedReportIds(selectedForm?.shareSettings?.submissionsViewReportIds || []);
    const savedLayouts = selectedForm?.shareSettings?.submissionsChartLayouts || {};
    let localLayouts: InsightLayoutMap = {};
    if (selectedFormId) {
      try {
        const raw = localStorage.getItem(`form-submissions-chart-layouts:${selectedFormId}`);
        if (raw) localLayouts = JSON.parse(raw) as InsightLayoutMap;
      } catch {
        localLayouts = {};
      }
    }
    setChartLayouts({ ...localLayouts, ...savedLayouts });
  }, [
    appliedRecordMenuId,
    appliedRecordMenuView,
    savedTableConfig,
    recordMenuApplySeq,
    menuReportIds,
    selectedFormId,
    selectedForm?.shareSettings?.submissionsViewReportIds,
    selectedForm?.shareSettings?.submissionsChartLayouts,
  ]);

  const tableConfig = {
    title: selectedForm ? `${selectedForm.name} Submissions` : 'Form Submissions',
    formId: selectedFormId,
    selectedColumns:
      liveColumns.length > 0
        ? liveColumns
        : savedTableConfig?.selectedColumns && savedTableConfig.selectedColumns.length > 0
          ? savedTableConfig.selectedColumns
          : selectedForm?.fields.map(f => f.id) || [],
    showMetadata: true,
    enableFiltering: true,
    enableSorting: true,
    enableSearch: true,
    highlightSubmissionRef: submissionRef,
  };

  const recordMenuView = {
    reportIds: selectedReportIds.filter((id) => !menuReportIds.has(id)),
    chartLayouts,
  };

  const handleBack = () => {
    navigate(-1);
  };

  const handleSaveReports = async () => {
    if (!selectedForm || !canSelectReports) return;
    setSavingReports(true);
    try {
      await updateForm(selectedForm.id, {
        shareSettings: {
          ...parseShareSettings(selectedForm.shareSettings),
          submissionsViewReportIds: selectedReportIds,
          submissionsChartLayouts: chartLayouts,
        },
      });
      toast.success('Workspace reports saved for this form');
    } catch {
      toast.error('Could not save report selection');
    } finally {
      setSavingReports(false);
    }
  };

  const handleMakeDefault = async (reportId: string) => {
    if (!selectedForm || !canSelectReports) return;
    setMakingDefaultId(reportId);
    try {
      await updateForm(selectedForm.id, {
        shareSettings: {
          ...parseShareSettings(selectedForm.shareSettings),
          submissionsDefaultReportId: reportId,
        },
      });
      await syncRecordMenuDefaultFlags(selectedForm.id, reportId, componentsByReport);
      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      openRecordMenu(reportId);
      toast.success('Default Record Menu saved for this form');
    } catch {
      toast.error('Could not set the default Record Menu');
    } finally {
      setMakingDefaultId(null);
    }
  };

  const handleRemoveDefault = async () => {
    if (!selectedForm || !canSelectReports || !defaultReport) return;
    setMakingDefaultId(defaultReport.id);
    try {
      const nextSettings = { ...parseShareSettings(selectedForm.shareSettings) };
      delete nextSettings.submissionsDefaultReportId;
      await updateForm(selectedForm.id, { shareSettings: nextSettings });
      await syncRecordMenuDefaultFlags(selectedForm.id, '', componentsByReport);
      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      toast.success('Default Record Menu removed');
    } catch {
      toast.error('Could not remove the default Record Menu');
    } finally {
      setMakingDefaultId(null);
    }
  };

  const handleSetUserDefault = (reportId: string) => {
    if (!userProfile?.id || !selectedFormId) return;
    const report = savedReports.find((item) => item.id === reportId);
    if (!report || report.created_by !== userProfile.id) return;
    writeRecordMenuUserDefault(userProfile.id, selectedFormId, reportId);
    setUserDefaultReportId(reportId);
    openRecordMenu(reportId);
    toast.success('Your default Record Menu is saved');
  };

  const handleRemoveUserDefault = () => {
    if (!userProfile?.id || !selectedFormId) return;
    writeRecordMenuUserDefault(userProfile.id, selectedFormId, null);
    setUserDefaultReportId(null);
    if (defaultReport?.id) openRecordMenu(defaultReport.id);
    else setActiveRecordMenuId(null);
    toast.success('Your default Record Menu is removed');
  };

  const handleDeleteRecordMenu = async (reportId: string) => {
    const report = savedReports.find((item) => item.id === reportId);
    if (!report) return;
    const isOwn = report.created_by === userProfile?.id;
    if (!canSelectReports && !isOwn) return;
    if (!window.confirm(`Delete “${report.name}” from Record Menu?`)) return;
    setMakingDefaultId(reportId);
    try {
      await deleteRecordMenuReport(reportId);
      if (canSelectReports && defaultReport?.id === reportId && selectedForm) {
        const nextSettings = { ...parseShareSettings(selectedForm.shareSettings) };
        delete nextSettings.submissionsDefaultReportId;
        await updateForm(selectedForm.id, { shareSettings: nextSettings });
      }
      if (userDefaultReportId === reportId && userProfile?.id && selectedFormId) {
        writeRecordMenuUserDefault(userProfile.id, selectedFormId, null);
        setUserDefaultReportId(null);
      }
      if (activeRecordMenuId === reportId) setActiveRecordMenuId(null);
      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      toast.success('Record Menu deleted');
    } catch {
      toast.error('Could not delete this Record Menu');
    } finally {
      setMakingDefaultId(null);
    }
  };

  const handleReportSaved = async (report: { id: string; name: string }) => {
    await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
    openRecordMenu(report.id);
  };

  if (!canViewSubmissions && selectedFormId) {
    return (
      <DashboardLayout title={selectedForm?.name || 'Records'} back={<PageBackButton onClick={handleBack}>Back</PageBackButton>}>
        <div className="flex items-center justify-center h-full">
          <Card className="w-full max-w-md">
            <CardHeader>
              <CardTitle className="text-center">Access Denied</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-center py-8">
                <p className="text-muted-foreground">
                  You don't have permission to view submissions for this form.
                </p>
                <div className="mt-4">
                  <PageBackButton onClick={handleBack}>Back</PageBackButton>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  const formAndReports = (
    <>
      <Select value={selectedFormId} onValueChange={setSelectedFormId}>
        <SelectTrigger className="h-9 w-[9.5rem] text-sm" aria-label="Select Forms">
          <span className="truncate">Select Forms</span>
        </SelectTrigger>
        <SelectContent>
          {accessibleForms.map(form => (
            <SelectItem key={form.id} value={form.id}>
              <span>{form.name}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {canSelectReports ? (
        <FormReportsPicker
          reports={chartReports}
          selectedIds={selectedReportIds.filter((id) => !menuReportIds.has(id))}
          onChange={handleReportsChange}
          cardCount={insightCardCount}
          maxCards={INSIGHT_MAX_CARDS}
        />
      ) : null}
      {selectedFormId && (
        <FormSavedReportsMenu
          reports={savedReports}
          formDefaultReportId={defaultReport?.id}
          userDefaultReportId={userDefaultReportId}
          currentUserId={userProfile?.id}
          isAdmin={canSelectReports}
          busyId={makingDefaultId}
          onSelect={openRecordMenu}
          onMakeFormDefault={canSelectReports ? (reportId) => { void handleMakeDefault(reportId); } : undefined}
          onRemoveFormDefault={canSelectReports ? () => { void handleRemoveDefault(); } : undefined}
          onSetUserDefault={canSelectReports ? undefined : handleSetUserDefault}
          onRemoveUserDefault={canSelectReports ? undefined : handleRemoveUserDefault}
          onDelete={(reportId) => { void handleDeleteRecordMenu(reportId); }}
        />
      )}
    </>
  );

  const headerActions = (
    <>
      {formAndReports}
      {selectedFormId && (
        <>
          {canCreateRecords && (
            <Button variant="default" size="sm" onClick={() => navigate(`/form/${selectedFormId}`)}>
              <FileText className="icon-md mr-1" />
              Create Record
            </Button>
          )}
          {canSelectReports && (
            <Button
              variant={recordMenuReportsDirty ? 'default' : 'outline'}
              size="sm"
              onClick={handleSaveReports}
              disabled={!recordMenuReportsDirty || savingReports}
            >
              <Save className="icon-md mr-1 text-module-workflows" />
              {savingReports ? 'Saving…' : 'Save'}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setShowSaveDialog(true)}>
            <Save className="icon-md mr-1 text-module-workflows" />
            Save to Record Menu
          </Button>
        </>
      )}
    </>
  );

  return (
    <DashboardLayout
      title={selectedForm?.name || 'Select a form'}
      actions={headerActions}
      back={<PageBackButton className="h-9" onClick={handleBack}>Back</PageBackButton>}
      contentClassName="p-1 sm:p-1 lg:p-1 overflow-hidden"
    >
      <div className="h-full min-h-0 flex flex-col">
        {selectedFormId ? (
          <div className="h-full min-h-0 flex flex-col gap-0">
            {extraChartCount > 0 ? (
              <div className="shrink-0 max-h-[42%] min-h-0 overflow-y-auto px-0.5">
                <FormWorkspaceCharts
                  embed
                  reports={chartReports}
                  linkedReports={chartLinkedReports}
                  selectedIds={selectedReportIds.filter((id) => !menuReportIds.has(id))}
                  defaultReportId={defaultReport?.id}
                  componentsByReport={componentsByReport}
                  formName={selectedForm?.name}
                  layouts={chartLayouts}
                  onLayoutsChange={persistLayouts}
                />
              </div>
            ) : null}
            <div className="flex-1 min-h-0 overflow-hidden min-h-[12rem]">
              <DynamicTable
                key={`${selectedFormId}:${appliedRecordMenuId || 'all'}:${recordMenuApplySeq}`}
                config={tableConfig}
                isExpanded={isExpanded}
                onExpandChange={setIsExpanded}
                compactChrome
                fillHeight
                hideCreateButton
                onColumnsChange={setLiveColumns}
              />
            </div>
          </div>
        ) : (
          <Card className="flex-1">
            <CardContent className="flex items-center justify-center h-full py-12">
              <div className="text-center text-muted-foreground">
                <FileText className="h-16 w-16 mx-auto mb-4 opacity-50" />
                <h3 className="text-lg font-semibold mb-2">No Form Selected</h3>
                <p>Use Select Forms in the header to view submission data</p>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      <ReportSaveDialog
        isOpen={showSaveDialog}
        onOpenChange={setShowSaveDialog}
        tableConfig={tableConfig}
        formId={selectedFormId}
        formName={selectedForm?.name || ''}
        recordMenuView={recordMenuView}
        onSaved={handleReportSaved}
      />
    </DashboardLayout>
  );
}
