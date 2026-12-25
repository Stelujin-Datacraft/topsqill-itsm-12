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

function useBulkBarPlace() {
  const [place, setPlace] = useState<{ left: number; width: number; bottom: number } | null>(null);

  useLayoutEffect(() => {
    const update = () => {
      const main = document.querySelector('main');
      const footer = document.querySelector('[data-records-footer]');
      const mainRect = main?.getBoundingClientRect();
      const footerTop = footer?.getBoundingClientRect().top ?? window.innerHeight - 48;
      setPlace({
        left: mainRect?.left ?? 0,
        width: mainRect?.width ?? window.innerWidth,
        bottom: Math.max(window.innerHeight - footerTop + 8, 12),
      });
    };

    update();
    const observer = new ResizeObserver(update);
    const main = document.querySelector('main');
    const footer = document.querySelector('[data-records-footer]');
    if (main) observer.observe(main);
    if (footer) observer.observe(footer);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  return place;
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
  const place = useBulkBarPlace();

  if (selectedCount === 0) return null;

  const selectionLabel = selectedCount === 1 ? 'Record Selected' : 'Records Selected';

  return (
    <Card
      className="fixed left-1/2 z-50 w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 border-2 shadow-lg"
      style={place ? {
        left: place.left + place.width / 2,
        bottom: place.bottom,
        maxWidth: Math.max(place.width - 24, 240),
      } : { bottom: '4.75rem' }}
    >
      <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-2">
        <Badge variant="secondary" className="h-7 shrink-0 whitespace-nowrap px-2.5 text-xs font-medium leading-none">
          {selectedCount} {selectionLabel}
        </Badge>
        
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={onBulkEdit}
            className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap"
          >
            <Edit3 className="icon-md text-module-reports" />
            Bulk Edit
          </Button>

          <Button 
            variant="outline" 
            size="sm" 
            onClick={onMultiLineEdit}
            className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap"
          >
            <Users className="icon-md text-module-access" />
            Multi-Line Edit
          </Button>

          <Button 
            variant="outline" 
            size="sm" 
            onClick={onCopyRecords}
            className="flex h-8 shrink-0 items-center gap-2 whitespace-nowrap"
          >
            <Copy className="icon-md text-module-relationship" />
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
              <Play className="icon-md text-module-workflows" />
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
