import type { ReactNode } from 'react';

export interface StatusKanbanColumn<T> {
  key: string;
  label: string;
  items: T[];
}

interface StatusKanbanProps<T extends { id: string }> {
  columns: StatusKanbanColumn<T>[];
  renderItem: (item: T) => ReactNode;
  emptyLabel?: string;
}

/** Shared kanban board for collection pages. */
export function StatusKanban<T extends { id: string }>({
  columns,
  renderItem,
  emptyLabel = 'None',
}: StatusKanbanProps<T>) {
  return (
    <div className="flex gap-4 overflow-x-auto pb-2">
      {columns.map((column) => (
        <div
          key={column.key}
          className="flex w-72 shrink-0 flex-col rounded-lg border border-border bg-muted/30"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5 text-sm font-semibold">
            <span className="min-w-0 truncate">{column.label}</span>
            <span className="shrink-0 rounded-full bg-background px-2 text-xs text-muted-foreground">
              {column.items.length}
            </span>
          </div>
          <div className="min-h-[16rem] flex-1 space-y-3 p-3">
            {column.items.length === 0 ? (
              <p className="px-2 py-6 text-center text-xs text-muted-foreground">{emptyLabel}</p>
            ) : (
              column.items.map((item) => <div key={item.id}>{renderItem(item)}</div>)
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
