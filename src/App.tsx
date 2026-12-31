
import React, { Suspense, lazy } from 'react';
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { AuthProvider } from "@/contexts/AuthContext";
import { RouteSeo } from "@/components/RouteSeo";
import { OrganizationProvider } from "@/contexts/OrganizationContext";
import { ProjectProvider } from "@/contexts/ProjectContext";
import { FormProvider } from "@/contexts/FormContext";
import { WorkflowProvider } from "@/contexts/WorkflowContext";
import { ImpersonationProvider } from "@/contexts/ImpersonationContext";
import { DelegationProvider } from "@/contexts/DelegationContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { SessionTimeoutWarning } from "@/components/SessionTimeoutWarning";
import { ImpersonationBanner } from "@/components/ImpersonationBanner";
import { DelegationBanner } from "@/components/DelegationBanner";
import ProtectedLayout from "@/components/ProtectedLayout";
import PasswordExpiryWarning from "./components/PasswordExpiryWarning";
import { AIChatbot } from "./components/ai/AIChatbot";
import { useEntitlements } from "@/hooks/useEntitlements";
import { canUse as canUseModule } from "@/lib/entitlements/modules";
import { RouteLoader } from "./components/RouteLoader";
import { PromotionalTransferGate } from "./components/PromotionalTransferGate";
import { ReLeadgenGate } from "./components/re/ReLeadgenGate";

// Wrap React.lazy with retry + reload-on-failure to handle stale chunk hashes after redeploys
const lazyWithRetry = <T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) =>
  lazy(async () => {
    const RELOAD_KEY = 'lovable:chunk-reloaded';
    try {
      return await factory();
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isChunkErr =
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed') ||
        msg.includes('error loading dynamically imported module');
      // Only auto-reload in production. In dev/preview, Vite HMR can
      // transiently fail dynamic imports — reloading causes an annoying
      // refresh loop. Just rethrow so the RouteLoader error boundary handles it.
      if (isChunkErr && typeof window !== 'undefined' && import.meta.env.PROD) {
        if (!sessionStorage.getItem(RELOAD_KEY)) {
          sessionStorage.setItem(RELOAD_KEY, '1');
          window.location.reload();
          // Return a never-resolving promise while reload happens
          return new Promise(() => {}) as any;
        }
      }
      throw err;
    }
  });

// Eagerly loaded routes (critical path - should load immediately)
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import NotFound from "./pages/NotFound";
import DashboardLanding from "./pages/DashboardLanding";
const AIStudio = lazyWithRetry(() => import("./pages/AIStudio"));
import QueryPage from "./pages/QueryPage";
import Forms from "./pages/Forms";
import GeneratedAssessments from "./pages/GeneratedAssessments";
import Workflows from "./pages/Workflows";
import Reports from "./pages/Reports";
import KnowledgeBase from "./pages/KnowledgeBase";

