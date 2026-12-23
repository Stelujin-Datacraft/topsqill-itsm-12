import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FileText, Save } from 'lucide-react';
import { PageBackButton } from '@/components/PageBackButton';
import { useForm } from '@/contexts/FormContext';
import { useFormSubmissionAccess } from '@/hooks/useFormSubmissionAccess';
import { useAccessibleForms } from '@/hooks/useAccessibleForms';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useFormWorkspaceReports } from '@/hooks/useFormWorkspaceReports';
import { DynamicTable } from '@/components/reports/DynamicTable';
import { ReportSaveDialog } from '@/components/ReportSaveDialog';
import { FormReportsPicker } from '@/components/submissions/FormReportsPicker';
import { FormRecordsDashboard } from '@/components/submissions/FormRecordsDashboard';
import { FormWorkspaceCharts } from '@/components/submissions/FormWorkspaceCharts';
import DashboardLayout from '@/components/DashboardLayout';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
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

  const { forms, updateForm } = useForm();
  const { accessibleForms } = useAccessibleForms();
  const { canViewSubmissions } = useFormSubmissionAccess(selectedFormId);
  const { isOrgAdmin, isProjectAdmin } = useUnifiedAccessControl();
  const canSelectReports = isOrgAdmin || isProjectAdmin;
  const selectedForm = forms.find(f => f.id === selectedFormId);
  const { reports, linkedReports, componentsByReport } = useFormWorkspaceReports(selectedFormId || undefined);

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

  const tableConfig = {
    title: selectedForm ? `${selectedForm.name} Submissions` : 'Form Submissions',
    formId: selectedFormId,
    selectedColumns: selectedForm?.fields.map(f => f.id) || [],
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

  const headerActions = selectedFormId ? (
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
  ) : undefined;

  const toolbarStart = (
    <div className="flex items-center gap-2 shrink-0">
      <Select value={selectedFormId} onValueChange={setSelectedFormId}>
        <SelectTrigger className="w-40 h-7 text-sm" aria-label="Form">
          <SelectValue placeholder="Choose a form" />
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
          onChange={setSelectedReportIds}
        />
      ) : selectedReportIds.length > 0 ? (
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {selectedReportIds.length} report{selectedReportIds.length === 1 ? '' : 's'}
        </span>
      ) : null}
    </div>
  );

  return (
    <DashboardLayout
      title="Form Submissions"
      actions={headerActions}
      back={<PageBackButton onClick={handleBack}>Back</PageBackButton>}
      contentClassName="p-3 sm:p-3 lg:p-3 overflow-hidden"
    >
      <div className="h-full min-h-0 flex flex-col">
        {selectedFormId ? (
          <ResizablePanelGroup direction="vertical" autoSaveId="form-submissions-workspace" className="h-full min-h-0">
            <ResizablePanel defaultSize={34} minSize={12} maxSize={70} collapsible>
              <div className="h-full overflow-y-auto space-y-3 pr-0.5">
                <FormRecordsDashboard
                  formId={selectedFormId}
                  formName={selectedForm?.name}
                  fields={selectedForm?.fields || []}
                />
                <FormWorkspaceCharts
                  reports={reports}
                  linkedReports={linkedReports}
                  selectedIds={selectedReportIds}
                  componentsByReport={componentsByReport}
                  formName={selectedForm?.name}
                />
              </div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={66} minSize={28}>
              <div className="h-full min-h-0 pt-2">
                <DynamicTable
                  config={tableConfig}
                  isExpanded={isExpanded}
                  onExpandChange={setIsExpanded}
                  compactChrome
                  fillHeight
                  hideCreateButton
                  toolbarStart={toolbarStart}
                />
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : (
          <Card className="flex-1">
            <CardContent className="flex items-center justify-center h-full py-12">
              <div className="text-center text-muted-foreground">
                <FileText className="h-16 w-16 mx-auto mb-4 opacity-50" />
                <h3 className="text-lg font-semibold mb-2">No Form Selected</h3>
                <p>Select a form to view its submission data</p>
                <div className="mt-4 flex justify-center">{toolbarStart}</div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      <ReportSaveDialog
        isOpen={showSaveDialog}
        onOpenChange={setShowSaveDialog}
        tableConfig={tableConfig}
        formName={selectedForm?.name || ''}
      />
    </DashboardLayout>
  );
}
