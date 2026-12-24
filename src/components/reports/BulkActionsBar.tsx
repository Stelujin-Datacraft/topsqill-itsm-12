import React, { useLayoutEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Edit3, Trash2, X, Users, Copy, Play } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

interface BulkActionsBarProps {
  selectedCount: number;
  onBulkEdit: () => void;
  onMultiLineEdit: () => void;
  onCopyRecords: () => void;
  onBulkDelete: () => void;
  onClearSelection: () => void;
  onRetriggerSelected?: () => void;
  canDelete: boolean;
  hasWorkflows?: boolean;
}

function useMainColumnBox() {
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const main = document.querySelector('main');
    if (!main) return;

    const update = () => {
      const rect = main.getBoundingClientRect();
      setBox({ left: rect.left, width: rect.width });
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(main);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  return box;
}

export function BulkActionsBar({ 
  selectedCount, 
  onBulkEdit, 
  onMultiLineEdit,
  onCopyRecords,
  onBulkDelete, 
  onClearSelection,
  onRetriggerSelected,
  canDelete,
  hasWorkflows = false
}: BulkActionsBarProps) {
  const column = useMainColumnBox();

  if (selectedCount === 0) return null;

  const selectionLabel = selectedCount === 1 ? 'Record Selected' : 'Records Selected';
  const positionStyle = column
    ? { left: column.left + column.width / 2, maxWidth: Math.max(column.width - 24, 240) }
    : undefined;

  return (
    <Card
      className="fixed bottom-[4.75rem] left-1/2 z-50 w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 border-2 shadow-lg"
      style={positionStyle}
    >
      <div className="flex flex-nowrap items-center gap-3 overflow-x-auto px-3 py-2">
        <Badge variant="secondary" className="h-7 shrink-0 whitespace-nowrap px-2.5 text-xs font-medium leading-none">
          {selectedCount} {selectionLabel}
        </Badge>
        
        <div className="flex shrink-0 flex-nowrap items-center gap-2">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={onBulkEdit}
            className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap"
          >
            <Edit3 className="icon-md" />
            Bulk Edit
          </Button>

          <Button 
            variant="outline" 
            size="sm" 
            onClick={onMultiLineEdit}
            className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap"
          >
            <Users className="icon-md" />
            Multi-Line Edit
          </Button>

          <Button 
            variant="outline" 
            size="sm" 
            onClick={onCopyRecords}
            className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap"
          >
            <Copy className="icon-md" />
            Copy Record{selectedCount > 1 ? 's' : ''}
          </Button>

          {/* Run Workflow for Selected Records */}
          {hasWorkflows && onRetriggerSelected && (
            <Button 
              variant="outline" 
              size="sm" 
              onClick={onRetriggerSelected}
              className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap"
            >
              <Play className="icon-md" />
              Run Workflow ({selectedCount})
            </Button>
          )}
          
          {canDelete && (
            <Button 
              variant="destructive" 
              size="sm" 
              onClick={onBulkDelete}
              className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap"
            >
              <Trash2 className="icon-md" />
              Bulk Delete
            </Button>
          )}
          
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={onClearSelection}
            className="flex h-8 shrink-0 items-center gap-1 whitespace-nowrap"
          >
            <X className="icon-md" />
            Clear
          </Button>
        </div>
      </div>
    </Card>
  );
}