// Lazy loaded routes - keep deep/secondary pages split, but eager-load the
// main module entry pages to avoid a dev-only double loading sequence
// (route chunk loader first, then page data loader).
const Documentation = lazyWithRetry(() => import("./pages/Documentation"));
const AuthCallback = lazyWithRetry(() => import("./pages/AuthCallback"));
const VerifySignup = lazyWithRetry(() => import("./pages/VerifySignup"));
const ForgotPassword = lazyWithRetry(() => import("./pages/ForgotPassword"));
const AcceptInvitation = lazyWithRetry(() => import("./pages/AcceptInvitation"));
const Solutions = lazyWithRetry(() => import("./pages/Solutions"));
const Contact = lazyWithRetry(() => import("./pages/Contact"));
const About = lazyWithRetry(() => import("./pages/About"));
const Privacy = lazyWithRetry(() => import("./pages/Privacy"));
const Terms = lazyWithRetry(() => import("./pages/Terms"));
const Pricing = lazyWithRetry(() => import("./pages/Pricing"));
const Blog = lazyWithRetry(() => import("./pages/Blog"));
const BlogPost = lazyWithRetry(() => import("./pages/BlogPost"));
const BlogAdmin = lazyWithRetry(() => import("./pages/BlogAdmin"));
const PromotionalTransferDashboard = lazyWithRetry(() => import("./pages/PromotionalTransferDashboard"));
const PromotionalTransferWizard = lazyWithRetry(() => import("./pages/PromotionalTransferWizard"));
const PromotionalTransferDetail = lazyWithRetry(() => import("./pages/PromotionalTransferDetail"));
const PromotionalTransferHistory = lazyWithRetry(() => import("./pages/PromotionalTransferHistory"));
const ReShell = lazyWithRetry(() => import("./pages/re/ReShell"));
const ReDashboard = lazyWithRetry(() => import("./pages/re/ReDashboard"));
const ReLeadsPage = lazyWithRetry(() => import("./pages/re/ReLeadsPage"));
const ReListingsPage = lazyWithRetry(() => import("./pages/re/ReListingsPage"));
const ReProfilesPage = lazyWithRetry(() => import("./pages/re/ReProfilesPage"));
const ReSourcesPage = lazyWithRetry(() => import("./pages/re/ReSourcesPage"));
const ReHomeFeed = lazyWithRetry(() => import("./pages/re/ReHomeFeed"));
const ReNetworkPage = lazyWithRetry(() => import("./pages/re/ReNetworkPage"));
const RePropertiesPage = lazyWithRetry(() => import("./pages/re/RePropertiesPage"));
const ReMessagesPage = lazyWithRetry(() => import("./pages/re/ReMessagesPage"));
const ReNotificationsPage = lazyWithRetry(() => import("./pages/re/ReNotificationsPage"));
const RePublicProfilePage = lazyWithRetry(() => import("./pages/re/RePublicProfilePage"));
const MarketHome = lazyWithRetry(() => import("./pages/MarketHome"));
import { SiteAnalytics } from "@/components/SiteAnalytics";
import { MARKET_CODES } from "@/content/markets";

// Forms feature
const FormBuilder = lazyWithRetry(() => import("./pages/FormBuilder"));
const FormEdit = lazyWithRetry(() => import("./pages/FormEdit"));
const FormSolutions = lazyWithRetry(() => import("./pages/FormSolutions"));
const PlatformSubscriptions = lazyWithRetry(() => import("./pages/PlatformSubscriptions"));
const OrgBilling = lazyWithRetry(() => import("./pages/OrgBilling"));
const FormSolutionDetail = lazyWithRetry(() => import("./pages/FormSolutionDetail"));
const FormView = lazyWithRetry(() => import("./pages/FormView"));
const FormSubmission = lazyWithRetry(() => import("./pages/FormSubmission"));
const PublicFormView = lazyWithRetry(() => import("./pages/PublicFormView"));
const FormPreviewPage = lazyWithRetry(() => import("./pages/FormPreviewPage"));
const FormAccessManagement = lazyWithRetry(() => import("./pages/FormAccessManagement"));
const SubmissionView = lazyWithRetry(() => import("./pages/SubmissionView"));
const FormSubmissionsTable = lazyWithRetry(() => import("./pages/FormSubmissionsTable"));

// Workflows feature
const WorkflowDesignerPage = lazyWithRetry(() => import("./pages/WorkflowDesignerPage"));
const WorkflowViewerPage = lazyWithRetry(() => import("./pages/WorkflowViewer"));
const WorkflowAccessManagement = lazyWithRetry(() => import("./pages/WorkflowAccessManagement"));

// Reports feature
const ReportEditor = lazyWithRetry(() => import("./pages/ReportEditor"));
const ReportViewerPage = lazyWithRetry(() => import("./pages/ReportViewer"));
const ReportAccessManagement = lazyWithRetry(() => import("./pages/ReportAccessManagement"));
const DashboardView = lazyWithRetry(() => import("./pages/DashboardView"));
const RelationshipMap = lazyWithRetry(() => import("./pages/RelationshipMap"));

