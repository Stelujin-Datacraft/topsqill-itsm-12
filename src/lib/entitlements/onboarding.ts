import type { AccessLevel } from './modules';

/**
 * First-run "AI Builder only, no sidebar" is for an org admin who can actually
 * use /build. Platform operators and orgs without AI Builder must keep the
 * sidebar or they cannot open Billing / Subscriptions.
 */
export function shouldSkipAiBuilderOnlyShell(input: {
  role?: string | null;
  isPlatformAdmin: boolean;
  entitlementsReady: boolean;
  aiBuilderLevel: AccessLevel;
}): boolean {
  if (input.role !== 'admin') return true;
  if (input.isPlatformAdmin) return true;
  if (input.entitlementsReady && input.aiBuilderLevel === 'none') return true;
  return false;
}

export function isOnboardingEscapePath(pathname: string): boolean {
  return (
    pathname === '/dashboard' ||
    pathname.startsWith('/dashboard/') ||
    pathname === '/billing' ||
    pathname.startsWith('/billing/') ||
    pathname === '/subscriptions' ||
    pathname.startsWith('/subscriptions/') ||
    pathname === '/platform/subscriptions' ||
    pathname.startsWith('/platform/subscriptions/')
  );
}
