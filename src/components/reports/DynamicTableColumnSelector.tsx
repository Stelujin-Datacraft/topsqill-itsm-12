import React from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuCheckboxItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Columns3 } from 'lucide-react';

interface FormField {
  id: string;
  label: string;
  field_type?: string;
  type?: string;
}

interface ColumnSelectorProps {
  formFields: FormField[];
  selectedColumns: string[];
  onColumnToggle: (fieldId: string) => void;
  compact?: boolean;
}

export function DynamicTableColumnSelector({ formFields, selectedColumns, onColumnToggle, compact }: ColumnSelectorProps) {
  // Since unwanted fields are already filtered out at the query level,
  // all formFields passed here are selectable
  const selectableFields = formFields;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={compact ? "ghost" : "outline"} size="sm" className={compact ? "h-7 px-2" : undefined}>
          <Columns3 className={`${compact ? 'h-3.5 w-3.5 mr-1' : 'icon-md mr-2'} text-module-reports`} />
          Columns ({selectedColumns.length})
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64 max-h-96 overflow-y-auto" align="end">
        <DropdownMenuLabel>Select Columns</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {selectableFields && selectableFields.length > 0 ? selectableFields.map((field) => (
          <DropdownMenuCheckboxItem
            key={field.id}
            checked={selectedColumns.includes(field.id)}
            onCheckedChange={(checked) => {
              // Prevent the dropdown from closing
              if (checked !== undefined) {
                onColumnToggle(field.id);
              }
            }}
            onSelect={(e) => {
              // Prevent the dropdown from closing when clicking on the item
              e.preventDefault();
            }}
          >
            <div className="flex flex-col">
              <span className="font-medium">{field.label || 'Unnamed Field'}</span>
              <span className="text-xs text-muted-foreground">{field.field_type || field.type || 'Unknown Type'}</span>
            </div>
          </DropdownMenuCheckboxItem>
        )) : (
          <div className="px-2 py-1 text-sm text-muted-foreground">
            No columns available
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}