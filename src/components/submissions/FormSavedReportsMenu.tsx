import { Bookmark, Edit, Star } from 'lucide-react';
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
  makingDefaultId?: string | null;
  onOpen: (reportId: string) => void;
  onEdit?: (reportId: string) => void;
  onMakeDefault?: (reportId: string) => void;
}

export function FormSavedReportsMenu({
  reports,
  defaultReportId,
  currentUserId,
  isAdmin,
  makingDefaultId,
  onOpen,
  onEdit,
  onMakeDefault,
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
      <DropdownMenuContent align="start" className="w-96 max-h-80 overflow-y-auto bg-popover">
        <DropdownMenuLabel>Record Menu for this form</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {reports.length === 0 ? (
          <div className="px-2 py-3 text-xs text-muted-foreground">
            Save to Record Menu to add one. You see the ones you create and the default.
          </div>
        ) : (
          reports.map((report) => {
            const isDefault = report.id === defaultReportId;
            return (
              <div key={report.id} className="flex items-center gap-0.5 pr-1">
                <DropdownMenuItem className="flex-1 min-w-0" onSelect={() => onOpen(report.id)}>
                  <span className="truncate">
                    <OpenLink to={`/report-view/${report.id}`}>{report.name}</OpenLink>
                    {isDefault ? ' (Default)' : ''}
                    {currentUserId && report.created_by === currentUserId && !isDefault ? ' · yours' : ''}
                  </span>
                </DropdownMenuItem>
                {isAdmin && onMakeDefault && !isDefault ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 shrink-0 px-1.5 text-xs"
                    aria-label={`Make ${report.name} the default`}
                    disabled={makingDefaultId === report.id}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onMakeDefault(report.id);
                    }}
                  >
                    <Star className="h-3.5 w-3.5 mr-1" />
                    {makingDefaultId === report.id ? 'Saving…' : 'Make default'}
                  </Button>
                ) : null}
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
              </div>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
