import { Bookmark } from 'lucide-react';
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
  defaultReportId?: string;
  currentUserId?: string;
  onOpen: (reportId: string) => void;
}

export function FormSavedReportsMenu({
  reports,
  defaultReportId,
  currentUserId,
  onOpen,
}: FormSavedReportsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 px-2" aria-label="Saved reports">
          <Bookmark className="h-3.5 w-3.5 mr-1.5" />
          Saved reports
          {reports.length > 0 && (
            <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 text-[11px] font-semibold text-primary">
              {reports.length}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 max-h-80 overflow-y-auto bg-popover">
        <DropdownMenuLabel>Reports saved from this records page</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {reports.length === 0 ? (
          <div className="px-2 py-3 text-xs text-muted-foreground">
            Save as Report to add one. Click a report here when you want to open it.
          </div>
        ) : (
          reports.map((report) => (
            <DropdownMenuItem key={report.id} onSelect={() => onOpen(report.id)}>
              <span className="truncate">
                {report.name}
                {report.id === defaultReportId ? ' (Default)' : ''}
                {currentUserId && report.created_by === currentUserId && report.id !== defaultReportId ? ' · yours' : ''}
              </span>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
