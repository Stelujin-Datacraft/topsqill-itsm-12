
import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useReports } from '@/hooks/useReports';
import { withFormDefaultConfig } from '@/lib/formDefaultReport';
import { toast } from '@/hooks/use-toast';
import { useQueryClient } from '@tanstack/react-query';

interface ReportSaveDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  tableConfig: any;
  formId: string;
  formName: string;
  existingDefault?: { id: string; name: string; description?: string | null } | null;
  onSaved?: (report: { id: string; name: string }) => void | Promise<void>;
}

export function ReportSaveDialog({
  isOpen,
  onOpenChange,
  tableConfig,
  formId,
  formName,
  existingDefault,
  onSaved,
}: ReportSaveDialogProps) {
  const defaultName = `${formName} Data Table`;
  const defaultDescription = `Default records report for ${formName}`;
  const [reportName, setReportName] = useState(existingDefault?.name || defaultName);
  const [reportDescription, setReportDescription] = useState(
    existingDefault?.description || defaultDescription,
  );
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();
  const {
    createReport,
    updateReport,
    saveReportComponent,
    updateReportComponent,
    fetchReportComponents,
    placeReportOnDefaultDashboard,
  } = useReports();

  useEffect(() => {
    if (!isOpen) return;
    setReportName(existingDefault?.name || `${formName} Data Table`);
    setReportDescription(existingDefault?.description || `Default records report for ${formName}`);
  }, [isOpen, existingDefault, formName]);

  const handleSave = async () => {
    try {
      setSaving(true);
      const tablePayload = withFormDefaultConfig(
        {
          ...tableConfig,
          title: reportName,
          description: reportDescription,
        },
        formId,
      );

      let reportId = existingDefault?.id;

      if (existingDefault) {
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
          console.error('Could not attach default report to dashboard', attachError);
        }
      }

      if (!reportId) throw new Error('Report id missing after save');

      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      await onSaved?.({ id: reportId, name: reportName });

      toast({
        title: existingDefault ? 'Default report updated' : 'Default report saved',
        description: 'This report opens with the form’s records page.',
      });

      onOpenChange(false);
    } catch (error) {
      console.error('Error saving report:', error);
      toast({
        title: 'Error',
        description: 'Failed to save the default report',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{existingDefault ? 'Update default report' : 'Save default report'}</DialogTitle>
          <DialogDescription>
            {existingDefault
              ? 'Saving updates this form’s default report. It is shown whenever someone opens these records.'
              : 'This becomes the default report for this form. Opening records will show it. Saving again updates the same report.'}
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
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving || !reportName.trim() || !formId}>
            {saving ? 'Saving...' : existingDefault ? 'Update default' : 'Save as default'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
