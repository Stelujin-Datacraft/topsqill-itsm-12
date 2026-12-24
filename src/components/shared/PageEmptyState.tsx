import type { ReactNode } from 'react';

interface PageEmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
}

/** Shared empty state for collection pages. Primary create stays in the page header. */
export function PageEmptyState({ icon, title, description }: PageEmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      {icon ? <div className="mb-3 text-muted-foreground">{icon}</div> : null}
      <h3 className="text-lg font-semibold">{title}</h3>
      {description ? <p className="mt-1 max-w-md text-sm text-muted-foreground">{description}</p> : null}
    </div>
  );
}
