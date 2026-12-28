import React, { Suspense, createContext, useEffect, useMemo, useRef } from 'react';
import { Outlet } from 'react-router-dom';
import { SidebarProvider } from '@/components/ui/sidebar';
import { AppSidebar } from './AppSidebar';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { useDelegation } from '@/contexts/DelegationContext';
import { useAuth } from '@/contexts/AuthContext';
import { useProject } from '@/contexts/ProjectContext';
import { usePermissionRealtimeSync } from '@/hooks/usePermissionRealtimeSync';
import { useUnifiedAccessControl } from '@/hooks/useUnifiedAccessControl';
import { useOnboardingGate } from '@/hooks/useOnboardingGate';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { backend as supabase } from '@/services/api';
import { RouteLoader } from '@/components/RouteLoader';
import { ModulePathGate } from '@/components/entitlements/ModuleGate';
import { APP_HOME_PATH } from '@/lib/appHome';
import { isOnboardingEscapePath } from '@/lib/entitlements/onboarding';

// Context to signal that we're inside ProtectedLayout
// DashboardLayout checks this to avoid double-wrapping
export const LayoutContext = createContext<boolean>(false);

/**
  * Content loader with skeleton - shown during route transitions
  * Maintains layout structure for smoother visual experience
 */
function ContentLoader() {
  return (
    <div className="flex-1 p-4 sm:p-6 lg:p-8 app-shell-bg">
      <RouteLoader />
    </div>
  );
}
 
/**
 * Persistent layout wrapper for protected routes.
 * The sidebar stays mounted while only the content area (Outlet) suspends during route transitions.
 * This prevents the "full page loading" flash when navigating between lazy-loaded routes.
 */