// Admin & Settings
const Users = lazyWithRetry(() => import("./pages/Users"));
const ApiIntegration = lazyWithRetry(() => import("./pages/ApiIntegration"));
const Integrations = lazyWithRetry(() => import("./pages/Integrations"));
const VisDescribe = lazyWithRetry(() => import("./pages/vis/VisDescribe"));
const VisIntegrationsList = lazyWithRetry(() => import("./pages/vis/VisIntegrationsList"));
const VisIntegrationDetail = lazyWithRetry(() => import("./pages/vis/VisIntegrationDetail"));
const VisConnections = lazyWithRetry(() => import("./pages/vis/VisConnections"));
const VisCatalogue = lazyWithRetry(() => import("./pages/vis/VisCatalogue"));
const VisMidServers = lazyWithRetry(() => import("./pages/vis/VisMidServers"));
const VisExecutions = lazyWithRetry(() => import("./pages/vis/VisExecutions"));
const VisEnterprise = lazyWithRetry(() => import("./pages/vis/VisEnterprise"));
const ApiDocs = lazyWithRetry(() => import("./pages/ApiDocs"));
const RolesAndAccess = lazyWithRetry(() => import("./pages/RolesAndAccess"));
const Projects = lazyWithRetry(() => import("./pages/Projects"));
const ProjectOverview = lazyWithRetry(() => import("./components/projects/ProjectOverview"));
const ProjectAccessPage = lazyWithRetry(() => import("./components/projects/ProjectAccessPage"));
const Organizations = lazyWithRetry(() => import("./pages/Organizations"));
const Settings = lazyWithRetry(() => import("./pages/Settings"));
const AnalyticsDashboard = lazyWithRetry(() => import("./pages/AnalyticsDashboard"));
const DataTableBuilder = lazyWithRetry(() => import("./pages/DataTableBuilder"));
const EmailConfigPage = lazyWithRetry(() => import("./pages/EmailConfigPage"));
const DataFeeds = lazyWithRetry(() => import("./pages/DataFeeds"));
const EmailTemplatesPage = lazyWithRetry(() => import("./pages/EmailTemplatesPage"));
const SettingsPage = lazyWithRetry(() => import("./pages/SettingsPage"));
const UserProfile = lazyWithRetry(() => import("./pages/UserProfile"));
const ChangePassword = lazyWithRetry(() => import("./pages/ChangePassword"));
const ManageSessions = lazyWithRetry(() => import("./pages/ManageSessions"));
const AuditLogs = lazyWithRetry(() => import("./pages/AuditLogs"));
const FormAuditLogs = lazyWithRetry(() => import("./pages/FormAuditLogs"));
const InvestigateAccess = lazyWithRetry(() => import("./pages/InvestigateAccess"));
const LdapSettings = lazyWithRetry(() => import("./pages/LdapSettings"));
const SLAManagementPage = lazyWithRetry(() => import("./pages/SLAManagementPage"));
const RecordDelegations = lazyWithRetry(() => import("./pages/RecordDelegations"));

// Policies / Knowledge Base feature
const Policies = lazyWithRetry(() => import("./pages/Policies"));
const KnowledgeBaseFolder = lazyWithRetry(() => import("./pages/KnowledgeBaseFolder"));
const PolicyDetail = lazyWithRetry(() => import("./pages/PolicyDetail"));
const CreatePolicy = lazyWithRetry(() => import("./pages/CreatePolicy"));
const CreateTemplate = lazyWithRetry(() => import("./pages/CreateTemplate"));

// Compliance, Audit, Evidence
const CompliancePage = lazyWithRetry(() => import("./pages/CompliancePage"));
const AuditProgramsPage = lazyWithRetry(() => import("./pages/AuditProgramsPage"));
const EvidenceLockerPage = lazyWithRetry(() => import("./pages/EvidenceLockerPage"));

// IT Asset Management
const ITAssets = lazyWithRetry(() => import("./pages/ITAssets"));
const ProjectPerformance = lazyWithRetry(() => import("./pages/ProjectPerformance"));

