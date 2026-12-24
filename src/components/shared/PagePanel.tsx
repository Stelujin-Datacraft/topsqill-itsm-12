import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Shared content panel used under the page header. */
export function PagePanel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('smart-panel space-y-5 rounded-lg border border-border bg-card p-4 shadow-sm sm:p-6', className)}>
      {children}
    </div>
  );
}
