import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bookmark, Edit, Eye, Share2, Star } from 'lucide-react';
import { RecordMenuShareDialog } from '@/components/submissions/RecordMenuShareDialog';
import type { FormWorkspaceReport } from '@/hooks/useFormWorkspaceReports';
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
  const [shareReport, setShareReport] = useState<FormWorkspaceReport | null>(null);
  const [localDefaultId, setLocalDefaultId] = useState<string | null>(null);
  const preferredDefaultReportId = localDefaultId || form?.shareSettings?.submissionsDefaultReportId;
  const { savedReports, defaultReport, loading } = useFormWorkspaceReports(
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
          ...form.shareSettings,
          submissionsDefaultReportId: reportId,
        },
      });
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
          Views saved from Form Submissions stay here. They are not added to dashboards.
          Each item is private to its creator and admins until they share it with users, groups, or roles.
          {canSetDefault ? ' Admins can mark one as the default records view.' : ''}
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
              const canShare = canSetDefault || report.created_by === userProfile?.id;
              return (
                <li key={report.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-sm">{report.name}</span>
                      {isDefault ? <Badge variant="secondary">Default</Badge> : null}
                    </div>
                    {report.description ? (
                      <p className="text-xs text-muted-foreground truncate">{report.description}</p>
                    ) : null}
                  </div>
                  {canShare ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 shrink-0"
                      onClick={() => setShareReport(report)}
                    >
                      <Share2 className="h-3.5 w-3.5 mr-1" />
                      Share
                    </Button>
                  ) : null}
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
                    title="View Report"
                    onClick={() => navigate(`/report-view/${report.id}`)}
                  >
                    <Eye className="h-3.5 w-3.5 mr-1" />
                    View
                  </Button>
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
      <RecordMenuShareDialog
        reportId={shareReport?.id || null}
        reportName={shareReport?.name}
        open={Boolean(shareReport)}
        onOpenChange={(open) => {
          if (!open) setShareReport(null);
        }}
      />
    </Card>
  );
}
