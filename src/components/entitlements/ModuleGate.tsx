import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock, Lock } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useEntitlements } from '@/hooks/useEntitlements';
import { MODULES, moduleBanner, moduleForPath, type AccessLevel, type ModuleKey } from '@/lib/entitlements/modules';

export function LockedModule({ module, compact = false }: { module: ModuleKey; compact?: boolean }) {
  const info = MODULES[module];
  return (
    <div className={compact ? 'py-4' : 'flex flex-1 items-center justify-center'}>
      <Card className="w-full max-w-lg">
        <div className="flex flex-col gap-2 p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-muted">
              <Lock className="h-4 w-4 text-muted-foreground" />
            </span>
            <div>
              <h2 className="text-lg font-semibold leading-tight">{info.name}</h2>
              <p className="text-sm text-muted-foreground">Not included in your organisation's plan</p>
            </div>
          </div>
          <p className="text-sm leading-snug text-muted-foreground">{info.summary}</p>
          <ul className="space-y-1">
            {info.benefits.map((benefit) => (
              <li key={benefit} className="flex items-start gap-2 text-sm">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
          <p className="rounded-md bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
            Organisation administrators can start a 14-day trial or pay from Billing. Payment turns the module on immediately.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild className="w-fit">
              <Link to="/billing">Open Billing</Link>
            </Button>
            <Button asChild variant="outline" className="w-fit">
              <Link to="/dashboard">Go to Overview</Link>
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

export function ModuleStatusBanner({ module }: { module: ModuleKey }) {
  const entitlements = useEntitlements();
  const banner = moduleBanner(entitlements, module);
  if (!banner) return null;
  return (
    <Alert variant={banner.tone === 'warning' ? 'destructive' : 'default'} className="mb-4">
      {banner.tone === 'warning' ? <AlertTriangle className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
      <AlertTitle>{banner.title}</AlertTitle>
      <AlertDescription>{banner.text}</AlertDescription>
    </Alert>
  );
}

export function ModuleGate({ module, children, compact = false }: { module: ModuleKey; children: ReactNode; compact?: boolean }) {
  const { levelOf } = useEntitlements();
  const level: AccessLevel = levelOf(module);
  if (level === 'none') return <LockedModule module={module} compact={compact} />;
  return (
    <>
      <div className="empty:hidden">
        <ModuleStatusBanner module={module} />
      </div>
      {children}
    </>
  );
}

/** Wraps the routed page: any URL that belongs to a paid module is gated in one place. */
export function ModulePathGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const module = moduleForPath(pathname);
  if (!module) return <>{children}</>;
  return <ModuleGate module={module}>{children}</ModuleGate>;
}
