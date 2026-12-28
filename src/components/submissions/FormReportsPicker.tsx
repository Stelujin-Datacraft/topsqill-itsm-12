import { BarChart3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { FormWorkspaceReport } from '@/hooks/useFormWorkspaceReports';

interface FormReportsPickerProps {
  reports: FormWorkspaceReport[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  defaultReportId?: string;
  disabled?: boolean;
  cardCount?: number;
  maxCards?: number;
}

export function FormReportsPicker({
  reports,
  selectedIds,
  onChange,
  defaultReportId,
  disabled,
  cardCount,
  maxCards,
}: FormReportsPickerProps) {
  const selected = new Set(selectedIds);

  const toggle = (id: string, next: boolean) => {
    const ids = next
      ? [...selectedIds, id]
      : selectedIds.filter((value) => value !== id);
    onChange(ids);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 px-2" disabled={disabled || reports.length === 0}>
          <BarChart3 className="h-3.5 w-3.5 mr-1.5 text-module-reports" />
          Reports
          {selectedIds.length > 0 && (
            <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 text-[11px] font-semibold text-primary">
              {selectedIds.length}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 max-h-80 overflow-y-auto bg-popover">
        <DropdownMenuLabel>
          Charts from this form’s reports
          {typeof cardCount === 'number' && typeof maxCards === 'number' ? (
            <span className="block font-normal text-muted-foreground">
              {cardCount} of {maxCards} reports · charts scale to the card, drag edges to enlarge
            </span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {reports.length === 0 ? (
          <div className="px-2 py-3 text-xs text-muted-foreground">No reports found for this form.</div>
        ) : (
          reports.map((report) => (
            <DropdownMenuCheckboxItem
              key={report.id}
              checked={selected.has(report.id)}
              onCheckedChange={(checked) => toggle(report.id, Boolean(checked))}
              onSelect={(event) => event.preventDefault()}
            >
              <span className="truncate">
                {report.name}
                {report.id === defaultReportId ? ' (Default)' : ''}
              </span>
            </DropdownMenuCheckboxItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
