import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PageToolbarProps {
  left?: ReactNode;
  right?: ReactNode;
  className?: string;
}

/** View controls on the left, search and counts on the right. */
export function PageToolbar({ left, right, className }: PageToolbarProps) {
  return (
    <div className={cn('flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between', className)}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">{left}</div>
      <div className="flex min-w-0 flex-wrap items-center gap-3 sm:justify-end">{right}</div>
    </div>
  );
}
