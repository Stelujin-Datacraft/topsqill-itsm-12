import { useEffect, useState } from 'react';
import { Bookmark, Star, Trash2 } from 'lucide-react';
import { deleteRecordMenuReport, syncRecordMenuDefaultFlags } from '@/lib/recordMenuDefault';
import { parseShareSettings } from '@/lib/formShareSettings';
import { readRecordMenuUserDefault, writeRecordMenuUserDefault } from '@/lib/recordMenuUserDefault';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/AuthContext';
import { useForm } from '@/contexts/FormContext';
import { useFormLoader } from '@/hooks/useFormLoader';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useFormWorkspaceReports } from '@/hooks/useFormWorkspaceReports';
import { toast } from 'sonner';

export function FormRecordMenuPanel({ formId }: { formId?: string }) {
  const { userProfile } = useAuth();
  const { forms, updateForm } = useForm();
  const { form: loadedForm } = useFormLoader(formId);
  const { isOrgAdmin, isProjectAdmin } = useUnifiedAccessControl();
  const canSetDefault = isOrgAdmin || isProjectAdmin;
  const form = forms.find((item) => item.id === formId)
    || (loadedForm?.id === formId ? loadedForm : undefined);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [localDefaultId, setLocalDefaultId] = useState<string | null>(null);
  const [userDefaultReportId, setUserDefaultReportId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const preferredDefaultReportId = localDefaultId === ''
    ? undefined
    : (localDefaultId || parseShareSettings(form?.shareSettings).submissionsDefaultReportId);
  const { savedReports, defaultReport, componentsByReport, loading } = useFormWorkspaceReports(
    formId,
    preferredDefaultReportId,
    userProfile?.id,
  );

  useEffect(() => {
    setUserDefaultReportId(readRecordMenuUserDefault(userProfile?.id, formId));
  }, [formId, userProfile?.id]);

  const setDefault = async (reportId: string) => {
    if (!form || !canSetDefault) return;
    setSavingId(reportId);
    try {
      await updateForm(form.id, {
        shareSettings: {
          ...parseShareSettings(form.shareSettings),
          submissionsDefaultReportId: reportId,
        },
      });
      await syncRecordMenuDefaultFlags(form.id, reportId, componentsByReport);
      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      setLocalDefaultId(reportId);
      toast.success('Default Record Menu saved for this form');
    } catch {
      toast.error('Could not set the default Record Menu');
    } finally {
      setSavingId(null);
    }
  };

  const removeDefault = async () => {
    if (!form || !canSetDefault || !defaultReport) return;
    setSavingId(defaultReport.id);
    try {
      const nextSettings = { ...parseShareSettings(form.shareSettings) };
      delete nextSettings.submissionsDefaultReportId;
      await updateForm(form.id, { shareSettings: nextSettings });
      await syncRecordMenuDefaultFlags(form.id, '', componentsByReport);
      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      setLocalDefaultId('');
      toast.success('Default Record Menu removed');
    } catch {
      toast.error('Could not remove the default Record Menu');
    } finally {
      setSavingId(null);
    }
  };

  const setUserDefault = (reportId: string) => {
    if (!userProfile?.id || !formId || canSetDefault) return;
    const report = savedReports.find((item) => item.id === reportId);
    if (!report || report.created_by !== userProfile.id) return;
    writeRecordMenuUserDefault(userProfile.id, formId, reportId);
    setUserDefaultReportId(reportId);
    toast.success('Your default Record Menu is saved');
  };

  const removeUserDefault = () => {
    if (!userProfile?.id || !formId || canSetDefault) return;
    writeRecordMenuUserDefault(userProfile.id, formId, null);
    setUserDefaultReportId(null);
    toast.success('Your default Record Menu is removed');
  };

  const deleteItem = async (reportId: string) => {
    const report = savedReports.find((item) => item.id === reportId);
    if (!report || !formId) return;
    const isOwn = report.created_by === userProfile?.id;
    if (!canSetDefault && !isOwn) return;
    if (!window.confirm(`Delete “${report.name}” from Record Menu?`)) return;
    setSavingId(reportId);
    try {
      await deleteRecordMenuReport(reportId);
      if (canSetDefault && defaultReport?.id === reportId && form) {
        const nextSettings = { ...parseShareSettings(form.shareSettings) };
        delete nextSettings.submissionsDefaultReportId;
        await updateForm(form.id, { shareSettings: nextSettings });
        setLocalDefaultId('');
      }
      if (userDefaultReportId === reportId && userProfile?.id) {
        writeRecordMenuUserDefault(userProfile.id, formId, null);
        setUserDefaultReportId(null);
      }
      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      toast.success('Record Menu deleted');
    } catch {
      toast.error('Could not delete this Record Menu');
    } finally {
      setSavingId(null);
    }
  };

  if (!formId) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">
          Save the form first to manage Record Menu items.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Bookmark className="h-4 w-4" />
          Record Menu
        </CardTitle>
        <p className="text-sm text-muted-foreground font-normal">
          This stays a list. You see the Record Menus you created and the default.
          {canSetDefault ? ' Choose one item in the list to make it the default, remove the default, or delete it.' : ' You can set a default from a Record Menu you created, and delete one you created.'}
        </p>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading Record Menu…</p>
        ) : savedReports.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing saved yet. On Form Submissions, use Save to Record Menu.
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {savedReports.map((report) => {
              const isDefault = report.id === defaultReport?.id;
              const isOwn = report.created_by === userProfile?.id;
              const isUserDefault = userDefaultReportId === report.id;
              return (
                <li key={report.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm">{report.name}</span>
                      {isDefault ? <Badge variant="secondary">Default</Badge> : null}
                    </div>
                    {report.description ? (
                      <p className="text-xs text-muted-foreground truncate">{report.description}</p>
                    ) : null}
                  </div>
                  {canSetDefault && !isDefault ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 shrink-0"
                      disabled={savingId === report.id}
                      onClick={() => void setDefault(report.id)}
                    >
                      <Star className="h-3.5 w-3.5 mr-1" />
                      {savingId === report.id ? 'Saving…' : 'Make default'}
                    </Button>
                  ) : null}
                  {canSetDefault && isDefault ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 shrink-0"
                      disabled={savingId === report.id}
                      onClick={() => void removeDefault()}
                    >
                      {savingId === report.id ? 'Saving…' : 'Remove default'}
                    </Button>
                  ) : null}
                  {!canSetDefault && isOwn && !isUserDefault ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 shrink-0"
                      onClick={() => setUserDefault(report.id)}
                    >
                      Set default
                    </Button>
                  ) : null}
                  {!canSetDefault && isOwn && isUserDefault ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 shrink-0"
                      onClick={() => removeUserDefault()}
                    >
                      Remove default
                    </Button>
                  ) : null}
                  {canSetDefault || isOwn ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 shrink-0"
                      disabled={savingId === report.id}
                      onClick={() => void deleteItem(report.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1 text-module-compliance" />
                      Delete
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
