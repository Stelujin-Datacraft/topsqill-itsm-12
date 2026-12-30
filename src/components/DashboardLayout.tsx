import React, { useContext } from 'react';
import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { AppSidebar } from './AppSidebar';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { useDelegation } from '@/contexts/DelegationContext';
import { DelegationSwitcher } from './DelegationSwitcher';
import { LayoutContext } from './ProtectedLayout';
import { cn } from '@/lib/utils';

interface DashboardLayoutProps {
  children: React.ReactNode;
  title?: string;
  description?: string;
  actions?: React.ReactNode;
  /** Rendered beside the title, before the page actions. */
  back?: React.ReactNode;
  contentClassName?: string;
  /** Tighter header and page padding for record forms. */
  compact?: boolean;
}

/**
 * DashboardLayout component that provides the sidebar and header.
 * If rendered inside ProtectedLayout (via LayoutContext), it will skip
 * rendering the sidebar wrapper and only render the content with header.
 */
const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  children,
  title,
  description,
  actions,
  back,
  contentClassName,
  compact = false,
}) => {
  const { isImpersonating } = useImpersonation();
  const { isActingOnBehalf } = useDelegation();
  const isInsideLayout = useContext(LayoutContext);
  
  // Content with header - shared between both modes
  const content = (
    <>
      <header className={cn("sticky top-0 z-20 border-b border-border/60 bg-background/90 backdrop-blur-xl supports-[backdrop-filter]:bg-background/75 shrink-0 shadow-xs", compact ? "px-3 py-1" : "px-4 py-3 sm:py-3.5")}>
        <div className={cn("flex flex-col sm:flex-row sm:items-center sm:justify-between", compact ? "gap-1" : "gap-3")}>
          <div className={cn("flex min-w-0 flex-1 items-center", compact ? "gap-2" : "gap-3 sm:gap-4")}>
            <SidebarTrigger className="shrink-0" />
            {back ? <div className="shrink-0">{back}</div> : null}
            <div className="min-w-0 flex-1">
              {title && <h1 className={cn(compact ? "truncate text-sm font-semibold text-primary" : "page-header-title truncate")} title={title}>{title}</h1>}
              {description && <p className="page-header-description line-clamp-2 mt-0.5">{description}</p>}
            </div>
          </div>
          {actions ? (
            <div className="flex shrink-0 items-center justify-end gap-2 flex-wrap sm:flex-nowrap [&>*]:shrink-0">
              <DelegationSwitcher />
              {actions}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <DelegationSwitcher />
            </div>
          )}
        </div>
      </header>
      <div className={cn('flex-1 overflow-auto min-h-0 flex flex-col app-shell-bg', compact ? 'p-2' : 'p-4 sm:p-6 lg:p-8', contentClassName)}>
        {children}
      </div>
    </>
  );

  // If inside ProtectedLayout, just render content (sidebar already exists)
  if (isInsideLayout) {
    return content;
  }
  
  // Standalone mode - render full layout with sidebar (for pages not yet migrated)
  return (
    <SidebarProvider>
      <div className={`min-h-screen flex w-full ${isImpersonating || isActingOnBehalf ? 'pt-12' : ''}`}>
        <AppSidebar />
        <main className="flex-1 flex flex-col">
          {content}
        </main>
      </div>
    </SidebarProvider>
  );
};

export default DashboardLayout;
