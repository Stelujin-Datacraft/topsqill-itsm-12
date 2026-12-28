import { useEffect, useState } from 'react';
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
import { useReports } from '@/hooks/useReports';
import { recordMenuAccessFromConfig, withFormRecordsConfig, type RecordMenuView } from '@/lib/formDefaultReport';
import { toast } from '@/hooks/use-toast';
import { useQueryClient } from '@tanstack/react-query';

interface ReportSaveDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  tableConfig: any;
  formId: string;
  formName: string;
  recordMenuView?: RecordMenuView;
  onSaved?: (report: { id: string; name: string }) => void | Promise<void>;
}

export function ReportSaveDialog({
  isOpen,
  onOpenChange,
  tableConfig,
  formId,
  formName,
  recordMenuView,
  onSaved,
}: ReportSaveDialogProps) {
  const [reportName, setReportName] = useState(`${formName} Data Table`);
  const [reportDescription, setReportDescription] = useState(`Records report for ${formName}`);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const queryClient = useQueryClient();
  const { createReport, saveReportComponent } = useReports();

  useEffect(() => {
    if (!isOpen) return;
    setConfirmOpen(false);
    setReportName(`${formName} Data Table`);
    setReportDescription(`Records report for ${formName}`);
  }, [isOpen, formName]);

  const handleSave = async () => {
    try {
      setSaving(true);
      const existingAccess = recordMenuAccessFromConfig(tableConfig);
      const tablePayload = withFormRecordsConfig(
        {
          ...tableConfig,
          title: reportName,
          description: reportDescription,
          recordMenuAccess: existingAccess,
          recordMenuView: {
            reportIds: recordMenuView?.reportIds || [],
            chartLayouts: recordMenuView?.chartLayouts || {},
          },
        },
        formId,
        false,
      );
      const report = await createReport({
        name: reportName,
        description: reportDescription,
        dashboardId: null,
        isPublic: false,
      });
      if (!report) throw new Error('Report was not created');
      await saveReportComponent({
        report_id: report.id,
        type: 'table',
        config: tablePayload as any,
        layout: { x: 0, y: 0, w: 12, h: 8 },
      });

      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      await onSaved?.({ id: report.id, name: reportName });

      toast({
        title: 'Saved to Record Menu',
        description: 'Open it anytime from Record Menu on this page. An admin can make it the default from that list.',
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
          <DialogTitle>Save to Record Menu</DialogTitle>
          <DialogDescription>
            This is saved on this form’s Record Menu. It is not added to a dashboard. An admin chooses the default from the Record Menu list.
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
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => setConfirmOpen(true)}
            disabled={saving || !reportName.trim() || !formId}
          >
            {saving ? 'Saving...' : 'Save to Record Menu'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Save to Record Menu?</AlertDialogTitle>
            <AlertDialogDescription>
              {`This will save “${reportName.trim()}” to this form’s Record Menu. It will not be added to a dashboard.`}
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
              Save to Record Menu
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