// Performance-optimized React Query configuration
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Data remains fresh for 5 minutes - prevents unnecessary refetches on navigation.
      // Realtime subscriptions push live updates when data actually changes.
      staleTime: 5 * 60 * 1000,
      // Cache data retained for 15 minutes after becoming unused
      gcTime: 15 * 60 * 1000,
      // Don't refetch on window focus - realtime keeps data fresh
      refetchOnWindowFocus: false,
      // Don't refetch on remount within staleTime - eliminates top loading bar flash on navigation
      refetchOnMount: false,
      // Avoid reconnect-triggered refetch flashes right after navigation.
      // Realtime subscriptions and explicit invalidations keep data fresh.
      refetchOnReconnect: false,
      // Retry failed requests once with delay
      retry: 1,
      retryDelay: 1000,
    },
  },
});

// Hide the floating AI chatbot on public marketing pages
const CHATBOT_HIDDEN_PATHS = ['/', '/about', '/contact', '/solutions', '/privacy', '/terms', '/docs'];

const ChatbotGate = () => {
  const location = useLocation();
  const { levelOf } = useEntitlements();
  const hidden =
    CHATBOT_HIDDEN_PATHS.includes(location.pathname) ||
    location.pathname.startsWith('/solutions');
  if (hidden || !canUseModule(levelOf('ai-builder'))) return null;
  return <AIChatbot />;
};

const RedirectWithId = ({ to }: { to: (id: string) => string }) => {
  const { id } = useParams();
  if (!id) return <Navigate to="/projects" replace />;
  return <Navigate to={to(id)} replace />;
};

