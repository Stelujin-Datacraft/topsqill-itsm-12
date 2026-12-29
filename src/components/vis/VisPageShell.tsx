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
  active: 'dashboard' | 'catalogue' | 'integrations' | 'connections' | 'mid' | 'executions' | 'enterprise';
}) {
  const items = [
    { id: 'dashboard' as const, label: 'Overview', to: '/vis' },
    { id: 'catalogue' as const, label: 'Catalogue', to: '/vis/catalogue' },
    { id: 'integrations' as const, label: 'Integrations', to: '/vis/integrations' },
    { id: 'connections' as const, label: 'Connections', to: '/vis/connections' },
    { id: 'mid' as const, label: 'MID servers', to: '/vis/mid-servers' },
    { id: 'executions' as const, label: 'Executions', to: '/vis/executions' },
  ];

  return (
    <nav className="inline-flex min-h-10 max-w-full items-center overflow-x-auto rounded-md bg-muted p-1 text-muted-foreground">
      {items.map((item) => {
        const isActive = item.id === active;
        return (
          <Link
            key={item.id}
            to={item.to}
            className={cn(
              'inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium transition-all',
              isActive
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'hover:text-foreground',
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
