import { Bookmark, Edit, Share2 } from 'lucide-react';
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
import { OpenLink } from '@/components/shared/OpenLink';

interface FormSavedReportsMenuProps {
  reports: FormWorkspaceReport[];
  defaultReportId?: string;
  currentUserId?: string;
  isAdmin?: boolean;
  onOpen: (reportId: string) => void;
  onEdit?: (reportId: string) => void;
  onShare?: (report: FormWorkspaceReport) => void;
}

export function FormSavedReportsMenu({
  reports,
  defaultReportId,
  currentUserId,
  isAdmin,
  onOpen,
  onEdit,
  onShare,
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
      <DropdownMenuContent align="start" className="w-80 max-h-80 overflow-y-auto bg-popover">
        <DropdownMenuLabel>Record Menu for this form</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {reports.length === 0 ? (
          <div className="px-2 py-3 text-xs text-muted-foreground">
            Save to Record Menu to add one. Only you and admins can see it until you share it.
          </div>
        ) : (
          reports.map((report) => {
            const canShare = Boolean(onShare && (isAdmin || (currentUserId && report.created_by === currentUserId)));
            return (
              <div key={report.id} className="flex items-center gap-0.5 pr-1">
                <DropdownMenuItem className="flex-1 min-w-0" onSelect={() => onOpen(report.id)}>
                  <span className="truncate">
                    <OpenLink to={`/report-view/${report.id}`}>{report.name}</OpenLink>
                    {report.id === defaultReportId ? ' (Default)' : ''}
                    {currentUserId && report.created_by === currentUserId && report.id !== defaultReportId ? ' · yours' : ''}
                  </span>
                </DropdownMenuItem>
                {onEdit ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    aria-label={`Edit ${report.name}`}
                    title="Edit Report"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onEdit(report.id);
                    }}
                  >
                    <Edit className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
                {canShare ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    aria-label={`Share ${report.name}`}
                    title="Share Report"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onShare?.(report);
                    }}
                  >
                    <Share2 className="h-3.5 w-3.5" />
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
