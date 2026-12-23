import React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ArrowUpDown, Plus, X } from 'lucide-react';

export interface SortConfig {
  field: string;
  direction: 'asc' | 'desc';
  label: string;
}

interface SortingControlsProps {
  availableFields: { id: string; label: string }[];
  sortConfigs: SortConfig[];
  onAddSort: (field: string, label: string) => void;
  onRemoveSort: (index: number) => void;
  onToggleDirection: (index: number) => void;
  compact?: boolean;
}

export function SortingControls({
  availableFields,
  sortConfigs,
  onAddSort,
  onRemoveSort,
  onToggleDirection,
  compact,
}: SortingControlsProps) {
  const usedFields = sortConfigs.map(config => config.field);
  const availableSortFields = availableFields.filter(field => !usedFields.includes(field.id));

  return (
    <div className={compact ? "flex items-center gap-1 shrink-0" : "flex items-center gap-2 flex-wrap"}>
      {!compact && <span className="text-sm font-bold text-foreground">Sort by:</span>}
      
      {sortConfigs.map((config, index) => (
        <Badge key={`${config.field}-${index}`} variant="secondary" className="flex items-center gap-1">
          <button
            onClick={() => onToggleDirection(index)}
            className="flex items-center gap-1 hover:opacity-70"
          >
            <span>{config.label}</span>
            <ArrowUpDown className="icon-xs" />
            <span className="text-xs">{config.direction.toUpperCase()}</span>
          </button>
          <button
            onClick={() => onRemoveSort(index)}
            className="ml-1 hover:text-destructive"
          >
            <X className="icon-xs" />
          </button>
        </Badge>
      ))}

      {availableSortFields.length > 0 && (compact || sortConfigs.length === 0) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant={compact ? "ghost" : "outline"} size="sm" className={compact ? "h-7 px-2" : undefined}>
              {compact ? <ArrowUpDown className="h-3.5 w-3.5 mr-1 text-module-workflows" /> : <Plus className="icon-xs mr-1 text-module-workflows" />}
              {compact ? (sortConfigs.length ? `Sort (${sortConfigs.length})` : 'Sort') : 'Add Sort'}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {availableSortFields.map(field => (
              <DropdownMenuItem
                key={field.id}
                onClick={() => onAddSort(field.id, field.label)}
              >
                {field.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}