const ProtectedLayout: React.FC = () => {
  const { user, userProfile, isLoading, profileError, retryProfile } = useAuth();
  const { currentProject, loading: projectLoading } = useProject();
  const { isImpersonating } = useImpersonation();
  const { isActingOnBehalf } = useDelegation();
  const { hasPermission, loading: permissionLoading } = useUnifiedAccessControl();
  const { isNewUser, checking: onboardingChecking } = useOnboardingGate();
  const location = useLocation();
  const navigate = useNavigate();
  const defaultDashboardChecked = useRef(false);
  const lastDefaultDashboardProjectId = useRef<string | null>(null);
  const hadAuthenticatedUserRef = useRef(false);

  useEffect(() => {
    if (user) {
      hadAuthenticatedUserRef.current = true;
    }
  }, [user]);

  const shouldKeepShellVisible = useMemo(
    () => hadAuthenticatedUserRef.current && !!user,
    [user]
  );
 
   // Enable real-time permission sync for authenticated users
   usePermissionRealtimeSync();

  // /dashboard no longer shows Overview. Open a default dashboard when one is assigned,
  // otherwise continue to the projects home.
  useEffect(() => {
    if (!user || isNewUser || location.pathname !== '/dashboard') {
      defaultDashboardChecked.current = false;
      lastDefaultDashboardProjectId.current = null;
      return;
    }

    if (projectLoading) return;
    if (!currentProject?.id) {
      navigate(APP_HOME_PATH, { replace: true });
      return;
    }

    const hasCheckedCurrentProject =
      defaultDashboardChecked.current &&
      lastDefaultDashboardProjectId.current === currentProject.id;

    if (hasCheckedCurrentProject) return;

    defaultDashboardChecked.current = true;
    lastDefaultDashboardProjectId.current = currentProject.id;

    const getDefaultReportForDashboard = async (dashboardId: string): Promise<string | null> => {
      try {
        const { data, error } = await supabase
          .from('reports')
          .select('id')
          .eq('dashboard_id', dashboardId)
          .eq('is_default_report', true)
          .limit(1)
          .maybeSingle();
        if (error) {
          console.error('[DefaultDashboard] Error checking default report:', error);
          return null;
        }
        return data?.id || null;
      } catch {
        return null;
      }
    };

    const checkDefaultDashboard = async () => {
      try {
        console.log('[DefaultDashboard] Checking for user:', user.id, 'project:', currentProject.id);
        
        // First check for a user-specific default assignment
        // Note: user_profiles.id may differ from auth user.id, so look up the profile id first
        const { data: userProfile } = await supabase
          .from('user_profiles')
          .select('id')
          .eq('id', user.id)
          .maybeSingle();

        const profileId = userProfile?.id || user.id;
        console.log('[DefaultDashboard] Profile ID:', profileId);

        const { data: userAssignment, error: userError } = await supabase
          .from('default_dashboard_users')
          .select('dashboard_id')
          .eq('project_id', currentProject.id)
          .eq('user_id', profileId)
          .limit(1)
          .maybeSingle();

        console.log('[DefaultDashboard] User assignment:', userAssignment, 'error:', userError);

        if (userAssignment?.dashboard_id && hasPermission('dashboards', 'read', userAssignment.dashboard_id)) {
          console.log('[DefaultDashboard] Redirecting to user-specific dashboard:', userAssignment.dashboard_id);
          // Check for a default report within this dashboard
          const defaultReportId = await getDefaultReportForDashboard(userAssignment.dashboard_id);
          if (defaultReportId && hasPermission('reports', 'read', defaultReportId)) {
            console.log('[DefaultDashboard] Redirecting to default report:', defaultReportId);
            navigate(`/report-view/${defaultReportId}`, { replace: true });
          } else {
            navigate(`/dashboard-view/${userAssignment.dashboard_id}`, { replace: true });
          }
          return;
        }

        // Then check for a project-wide default (default_for = 'all')
        const { data: projectDefault, error: projectError } = await supabase
          .from('dashboards')
          .select('id, default_for')
          .eq('project_id', currentProject.id)
          .eq('is_default', true)
          .limit(1)
          .maybeSingle();

        console.log('[DefaultDashboard] Project default:', projectDefault, 'error:', projectError);

        if (projectDefault?.id && (projectDefault as any).default_for === 'all' && hasPermission('dashboards', 'read', projectDefault.id)) {
          console.log('[DefaultDashboard] Redirecting to project-wide dashboard:', projectDefault.id);
          // Check for a default report within this dashboard
          const defaultReportId = await getDefaultReportForDashboard(projectDefault.id);
          if (defaultReportId && hasPermission('reports', 'read', defaultReportId)) {
            console.log('[DefaultDashboard] Redirecting to default report:', defaultReportId);
            navigate(`/report-view/${defaultReportId}`, { replace: true });
          } else {
            navigate(`/dashboard-view/${projectDefault.id}`, { replace: true });
          }
          return;
        }

        navigate(APP_HOME_PATH, { replace: true });
      } catch (err) {
        console.error('Failed to check default dashboard:', err);
        navigate(APP_HOME_PATH, { replace: true });
      }
    };

    checkDefaultDashboard();
  }, [currentProject?.id, projectLoading, user, location.pathname, navigate, hasPermission, permissionLoading, isNewUser]);

  // Auth loading state - show full page loader since we don't know if user is authenticated
  if (isLoading && !shouldKeepShellVisible) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <RouteLoader />
      </div>
    );
  }

  // No user - redirect to auth
  if (!user) {
    const returnTo = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/auth?returnTo=${returnTo}`} replace />;
  }

  // Profile failed to load due to transient DB error — show retry UI
  if (!userProfile && profileError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-center max-w-md">
          <h2 className="text-xl font-semibold mb-2">Connection Issue</h2>
          <p className="text-muted-foreground mb-4">
            We're having trouble connecting to the database. This is usually temporary.
          </p>
          <p className="text-xs text-muted-foreground mb-4 font-mono bg-muted p-2 rounded">
            {profileError}
          </p>
          <div className="flex gap-3 justify-center">
            <button
              onClick={async () => { await retryProfile(); }}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:opacity-90"
            >
              Retry
            </button>
            <button
              onClick={() => window.location.href = '/auth'}
              className="px-4 py-2 border border-border rounded-md hover:bg-muted"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // User is authenticated but profile is still being fetched in the background
  // (e.g., right after SIGNED_IN / TOKEN_REFRESHED, loadUserProfile runs in a setTimeout).
  // Show the loading skeleton instead of the misleading "Profile Setup Required" screen.
  if (!userProfile && shouldKeepShellVisible) {
    return (
      <LayoutContext.Provider value={true}>
        <SidebarProvider>
          <div className={`h-screen flex w-full ${isImpersonating || isActingOnBehalf ? 'pt-12' : ''}`}>
            <AppSidebar />
            <main className="flex-1 flex flex-col overflow-hidden min-h-0">
              <ContentLoader />
            </main>
          </div>
        </SidebarProvider>
      </LayoutContext.Provider>
    );
  }

  if (!userProfile) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <RouteLoader />
      </div>
    );
  }

  // Reserved: genuine missing-profile UI (kept disabled — profile is auto-created on signup/OAuth)
  if (false) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-center">
          <h2 className="text-xl font-semibold mb-2">Profile Setup Required</h2>
          <p className="text-muted-foreground mb-4">
            Your user profile is being created. Please wait a moment and refresh the page.
          </p>
          <button 
            onClick={() => window.location.reload()}
            className="text-primary hover:underline mr-4"
          >
            Refresh Page
          </button>
        </div>
      </div>
    );
  }

  // No organization - show error
  if (!userProfile.organization_id) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-center">
          <h2 className="text-xl font-semibold mb-2">Organization Required</h2>
          <p className="text-muted-foreground mb-4">
            Your account is not associated with an organization.
          </p>
          <button 
            onClick={() => window.location.href = '/auth'}
            className="text-primary hover:underline"
          >
            Return to authentication
          </button>
        </div>
      </div>
    );
  }

  // Authenticated - render layout with sidebar
  // Fresh start: AI Builder chat only (no left nav) until the user unlocks via the
  // form-created "View Form" CTA (opens /forms list).
  if (onboardingChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <RouteLoader />
      </div>
    );
  }

  if (isNewUser) {
    const escape = isOnboardingEscapePath(location.pathname);
    if (!escape && location.pathname !== '/build') {
      return <Navigate to="/build" replace />;
    }

    const showSidebar = escape;
    return (
      <LayoutContext.Provider value={true}>
        <SidebarProvider>
          <div className={`h-screen flex w-full ${isImpersonating || isActingOnBehalf ? 'pt-12' : ''}`}>
            {showSidebar ? <AppSidebar /> : null}
            <main className="flex-1 flex flex-col overflow-hidden min-h-0">
              <Suspense fallback={<ContentLoader />}>
                <ModulePathGate><Outlet /></ModulePathGate>
              </Suspense>
            </main>
          </div>
        </SidebarProvider>
      </LayoutContext.Provider>
    );
  }

  return (
    <LayoutContext.Provider value={true}>
      <SidebarProvider>
        <div className={`h-screen flex w-full ${isImpersonating || isActingOnBehalf ? 'pt-12' : ''}`}>
          <AppSidebar />
          <main className="flex-1 flex flex-col overflow-hidden min-h-0">
            {/* Suspense wraps only the content, sidebar stays visible */}
            <Suspense fallback={<ContentLoader />}>
              <ModulePathGate><Outlet /></ModulePathGate>
            </Suspense>
          </main>
        </div>
      </SidebarProvider>
    </LayoutContext.Provider>
  );
};

export default ProtectedLayout;