const App = () => (
  <HelmetProvider>
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
    <AuthProvider>
      <ImpersonationProvider>
        <DelegationProvider>
         <OrganizationProvider>
          <ProjectProvider>
            <FormProvider>
              <WorkflowProvider>
                <TooltipProvider>
                  <Toaster />
                  <Sonner />
                  <SessionTimeoutWarning />
                  <ImpersonationBanner />
                  <DelegationBanner />
                  <BrowserRouter>
                    <RouteSeo />
                    <SiteAnalytics />
                    <PasswordExpiryWarning />
                    <Routes>
                      {/* Public routes - eagerly loaded */}
                      <Route path="/" element={<Index />} />
                      <Route path="/features" element={<Index />} />
                      <Route path="/showcase" element={<Index />} />
                      <Route path="/roadmap" element={<Index />} />
                      <Route path="/investors" element={<Index />} />
                      <Route path="/faq" element={<Index />} />
                      <Route path="/auth" element={<Auth />} />
                      <Route path="/login" element={<Navigate to="/auth" replace />} />
                      <Route path="/verify-signup" element={
                        <Suspense fallback={<RouteLoader />}>
                          <VerifySignup />
                        </Suspense>
                      } />
                      <Route path="/auth/callback" element={
                        <Suspense fallback={<RouteLoader />}>
                          <AuthCallback />
                        </Suspense>
                      } />
                      
                      {/* Public routes - lazy loaded */}
                      <Route path="/docs" element={
                        <Suspense fallback={<RouteLoader />}>
                          <Documentation />
                        </Suspense>
                      } />
                      <Route path="/solutions" element={
                        <Suspense fallback={<RouteLoader />}>
                          <Solutions />
                        </Suspense>
                      } />
                      <Route path="/contact" element={
                        <Suspense fallback={<RouteLoader />}>
                          <Contact />
                        </Suspense>
                      } />
                      <Route path="/about" element={
                        <Suspense fallback={<RouteLoader />}>
                          <About />
                        </Suspense>
                      } />
                      <Route path="/privacy" element={
                        <Suspense fallback={<RouteLoader />}>
                          <Privacy />
                        </Suspense>
                      } />
                      <Route path="/terms" element={
                        <Suspense fallback={<RouteLoader />}>
                          <Terms />
                        </Suspense>
                      } />
                      <Route path="/pricing" element={
                        <Suspense fallback={<RouteLoader />}>
                          <Pricing />
                        </Suspense>
                      } />
                      <Route path="/blog" element={
                        <Suspense fallback={<RouteLoader />}>
                          <Blog />
                        </Suspense>
                      } />
                      <Route path="/blog/:slug" element={
                        <Suspense fallback={<RouteLoader />}>
                          <BlogPost />
                        </Suspense>
                      } />
                      {/* Market hubs — static paths so they never steal /auth, /forgot-password, etc. */}
                      {MARKET_CODES.map((code) => (
                        <Route key={code} path={`/${code}`} element={
                          <Suspense fallback={<RouteLoader />}>
                            <MarketHome />
                          </Suspense>
                        } />
                      ))}
                      {MARKET_CODES.flatMap((code) => ([
                        <Route key={`${code}-features`} path={`/${code}/features`} element={<Index />} />,
                        <Route key={`${code}-showcase`} path={`/${code}/showcase`} element={<Index />} />,
                        <Route key={`${code}-roadmap`} path={`/${code}/roadmap`} element={<Index />} />,
                        <Route key={`${code}-investors`} path={`/${code}/investors`} element={<Index />} />,
                        <Route key={`${code}-faq`} path={`/${code}/faq`} element={<Index />} />,
                        <Route key={`${code}-solutions`} path={`/${code}/solutions`} element={<Suspense fallback={<RouteLoader />}><Solutions /></Suspense>} />,
                        <Route key={`${code}-pricing`} path={`/${code}/pricing`} element={<Suspense fallback={<RouteLoader />}><Pricing /></Suspense>} />,
                        <Route key={`${code}-about`} path={`/${code}/about`} element={<Suspense fallback={<RouteLoader />}><About /></Suspense>} />,
                        <Route key={`${code}-contact`} path={`/${code}/contact`} element={<Suspense fallback={<RouteLoader />}><Contact /></Suspense>} />,
                        <Route key={`${code}-blog`} path={`/${code}/blog`} element={<Suspense fallback={<RouteLoader />}><Blog /></Suspense>} />,
                        <Route key={`${code}-blog-slug`} path={`/${code}/blog/:slug`} element={<Suspense fallback={<RouteLoader />}><BlogPost /></Suspense>} />,
                        <Route key={`${code}-docs`} path={`/${code}/docs`} element={<Suspense fallback={<RouteLoader />}><Documentation /></Suspense>} />,
                        <Route key={`${code}-privacy`} path={`/${code}/privacy`} element={<Suspense fallback={<RouteLoader />}><Privacy /></Suspense>} />,
                        <Route key={`${code}-terms`} path={`/${code}/terms`} element={<Suspense fallback={<RouteLoader />}><Terms /></Suspense>} />,
                      ]))}
                      <Route path="/solutions/:slug" element={
                        <Suspense fallback={<RouteLoader />}>
                          <Solutions />
                        </Suspense>
                      } />
                      {MARKET_CODES.map((code) => (
                        <Route key={`${code}-solutions-slug`} path={`/${code}/solutions/:slug`} element={<Suspense fallback={<RouteLoader />}><Solutions /></Suspense>} />
                      ))}
                      <Route path="/forgot-password" element={
                        <Suspense fallback={<RouteLoader />}>
                          <ForgotPassword />
                        </Suspense>
                      } />
                      <Route path="/accept-invitation" element={
                        <Suspense fallback={<RouteLoader />}>
                          <AcceptInvitation />
                        </Suspense>
                      } />
                      <Route path="/public/form/:id" element={
                        <Suspense fallback={<RouteLoader />}>
                          <PublicFormView />
                        </Suspense>
                      } />
                      <Route path="/change-password" element={
                        <Suspense fallback={<RouteLoader />}>
                          <ChangePassword />
                        </Suspense>
                      } />
                      
                      {/* Protected routes - nested under ProtectedLayout for persistent sidebar */}
                      <Route element={<ProtectedLayout />}>
                        {/* Dashboard */}
                        <Route path="/dashboard" element={<DashboardLanding />} />
                        <Route path="/build" element={
                          <Suspense fallback={<RouteLoader />}>
                            <AIStudio />
                          </Suspense>
                        } />
                        <Route path="/query" element={<QueryPage />} />
                        
                        {/* Forms */}
                        <Route path="/forms" element={<Forms />} />
                        <Route path="/templates" element={<Forms />} />
                        <Route path="/templates/assessments" element={<GeneratedAssessments />} />
                        <Route path="/form-solutions" element={<FormSolutions />} />
                        <Route path="/form-solutions/:id" element={<FormSolutionDetail />} />
                        <Route path="/form-builder" element={<FormBuilder />} />
                        <Route path="/form-builder/:id" element={<FormBuilder />} />
                        <Route path="/form-edit/:id" element={<FormEdit />} />
                        <Route path="/form/:id" element={<FormView />} />
                        <Route path="/form/:id/submit" element={<FormSubmission />} />
                        <Route path="/form/:id/preview" element={<FormPreviewPage />} />
                        <Route path="/form/:id/access" element={<FormAccessManagement />} />
                        <Route path="/form-access/:id" element={<RedirectWithId to={(id) => `/form/${id}/access`} />} />
                        <Route path="/form/:id/settings" element={<FormView />} />
                        <Route path="/submission/:submissionId" element={<SubmissionView />} />
                        <Route path="/submission-view/:id" element={<RedirectWithId to={(id) => `/submission/${id}`} />} />
                        <Route path="/submissions/:id" element={<RedirectWithId to={(id) => `/submission/${id}`} />} />
                        <Route path="/form-submissions" element={<FormSubmissionsTable />} />
                        
                        {/* Workflows */}
                        <Route path="/workflows" element={<Workflows />} />
                        <Route path="/workflow-view/:id" element={<WorkflowViewerPage />} />
                        <Route path="/workflow-designer/:id" element={<WorkflowDesignerPage />} />
                        <Route path="/workflow/:id/access" element={<WorkflowAccessManagement />} />
                        
                        {/* Reports */}
                        <Route path="/reports" element={<Reports />} />
                        <Route path="/dashboard-view/:id" element={<DashboardView />} />
                        <Route path="/report-editor/:id" element={<ReportEditor />} />
                        <Route path="/report-view/:id" element={<ReportViewerPage />} />
                        <Route path="/report/:id/access" element={<ReportAccessManagement />} />
                        <Route path="/relationship-map" element={<RelationshipMap />} />
                        
                        {/* Knowledge Base / Policies */}
                        <Route path="/knowledge-base" element={<KnowledgeBase />} />
                        <Route path="/knowledge-base/:folderId" element={<KnowledgeBaseFolder />} />
                        <Route path="/policies" element={<Navigate to="/knowledge-base" replace />} />
                        <Route path="/policies/create" element={<CreatePolicy />} />
                        <Route path="/policies/create-template" element={<CreateTemplate />} />
                        <Route path="/policy/:id" element={<PolicyDetail />} />
                        <Route path="/compliance" element={<CompliancePage />} />
                        <Route path="/audit-programs" element={<AuditProgramsPage />} />
                        <Route path="/evidence-locker" element={<EvidenceLockerPage />} />
                        
                        {/* Admin */}
                        <Route path="/users" element={<Users />} />
                        <Route path="/roles-and-access" element={<RolesAndAccess />} />
                        <Route path="/roles-access" element={<Navigate to="/roles-and-access" replace />} />
                        <Route path="/projects" element={<Projects />} />
                        <Route path="/projects/:projectId/access" element={<ProjectAccessPage />} />
                        <Route path="/projects/:projectId/overview" element={<ProjectOverview />} />
                        <Route path="/organizations" element={<Organizations />} />
                        <Route path="/settings" element={<SettingsPage />} />
                        <Route path="/analytics-dashboard" element={<AnalyticsDashboard />} />
                        <Route path="/data-table-builder" element={<DataTableBuilder />} />
                        <Route path="/email-config" element={<EmailConfigPage />} />
                        <Route path="/email-config/:projectId" element={<EmailConfigPage />} />
                        <Route path="/email-templates" element={<EmailTemplatesPage />} />
                        <Route path="/email-templates/:templateId" element={<EmailTemplatesPage />} />
                        <Route path="/data-feeds" element={<DataFeeds />} />
                        <Route path="/profile" element={<UserProfile />} />
                        <Route path="/manage-sessions" element={<ManageSessions />} />
                        <Route path="/audit-logs" element={<AuditLogs />} />
                        <Route path="/form-audit-logs" element={<FormAuditLogs />} />
                        <Route path="/investigate-access" element={<InvestigateAccess />} />
                        <Route path="/ldap-settings" element={<LdapSettings />} />
                        <Route path="/sla-management" element={<SLAManagementPage />} />
                        <Route path="/record-delegations" element={<RecordDelegations />} />
                        <Route path="/api-integration" element={<ApiIntegration />} />
                        <Route path="/integrations" element={<Integrations />} />
                        <Route path="/vis" element={<Navigate to="/vis/catalogue" replace />} />
                        <Route path="/vis/new" element={<VisDescribe />} />
                        <Route path="/vis/integrations" element={<VisIntegrationsList />} />
                        <Route path="/vis/integrations/:id" element={<VisIntegrationDetail />} />
                        <Route path="/vis/catalogue" element={<VisCatalogue />} />
                        <Route path="/vis/connections" element={<VisConnections />} />
                        <Route path="/vis/mid-servers" element={<VisMidServers />} />
                        <Route path="/vis/executions" element={<VisExecutions />} />
                        <Route path="/vis/executions/:id" element={<VisExecutions />} />
                        <Route path="/vis/enterprise" element={<VisEnterprise />} />
                        <Route path="/blog-admin" element={
                          <Suspense fallback={<RouteLoader />}>
                            <BlogAdmin />
                          </Suspense>
                        } />
                        <Route path="/re" element={
                          <Suspense fallback={<RouteLoader />}>
                            <ReLeadgenGate>
                              <ReShell />
                            </ReLeadgenGate>
                          </Suspense>
                        }>
                          <Route index element={<ReDashboard />} />
                          <Route path="home" element={<ReHomeFeed />} />
                          <Route path="network" element={<ReNetworkPage />} />
                          <Route path="properties" element={<RePropertiesPage />} />
                          <Route path="messages" element={<ReMessagesPage />} />
                          <Route path="notifications" element={<ReNotificationsPage />} />
                          <Route path="u/:profileId" element={<RePublicProfilePage />} />
                          <Route path="leads" element={<ReLeadsPage />} />
                          <Route path="listings" element={<ReListingsPage />} />
                          <Route path="profiles" element={<ReProfilesPage />} />
                          <Route path="sources" element={<ReSourcesPage />} />
                        </Route>
                        <Route path="/promotional-transfer" element={
                          <Suspense fallback={<RouteLoader />}>
                            <PromotionalTransferGate>
                              <PromotionalTransferDashboard />
                            </PromotionalTransferGate>
                          </Suspense>
                        } />
                        <Route path="/promotional-transfer/new" element={
                          <Suspense fallback={<RouteLoader />}>
                            <PromotionalTransferGate>
                              <PromotionalTransferWizard />
                            </PromotionalTransferGate>
                          </Suspense>
                        } />
                        <Route path="/promotional-transfer/history" element={
                          <Suspense fallback={<RouteLoader />}>
                            <PromotionalTransferGate>
                              <PromotionalTransferHistory />
                            </PromotionalTransferGate>
                          </Suspense>
                        } />
                        <Route path="/promotional-transfer/:id" element={
                          <Suspense fallback={<RouteLoader />}>
                            <PromotionalTransferGate>
                              <PromotionalTransferDetail />
                            </PromotionalTransferGate>
                          </Suspense>
                        } />
                        <Route path="/api-docs" element={<ApiDocs />} />
                        <Route path="/it-assets" element={<ITAssets />} />
                        <Route path="/billing" element={<OrgBilling />} />
                        <Route path="/platform/subscriptions" element={<PlatformSubscriptions />} />
                        <Route path="/project-performance" element={<ProjectPerformance />} />
                      </Route>
                      
                      {/* Catch-all */}
                      <Route path="*" element={<NotFound />} />
                    </Routes>
                    <ChatbotGate />
                  </BrowserRouter>
                </TooltipProvider>
              </WorkflowProvider>
            </FormProvider>
          </ProjectProvider>
         </OrganizationProvider>
        </DelegationProvider>
      </ImpersonationProvider>
    </AuthProvider>
    </ThemeProvider>
  </QueryClientProvider>
  </HelmetProvider>
);

export default App;
