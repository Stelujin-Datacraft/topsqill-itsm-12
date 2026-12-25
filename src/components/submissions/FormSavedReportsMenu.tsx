import { Bookmark, Star, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { FormWorkspaceReport } from '@/hooks/useFormWorkspaceReports';

interface FormSavedReportsMenuProps {
  reports: FormWorkspaceReport[];
  formDefaultReportId?: string;
  userDefaultReportId?: string | null;
  currentUserId?: string;
  isAdmin?: boolean;
  busyId?: string | null;
  onSelect: (reportId: string) => void;
  onMakeFormDefault?: (reportId: string) => void;
  onRemoveFormDefault?: () => void;
  onSetUserDefault?: (reportId: string) => void;
  onRemoveUserDefault?: () => void;
  onDelete?: (reportId: string) => void;
}

export function FormSavedReportsMenu({
  reports,
  formDefaultReportId,
  userDefaultReportId,
  currentUserId,
  isAdmin,
  busyId,
  onSelect,
  onMakeFormDefault,
  onRemoveFormDefault,
  onSetUserDefault,
  onRemoveUserDefault,
  onDelete,
}: FormSavedReportsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 px-2" aria-label="Record Menu">
          <Bookmark className="h-3.5 w-3.5 mr-1.5" />
          Record Menu
          {reports.length > 0 && (
            <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 text-[11px] font-semibold text-primary">
              {reports.length}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[32rem] max-h-80 overflow-y-auto bg-popover">
        <DropdownMenuLabel>Record Menu for this form</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {reports.length === 0 ? (
          <div className="px-2 py-3 text-xs text-muted-foreground">
            Save to Record Menu to add one. The list shows the menus you created and the default.
          </div>
        ) : (
          reports.map((report) => {
            const isFormDefault = report.id === formDefaultReportId;
            const isUserDefault = Boolean(userDefaultReportId && report.id === userDefaultReportId);
            const isOwn = Boolean(currentUserId && report.created_by === currentUserId);
            const canDelete = Boolean(onDelete && (isAdmin || isOwn));
            return (
              <div key={report.id} className="flex items-center gap-0.5 pr-1">
                <DropdownMenuItem
                  className="flex-1 min-w-0"
                  onSelect={() => onSelect(report.id)}
                >
                  <span className="truncate">
                    {report.name}
                    {isFormDefault ? ' (Default)' : ''}
                  </span>
                </DropdownMenuItem>
                {isAdmin && onMakeFormDefault && !isFormDefault ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 shrink-0 px-1.5 text-xs"
                    aria-label={`Make ${report.name} the default`}
                    disabled={busyId === report.id}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onMakeFormDefault(report.id);
                    }}
                  >
                    <Star className="h-3.5 w-3.5 mr-1" />
                    {busyId === report.id ? 'Saving…' : 'Make default'}
                  </Button>
                ) : null}
                {isAdmin && isFormDefault && onRemoveFormDefault ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 shrink-0 px-1.5 text-xs"
                    aria-label={`Remove ${report.name} as the default`}
                    disabled={busyId === report.id}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onRemoveFormDefault();
                    }}
                  >
                    {busyId === report.id ? 'Saving…' : 'Remove default'}
                  </Button>
                ) : null}
                {!isAdmin && isOwn && onSetUserDefault && !isUserDefault ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 shrink-0 px-1.5 text-xs"
                    aria-label={`Set ${report.name} as your default`}
                    disabled={busyId === report.id}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onSetUserDefault(report.id);
                    }}
                  >
                    <Star className="h-3.5 w-3.5 mr-1" />
                    Set default
                  </Button>
                ) : null}
                {!isAdmin && isOwn && isUserDefault && onRemoveUserDefault ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 shrink-0 px-1.5 text-xs"
                    aria-label={`Remove ${report.name} as your default`}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onRemoveUserDefault();
                    }}
                  >
                    Remove default
                  </Button>
                ) : null}
                {canDelete ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    aria-label={`Delete ${report.name}`}
                    title="Delete"
                    disabled={busyId === report.id}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onDelete?.(report.id);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-module-compliance" />
                  </Button>
                ) : null}
              </div>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
