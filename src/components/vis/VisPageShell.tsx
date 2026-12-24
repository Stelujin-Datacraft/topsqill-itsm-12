import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { PageBackButton } from '@/components/PageBackButton';
import DashboardLayout from '@/components/DashboardLayout';

/**
 * Shared Integration Studio page chrome. Uses the same page header as the rest of the app.
 */
export function VisPageShell({
  children,
  className,
  title = 'Integration Studio',
  description,
  actions,
  backTo,
  backLabel = 'Back',
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  description?: string;
  actions?: ReactNode;
  backTo?: string;
  backLabel?: string;
}) {
  const resolvedBackLabel = backLabel.startsWith('Back')
    ? backLabel
    : `Back to ${backLabel}`;

  return (
    <DashboardLayout
      title={title}
      description={description}
      actions={actions}
      back={backTo ? <PageBackButton to={backTo}>{resolvedBackLabel}</PageBackButton> : undefined}
    >
      <div className={cn('space-y-5', className)}>
        {children}
      </div>
    </DashboardLayout>
  );
}

/** Kept so existing pages compile; the shared layout now owns the title and actions. */
export function VisPageHeader(_props: {
  eyebrow?: string;
  title: string;
  description?: string;
  backTo?: string;
  backLabel?: string;
  actions?: ReactNode;
}) {
  return null;
}

export function VisSubnav({
  active,
}: {
  active: 'dashboard' | 'integrations' | 'connections' | 'executions' | 'enterprise';
}) {
  const items = [
    { id: 'dashboard' as const, label: 'Dashboard', to: '/vis' },
    { id: 'integrations' as const, label: 'Integrations', to: '/vis/integrations' },
    { id: 'connections' as const, label: 'Connections', to: '/vis/connections' },
    { id: 'executions' as const, label: 'Executions', to: '/vis/executions' },
  ];

  return (
    <nav className="flex flex-wrap gap-1 border-b border-border/60 -mx-1 px-1 pb-px">
      {items.map((item) => {
        const isActive = item.id === active;
        return (
          <Link
            key={item.id}
            to={item.to}
            className={cn(
              'px-3 py-2 text-sm rounded-t-md transition-colors',
              isActive
                ? 'text-foreground font-medium border-b-2 border-primary -mb-px'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
