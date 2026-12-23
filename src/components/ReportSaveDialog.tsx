
import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { useReports } from '@/hooks/useReports';
import { withFormRecordsConfig } from '@/lib/formDefaultReport';
import { toast } from '@/hooks/use-toast';
import { useQueryClient } from '@tanstack/react-query';

interface ReportSaveDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  tableConfig: any;
  formId: string;
  formName: string;
  canSetDefault?: boolean;
  existingDefault?: { id: string; name: string; description?: string | null } | null;
  onSaved?: (report: { id: string; name: string; isDefault: boolean }) => void | Promise<void>;
}

export function ReportSaveDialog({
  isOpen,
  onOpenChange,
  tableConfig,
  formId,
  formName,
  canSetDefault = false,
  existingDefault,
  onSaved,
}: ReportSaveDialogProps) {
  const [reportName, setReportName] = useState(`${formName} Data Table`);
  const [reportDescription, setReportDescription] = useState(`Records report for ${formName}`);
  const [makeDefault, setMakeDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    createReport,
    updateReport,
    saveReportComponent,
    updateReportComponent,
    fetchReportComponents,
    placeReportOnDefaultDashboard,
  } = useReports();

  const updateExistingDefault = Boolean(canSetDefault && makeDefault && existingDefault);

  useEffect(() => {
    if (!isOpen) return;
    const willMakeDefault = Boolean(canSetDefault && !existingDefault);
    setMakeDefault(willMakeDefault);
    setConfirmOpen(false);
    setReportName(`${formName} Data Table`);
    setReportDescription(
      willMakeDefault
        ? `Default records report for ${formName}`
        : `Records report for ${formName}`,
    );
  }, [isOpen, canSetDefault, existingDefault, formName]);

  const handleSave = async () => {
    try {
      setSaving(true);
      const isDefault = Boolean(canSetDefault && makeDefault);
      const tablePayload = withFormRecordsConfig(
        {
          ...tableConfig,
          title: reportName,
          description: reportDescription,
        },
        formId,
        isDefault,
      );

      let reportId = updateExistingDefault ? existingDefault?.id : undefined;

      if (updateExistingDefault && existingDefault) {
        await updateReport(existingDefault.id, {
          name: reportName,
          description: reportDescription,
        });
        const components = await fetchReportComponents(existingDefault.id);
        const tableComponent = (components || []).find(
          (component: { type?: string }) => component.type === 'table' || component.type === 'dynamic-table',
        );
        if (tableComponent?.id) {
          await updateReportComponent(tableComponent.id, { config: tablePayload as any });
        } else {
          await saveReportComponent({
            report_id: existingDefault.id,
            type: 'table',
            config: tablePayload as any,
            layout: { x: 0, y: 0, w: 12, h: 8 },
          });
        }
      } else {
        const report = await createReport({
          name: reportName,
          description: reportDescription,
        });
        if (!report) throw new Error('Report was not created');
        reportId = report.id;
        await saveReportComponent({
          report_id: report.id,
          type: 'table',
          config: tablePayload as any,
          layout: { x: 0, y: 0, w: 12, h: 8 },
        });
        try {
          await placeReportOnDefaultDashboard(report.id);
        } catch (attachError) {
          console.error('Could not attach report to dashboard', attachError);
        }
      }

      if (!reportId) throw new Error('Report id missing after save');

      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      await onSaved?.({ id: reportId, name: reportName, isDefault });

      toast({
        title: isDefault ? (updateExistingDefault ? 'Default report updated' : 'Default report saved') : 'Report saved',
        description: isDefault
          ? 'This is the default when anyone opens this form’s records.'
          : 'Open it anytime from Saved reports on this page.',
      });

      onOpenChange(false);
    } catch (error) {
      console.error('Error saving report:', error);
      toast({
        title: 'Error',
        description: 'Failed to save report',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {updateExistingDefault ? 'Update default report' : 'Save as Report'}
          </DialogTitle>
          <DialogDescription>
            {canSetDefault
              ? 'Admins can set the form default. Otherwise this report is added to Saved reports for people to open when they want.'
              : 'This report is added to Saved reports on this page. Click it there whenever you want to open it.'}
          </DialogDescription>
        </DialogHeader>
        
        <div className="space-y-4">
          <div>
            <Label htmlFor="report-name">Report Name</Label>
            <Input
              id="report-name"
              value={reportName}
              onChange={(e) => setReportName(e.target.value)}
              placeholder="Enter report name"
            />
          </div>
          
          <div>
            <Label htmlFor="report-description">Description</Label>
            <Textarea
              id="report-description"
              value={reportDescription}
              onChange={(e) => setReportDescription(e.target.value)}
              placeholder="Enter report description"
              rows={3}
            />
          </div>

          {canSetDefault && (
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <Checkbox
                checked={makeDefault}
                onCheckedChange={(checked) => setMakeDefault(checked === true)}
                className="mt-0.5"
              />
              <span>
                Make this the form default
                <span className="block text-xs text-muted-foreground font-normal">
                  Shown when anyone opens these records. Only admins can set this.
                </span>
              </span>
            </label>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => setConfirmOpen(true)}
            disabled={saving || !reportName.trim() || !formId}
          >
            {saving ? 'Saving...' : updateExistingDefault ? 'Update default' : 'Save report'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {updateExistingDefault ? 'Update the default report?' : 'Save as a new report?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {updateExistingDefault
                ? `This will update the default report “${existingDefault?.name}” to “${reportName.trim()}”.`
                : `This will create a new report named “${reportName.trim()}”. It will appear in Saved reports.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                setConfirmOpen(false);
                void handleSave();
              }}
              disabled={saving}
            >
              {updateExistingDefault ? 'Update default' : 'Save as new report'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
