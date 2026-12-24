import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark, Edit, Star } from 'lucide-react';
import { OpenLink } from '@/components/shared/OpenLink';
import { syncRecordMenuDefaultFlags } from '@/lib/recordMenuDefault';
import { parseShareSettings } from '@/lib/formShareSettings';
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
  const navigate = useNavigate();
  const { userProfile } = useAuth();
  const { forms, updateForm } = useForm();
  const { form: loadedForm } = useFormLoader(formId);
  const { isOrgAdmin, isProjectAdmin, checkPermissionWithAlert } = useUnifiedAccessControl();
  const canSetDefault = isOrgAdmin || isProjectAdmin;
  const form = forms.find((item) => item.id === formId)
    || (loadedForm?.id === formId ? loadedForm : undefined);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [localDefaultId, setLocalDefaultId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const preferredDefaultReportId = localDefaultId || parseShareSettings(form?.shareSettings).submissionsDefaultReportId;
  const { savedReports, defaultReport, componentsByReport, loading } = useFormWorkspaceReports(
    formId,
    preferredDefaultReportId,
    userProfile?.id,
  );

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
          {canSetDefault ? ' Choose one item in the list to make it the default.' : ''}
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
              return (
                <li key={report.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <OpenLink to={`/report-view/${report.id}`} className="truncate text-sm">{report.name}</OpenLink>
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 shrink-0"
                    title="Edit Report"
                    onClick={() => {
                      if (!checkPermissionWithAlert('reports', 'update', report.id)) return;
                      navigate(`/report-editor/${report.id}`);
                    }}
                  >
                    <Edit className="h-3.5 w-3.5 mr-1" />
                    Edit
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
