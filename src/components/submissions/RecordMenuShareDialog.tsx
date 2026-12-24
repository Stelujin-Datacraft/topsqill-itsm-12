import { useEffect, useMemo, useState } from 'react';
import { Share2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { MultiSelect } from '@/components/ui/multi-select';
import { useReports } from '@/hooks/useReports';
import { useUsersAndGroups } from '@/hooks/useUsersAndGroups';
import { useRoles } from '@/hooks/useRoles';
import {
  EMPTY_RECORD_MENU_ACCESS,
  recordMenuAccessFromConfig,
  type RecordMenuAccess,
} from '@/lib/formDefaultReport';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';

interface RecordMenuShareDialogProps {
  reportId: string | null;
  reportName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function RecordMenuShareDialog({
  reportId,
  reportName,
  open,
  onOpenChange,
}: RecordMenuShareDialogProps) {
  const queryClient = useQueryClient();
  const { fetchReportComponents, updateReportComponent } = useReports();
  const { users, groups } = useUsersAndGroups();
  const { roles } = useRoles();
  const [access, setAccess] = useState<RecordMenuAccess>(EMPTY_RECORD_MENU_ACCESS);
  const [componentId, setComponentId] = useState<string | null>(null);
  const [componentConfig, setComponentConfig] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !reportId) return;
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const components = await fetchReportComponents(reportId);
        if (cancelled) return;
        const table = (components || []).find(
          (component: { type?: string }) => component.type === 'table' || component.type === 'dynamic-table',
        );
        const config = (table?.config && typeof table.config === 'object' ? table.config : {}) as Record<string, unknown>;
        setComponentId(table?.id || null);
        setComponentConfig(config);
        setAccess(recordMenuAccessFromConfig(config));
      } catch {
        if (!cancelled) toast.error('Could not load Record Menu access');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // fetchReportComponents is recreated each render; load only when the dialog target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reportId]);

  const userOptions = useMemo(
    () => users.map((user) => ({
      value: user.id,
      label: [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email,
    })),
    [users],
  );
  const groupOptions = useMemo(
    () => groups.map((group) => ({ value: group.id, label: group.name })),
    [groups],
  );
  const roleOptions = useMemo(
    () => roles.map((role) => ({ value: role.id, label: role.name })),
    [roles],
  );

  const save = async () => {
    if (!componentId) {
      toast.error('This Record Menu item has no table to attach sharing to');
      return;
    }
    setSaving(true);
    try {
      await updateReportComponent(componentId, {
        config: {
          ...componentConfig,
          recordMenuAccess: access,
        } as any,
      });
      await queryClient.invalidateQueries({ queryKey: ['form-workspace-reports'] });
      toast.success('Record Menu access updated');
      onOpenChange(false);
    } catch {
      toast.error('Could not save Record Menu access');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="h-4 w-4" />
            Share Record Menu
          </DialogTitle>
          <DialogDescription>
            {reportName ? `“${reportName}” is private to you and admins until you share it.` : 'Private to you and admins until you share it.'}
            {' '}Grant view access to users, groups, or roles.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <p className="text-sm text-muted-foreground py-6">Loading access…</p>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Users</Label>
              <MultiSelect
                options={userOptions}
                selected={access.userIds}
                onChange={(userIds) => setAccess((prev) => ({ ...prev, userIds }))}
                placeholder="Select users"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Groups</Label>
              <MultiSelect
                options={groupOptions}
                selected={access.groupIds}
                onChange={(groupIds) => setAccess((prev) => ({ ...prev, groupIds }))}
                placeholder="Select groups"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Roles</Label>
              <MultiSelect
                options={roleOptions}
                selected={access.roleIds}
                onChange={(roleIds) => setAccess((prev) => ({ ...prev, roleIds }))}
                placeholder="Select roles"
              />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" onClick={() => void save()} disabled={loading || saving || !componentId}>
            {saving ? 'Saving…' : 'Save access'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
