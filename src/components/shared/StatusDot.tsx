import { cn } from '@/lib/utils';

export function statusDotClass(status?: string | null): string {
  const key = (status || '').toLowerCase().replace(/[\s_-]+/g, '');
  if (key === 'active' || key === 'published') return 'bg-emerald-500';
  if (key === 'inactive' || key === 'archived') return 'bg-red-500';
  if (key === 'draft') return 'bg-amber-500';
  if (key === 'completed' || key === 'approved') return 'bg-blue-500';
  return 'bg-slate-400';
}

export function StatusDot({ status, className }: { status?: string | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('h-3 w-3 shrink-0 rounded-full', statusDotClass(status), className)}
    />
  );
}
