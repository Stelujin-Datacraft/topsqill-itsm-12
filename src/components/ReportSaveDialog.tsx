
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
import { recordMenuAccessFromConfig, withFormRecordsConfig } from '@/lib/formDefaultReport';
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
      let existingAccess = recordMenuAccessFromConfig(tableConfig);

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
        existingAccess = recordMenuAccessFromConfig(tableComponent?.config ?? tableConfig);
        const tablePayload = withFormRecordsConfig(
          {
            ...tableConfig,
            title: reportName,
            description: reportDescription,
            recordMenuAccess: existingAccess,
          },
          formId,
          isDefault,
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
        const tablePayload = withFormRecordsConfig(
          {
            ...tableConfig,
            title: reportName,
            description: reportDescription,
            recordMenuAccess: existingAccess,
          },
          formId,
          isDefault,
        );
        const report = await createReport({
          name: reportName,
          description: reportDescription,
          dashboardId: null,
          isPublic: false,
        });
        if (!report) throw new Error('Report was not created');
        reportId = report.id;
        await saveReportComponent({
          report_id: report.id,
          type: 'table',
          config: tablePayload as any,
          layout: { x: 0, y: 0, w: 12, h: 8 },
        });
      }

      if (!reportId) throw new Error('Report id missing after save');

      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      await onSaved?.({ id: reportId, name: reportName, isDefault });

      toast({
        title: isDefault ? (updateExistingDefault ? 'Default Record Menu updated' : 'Default Record Menu saved') : 'Saved to Record Menu',
        description: isDefault
          ? 'This is the default when anyone opens this form’s records. Admins can change it in Form Builder → Record Menu.'
          : 'Open it anytime from Record Menu on this page. It is not added to a dashboard.',
      });

      onOpenChange(false);
    } catch (error) {
      console.error('Error saving report:', error);
      toast({
        title: 'Error',
        description: 'Failed to save Record Menu',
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
            {updateExistingDefault ? 'Update default Record Menu' : 'Save to Record Menu'}
          </DialogTitle>
          <DialogDescription>
            {canSetDefault
              ? 'This is saved on the form’s Record Menu, not on a dashboard. Admins can also set the default in Form Builder → Record Menu.'
              : 'This is saved on this form’s Record Menu. It is not added to a dashboard.'}
          </DialogDescription>
        </DialogHeader>
        
        <div className="space-y-4">
          <div>
            <Label htmlFor="report-name">Record Menu name</Label>
            <Input
              id="report-name"
              value={reportName}
              onChange={(e) => setReportName(e.target.value)}
              placeholder="Enter Record Menu name"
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
            {saving ? 'Saving...' : updateExistingDefault ? 'Update default' : 'Save to Record Menu'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {updateExistingDefault ? 'Update the default Record Menu?' : 'Save to Record Menu?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {updateExistingDefault
                ? `This will update the default Record Menu “${existingDefault?.name}” to “${reportName.trim()}”.`
                : `This will save “${reportName.trim()}” to this form’s Record Menu. It will not be added to a dashboard.`}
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
              {updateExistingDefault ? 'Update default' : 'Save to Record Menu'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
