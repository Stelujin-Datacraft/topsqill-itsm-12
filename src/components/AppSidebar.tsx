
import * as React from "react"
import { FolderKanban, GalleryVerticalEnd, Calendar, User2, GitBranch, BarChart3, Database, RefreshCw, Map, ScrollText, HardDrive, Mail, ServerCog, Key, UserCheck, Wand2, Newspaper, Cable, ArrowLeftRight, Building2, Boxes, BadgeCheck, CreditCard } from "lucide-react"
import { useTranslation } from "react-i18next"
import { SidebarIndex } from "@/components/SidebarIndex"
import { NavProjects } from "@/components/nav-projects"
import { NavUser } from "@/components/nav-user"
import { TeamSwitcher } from "@/components/team-switcher"
import { ProjectSwitcher } from "@/components/ProjectSwitcher"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
  SidebarSeparator,
} from "@/components/ui/sidebar"
import { useAuth } from "@/contexts/AuthContext"
import { useImpersonation } from "@/contexts/ImpersonationContext"
import { useProject } from "@/contexts/ProjectContext"
import { useOrganization } from "@/contexts/OrganizationContext"
import { NotificationPanel } from "@/components/NotificationPanel"
import { ThemeSelector } from "@/components/ThemeSelector"
import { isPromotionalTransferUiEnabled } from "@/lib/promotion/feature"
import { isReLeadgenUiEnabled, isReNetworkUiEnabled } from "@/lib/re/feature"
import { useEntitlements } from "@/hooks/useEntitlements"

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { t } = useTranslation();
  const [indexQuery, setIndexQuery] = React.useState("");
  const { userProfile: realUserProfile } = useAuth();
  const { isImpersonating, impersonatedUser } = useImpersonation();
  const { projects, currentProject } = useProject();
  const { currentOrganization } = useOrganization();
  
  // Use impersonated user's profile when impersonating, otherwise use real profile
  const effectiveProfile = isImpersonating && impersonatedUser ? impersonatedUser : realUserProfile;
  const effectiveRole = effectiveProfile?.role || 'user';
  const promotionalTransferVisible =
    effectiveRole === 'admin' && isPromotionalTransferUiEnabled();
  const reLeadgenVisible = isReLeadgenUiEnabled();
  const reNetworkVisible = isReNetworkUiEnabled();
  const entitlements = useEntitlements();
  const locked = (module: Parameters<typeof entitlements.levelOf>[0]) => entitlements.levelOf(module) === 'none';

  const data = {
    user: {
      name: effectiveProfile?.first_name ? `${effectiveProfile.first_name} ${effectiveProfile.last_name}` : effectiveProfile?.email || t('common.user'),
      email: effectiveProfile?.email || "",
      avatar: "",
    },
    teams: [
      {
        name: currentOrganization?.name || t('common.enterprise'),
        logo: GalleryVerticalEnd,
        plan: t('common.enterprise'),
      },
    ],
    navMain: [
      {
        title: t('nav.projects'),
        url: "/projects",
        icon: FolderKanban,
        iconColor: "text-module-projects",
      },
      {
        title: "AI Builder",
        url: "/build",
        icon: Wand2,
        iconColor: "text-primary",
        locked: locked('ai-builder'),
      },
      {
        title: t('nav.accessControl'),
        url: "/users",
        icon: User2,
        iconColor: "text-module-access",
      },
      {
        title: t('nav.sqlBuilder'),
        url: "/query",
        icon: Database,
        iconColor: "text-module-query",
      },
      {
        title: t('nav.formBuilder'),
        url: "/forms",
        icon: Calendar,
        isDisabled: !currentProject,
        iconColor: "text-module-forms",
      },
      {
        title: t('nav.templates'),
        url: "/templates",
        icon: ScrollText,
        isDisabled: !currentProject,
        iconColor: "text-module-forms",
      },
      {
        title: t('nav.assessments'),
        url: "/templates/assessments",
        icon: ScrollText,
        isDisabled: !currentProject,
        iconColor: "text-module-forms",
      },
      {
        title: t('nav.solutions'),
        url: "/form-solutions",
        icon: Boxes,
        isDisabled: !currentProject,
        iconColor: "text-module-forms",
      },
      {
        title: t('nav.workflows'),
        url: "/workflows",
        icon: GitBranch,
        isDisabled: !currentProject,
        iconColor: "text-module-workflows",
      },
      {
        title: t('nav.reportAnalytics'),
        url: "/reports",
        icon: BarChart3,
        isDisabled: !currentProject,
        iconColor: "text-module-reports",
      },
      {
        title: t('nav.relationshipMap'),
        url: "/relationship-map",
        icon: Map,
        isDisabled: !currentProject,
        iconColor: "text-module-relationship",
      },
      {
        title: t('nav.dataFeeds'),
        url: "/data-feeds",
        icon: RefreshCw,
        isDisabled: !currentProject,
        iconColor: "text-module-feeds",
      },
      {
        title: "Integration Studio",
        url: "/vis",
        icon: Cable,
        iconColor: "text-module-api",
        locked: locked('integration-studio'),
      },
      ...(reLeadgenVisible
        ? [
            {
              title: reNetworkVisible ? 'Real Estate Network' : 'Real Estate',
              url: reNetworkVisible ? '/re/home' : '/re',
              icon: Building2,
              iconColor: 'text-module-projects',
              locked: locked('real-estate'),
            },
          ]
        : []),
      {
        title: t('nav.knowledgeBase'),
        url: "/knowledge-base",
        icon: ScrollText,
        isDisabled: !currentProject,
        iconColor: "text-module-knowledge",
      },
      {
        title: t('nav.itAssets'),
        url: "/it-assets",
        icon: HardDrive,
        iconColor: "text-module-itam",
      },
      {
        title: t('nav.emailConfig'),
        url: "/settings",
        icon: Mail,
        iconColor: "text-module-email",
      },
      {
        title: t('nav.recordDelegation'),
        url: "/record-delegations",
        icon: UserCheck,
        iconColor: "text-module-access",
      },
      {
        title: t('nav.ldap'),
        url: "/ldap-settings",
        icon: ServerCog,
        iconColor: "text-module-ldap",
      },
      ...(effectiveRole === 'admin' ? [
        {
          title: t('nav.integrations'),
          url: "/integrations",
          icon: Key,
          iconColor: "text-module-api",
        },
        ...(promotionalTransferVisible
          ? [
              {
                title: 'Promotional Transfer',
                url: '/promotional-transfer',
                icon: ArrowLeftRight,
                iconColor: 'text-module-access',
                locked: locked('promotional-transfer'),
              },
            ]
          : []),
        {
          title: 'Blog admin',
          url: '/blog-admin',
          icon: Newspaper,
          iconColor: 'text-module-knowledge',
        },
      ] : []),
      ...(effectiveRole === 'admin' || entitlements.isPlatformAdmin
        ? [
            {
              title: 'Billing',
              url: '/billing',
              icon: CreditCard,
              iconColor: 'text-primary',
            },
          ]
        : []),
      ...(entitlements.isPlatformAdmin
        ? [
            {
              title: 'Subscriptions',
              url: '/platform/subscriptions',
              icon: BadgeCheck,
              iconColor: 'text-primary',
            },
          ]
        : []),
    ],
    projects: projects.map(project => ({
      id: project.id,
      name: project.name,
      url: `/projects/${project.id}/overview`,
      icon: FolderKanban,
    })),
  }
  const indexTerm = indexQuery.trim().toLowerCase();
  const visibleProjects = indexTerm
    ? data.projects.filter((project) => project.name.toLowerCase().includes(indexTerm))
    : data.projects;

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader className="group-data-[collapsible=icon]:p-2">
        <div className="flex items-center justify-between group-data-[collapsible=icon]:justify-center">
          <TeamSwitcher teams={data.teams} />
          <div className="flex items-center gap-1 group-data-[collapsible=icon]:hidden">
            <NotificationPanel />
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {/* Project Switcher Section */}
        <div className="px-2 py-4 group-data-[collapsible=icon]:px-2 group-data-[collapsible=icon]:py-2">
          <div className="text-xs font-medium text-sidebar-foreground/60 mb-2 px-2 group-data-[collapsible=icon]:hidden">
            {t('nav.currentProject')}
          </div>
          <ProjectSwitcher />
        </div>
        <div className="px-2 pb-2 group-data-[collapsible=icon]:hidden">
          <input
            value={indexQuery}
            onChange={(event) => setIndexQuery(event.target.value)}
            placeholder="Search index"
            aria-label="Search index"
            className="h-8 w-full rounded-md border border-sidebar-border bg-background px-2 text-sm text-black outline-none placeholder:text-neutral-600 focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          />
        </div>
        
        <SidebarSeparator />

        <SidebarIndex
          items={data.navMain}
          isAdmin={effectiveRole === 'admin'}
          query={indexQuery}
          onQueryChange={setIndexQuery}
        />
        <NavProjects
          projects={visibleProjects}
          allProjectIds={projects.map((project) => project.id)}
          canReorder={effectiveRole === 'admin' && !indexTerm}
        />
      </SidebarContent>
      <SidebarFooter>
        <ThemeSelector />
        <NavUser user={data.user} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
