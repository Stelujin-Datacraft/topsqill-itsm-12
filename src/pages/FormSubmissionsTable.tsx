import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { FileText, Save } from 'lucide-react';
import { PageBackButton } from '@/components/PageBackButton';
import { useAuth } from '@/contexts/AuthContext';
import { useForm } from '@/contexts/FormContext';
import { useFormSubmissionAccess } from '@/hooks/useFormSubmissionAccess';
import { useAccessibleForms } from '@/hooks/useAccessibleForms';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useFormWorkspaceReports } from '@/hooks/useFormWorkspaceReports';
import { DynamicTable } from '@/components/reports/DynamicTable';
import { ReportSaveDialog } from '@/components/ReportSaveDialog';
import { FormReportsPicker } from '@/components/submissions/FormReportsPicker';
import { FormSavedReportsMenu } from '@/components/submissions/FormSavedReportsMenu';
import { FormRecordsDashboard } from '@/components/submissions/FormRecordsDashboard';
import {
  FormWorkspaceCharts,
  getWorkspaceCharts,
  INSIGHT_BUILTIN_CARDS,
  INSIGHT_MAX_CARDS,
  INSIGHT_MAX_EXTRA_CHARTS,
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
  const [savingReports, setSavingReports] = useState(false);

  const { userProfile } = useAuth();
  const { forms, updateForm } = useForm();
  const { accessibleForms } = useAccessibleForms();
  const { canViewSubmissions } = useFormSubmissionAccess(selectedFormId);
  const { isOrgAdmin, isProjectAdmin } = useUnifiedAccessControl();
  const canSelectReports = isOrgAdmin || isProjectAdmin;
  const selectedForm = forms.find(f => f.id === selectedFormId);
  const preferredDefaultReportId = selectedForm?.shareSettings?.submissionsDefaultReportId;
  const { reports, linkedReports, defaultReport, savedReports, componentsByReport } = useFormWorkspaceReports(
    selectedFormId || undefined,
    preferredDefaultReportId,
    userProfile?.id,
  );

  const savedReportIds = selectedForm?.shareSettings?.submissionsViewReportIds || [];

  useEffect(() => {
    setSelectedReportIds(selectedForm?.shareSettings?.submissionsViewReportIds || []);
  }, [selectedFormId, selectedForm?.shareSettings?.submissionsViewReportIds]);

  useEffect(() => {
    if (selectedFormId) {
      const newParams = new URLSearchParams(searchParams);
      newParams.set('formId', selectedFormId);
      navigate(`/form-submissions?${newParams.toString()}`, {
        replace: true,
      });
    }
  }, [selectedFormId, navigate, searchParams]);

  const reportsDirty = useMemo(() => {
    const a = [...selectedReportIds].sort().join(',');
    const b = [...savedReportIds].sort().join(',');
    return a !== b;
  }, [selectedReportIds, savedReportIds]);

  const extraChartCount = useMemo(
    () => getWorkspaceCharts({
      reports,
      linkedReports,
      selectedIds: selectedReportIds,
      defaultReportId: defaultReport?.id,
      componentsByReport,
    }).charts.length,
    [reports, linkedReports, selectedReportIds, defaultReport?.id, componentsByReport],
  );

  const insightCardCount = Math.min(INSIGHT_BUILTIN_CARDS + extraChartCount, INSIGHT_MAX_CARDS);

  const extraChartCountForIds = (ids: string[]) => getWorkspaceCharts({
    reports,
    linkedReports,
    selectedIds: ids,
    defaultReportId: defaultReport?.id,
    componentsByReport,
  }).charts.length;

  const handleReportsChange = (ids: string[]) => {
    if (extraChartCountForIds(ids) > INSIGHT_MAX_EXTRA_CHARTS) {
      toast.warning(`Only ${INSIGHT_MAX_CARDS} cards allowed. Charts must stay in 2 rows.`);
      return;
    }
    setSelectedReportIds(ids);
  };

  const savedTableConfig = useMemo(() => {
    if (!defaultReport) return null;
    const table = (componentsByReport[defaultReport.id] || []).find(
      (component) => component.type === 'table' || component.type === 'dynamic-table',
    );
    return (table?.config || null) as { selectedColumns?: string[] } | null;
  }, [defaultReport, componentsByReport]);

  const tableConfig = {
    title: selectedForm ? `${selectedForm.name} Submissions` : 'Form Submissions',
    formId: selectedFormId,
    selectedColumns:
      savedTableConfig?.selectedColumns && savedTableConfig.selectedColumns.length > 0
        ? savedTableConfig.selectedColumns
        : selectedForm?.fields.map(f => f.id) || [],
    showMetadata: true,
    enableFiltering: true,
    enableSorting: true,
    enableSearch: true,
    highlightSubmissionRef: submissionRef,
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
          ...selectedForm.shareSettings,
          submissionsViewReportIds: selectedReportIds,
        },
      });
      toast.success('Workspace reports saved for this form');
    } catch {
      toast.error('Could not save report selection');
    } finally {
      setSavingReports(false);
    }
  };

  const handleChartSavedAsReport = (reportId: string, sourceReportId: string) => {
    setSelectedReportIds((ids) => {
      const keepSource = sourceReportId === defaultReport?.id;
      const base = keepSource ? ids : ids.filter((id) => id !== sourceReportId);
      const next = Array.from(new Set([...base, reportId]));
      if (extraChartCountForIds(next) > INSIGHT_MAX_EXTRA_CHARTS) {
        toast.warning(`Only ${INSIGHT_MAX_CARDS} cards allowed. Open the new report from Saved reports.`);
        return base;
      }
      return next;
    });
  };

  const handleReportSaved = async (report: { id: string; name: string; isDefault: boolean }) => {
    if (!report.isDefault || !selectedForm || !canSelectReports) return;
    const nextIds = Array.from(new Set([report.id, ...selectedReportIds]));
    const fits = extraChartCountForIds(nextIds) <= INSIGHT_MAX_EXTRA_CHARTS;
    if (!fits) {
      toast.warning(`Only ${INSIGHT_MAX_CARDS} cards allowed. Charts must stay in 2 rows.`);
    }
    const pinIds = fits ? nextIds : selectedReportIds;
    setSelectedReportIds(pinIds);
    try {
      await updateForm(selectedForm.id, {
        shareSettings: {
          ...selectedForm.shareSettings,
          submissionsDefaultReportId: report.id,
          submissionsViewReportIds: pinIds,
        },
      });
    } catch {
      toast.error('Default report was saved, but it could not be pinned on this form');
    }
  };

  if (!canViewSubmissions && selectedFormId) {
    return (
      <DashboardLayout title="Form Submissions" back={<PageBackButton onClick={handleBack}>Back</PageBackButton>}>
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
        <SelectTrigger className="w-[9.5rem] h-8 text-sm" aria-label="Select Forms">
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
          reports={reports}
          selectedIds={selectedReportIds}
          onChange={handleReportsChange}
          defaultReportId={defaultReport?.id}
          cardCount={insightCardCount}
          maxCards={INSIGHT_MAX_CARDS}
        />
      ) : null}
      {selectedFormId && (
        <FormSavedReportsMenu
          reports={savedReports}
          defaultReportId={defaultReport?.id}
          currentUserId={userProfile?.id}
          onOpen={(reportId) => navigate(`/report-view/${reportId}`)}
        />
      )}
    </>
  );

  const headerActions = (
    <>
      {formAndReports}
      {selectedFormId && (
        <>
          <Button variant="default" size="sm" onClick={() => navigate(`/form/${selectedFormId}`)}>
            <FileText className="icon-md mr-1" />
            Create Record
          </Button>
          {canSelectReports && (
            <Button
              variant={reportsDirty ? 'default' : 'outline'}
              size="sm"
              onClick={handleSaveReports}
              disabled={!reportsDirty || savingReports}
            >
              <Save className="icon-md mr-1" />
              {savingReports ? 'Saving…' : 'Save'}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setShowSaveDialog(true)}>
            <Save className="icon-md mr-1 text-module-workflows" />
            Save as Report
          </Button>
        </>
      )}
    </>
  );

  return (
    <DashboardLayout
      title="Form Submissions"
      actions={headerActions}
      back={<PageBackButton onClick={handleBack}>Back</PageBackButton>}
      contentClassName="p-1 sm:p-1 lg:p-1 overflow-hidden"
    >
      <div className="h-full min-h-0 flex flex-col">
        {selectedFormId ? (
          <div className="h-full min-h-0 flex flex-col gap-0.5">
            <div className="shrink-0 max-h-[26%] min-h-0 overflow-hidden">
              <FormRecordsDashboard
                formId={selectedFormId}
                formName={selectedForm?.name}
                fields={selectedForm?.fields || []}
                extraChartCount={extraChartCount}
                extraCharts={
                  <FormWorkspaceCharts
                    embed
                    reports={reports}
                    linkedReports={linkedReports}
                    selectedIds={selectedReportIds}
                    defaultReportId={defaultReport?.id}
                    componentsByReport={componentsByReport}
                    formName={selectedForm?.name}
                    canRename
                    formId={selectedFormId}
                    tableConfig={tableConfig}
                    onCreatedReport={handleChartSavedAsReport}
                  />
                }
              />
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <DynamicTable
                config={tableConfig}
                isExpanded={isExpanded}
                onExpandChange={setIsExpanded}
                compactChrome
                fillHeight
                hideCreateButton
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
        canSetDefault={canSelectReports}
        existingDefault={defaultReport}
        onSaved={handleReportSaved}
      />
    </DashboardLayout>
  );
}
