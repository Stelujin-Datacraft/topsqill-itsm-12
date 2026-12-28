import { LucideIcon } from "lucide-react"
import { SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { Link, useLocation } from "react-router-dom"
import { useProject } from "@/contexts/ProjectContext"
import { ReorderButtons } from "@/components/shared/ReorderButtons"
import { useListReorder } from "@/hooks/useListReorder"
import { useSidebar } from "@/components/ui/sidebar"

export function NavProjects({
  projects,
  allProjectIds,
  canReorder = false,
}: {
  projects: {
    id: string
    name: string
    url: string
    icon?: LucideIcon
  }[]
  allProjectIds: string[]
  canReorder?: boolean
}) {
  const location = useLocation()
  const { setCurrentProject, projects: allProjects, loadProjects } = useProject()
  const { state } = useSidebar()
  const { busy, move } = useListReorder('projects', loadProjects)
  const collapsed = state === 'collapsed'

  const handleProjectClick = (projectUrl: string) => {
    const projectId = projectUrl.split('/')[2]
    const project = allProjects.find(p => p.id === projectId)
    if (project) {
      setCurrentProject(project)
    }
  }

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Projects</SidebarGroupLabel>
      <SidebarMenu>
        {projects.map((project) => {
          const index = allProjectIds.indexOf(project.id)
          return (
            <SidebarMenuItem key={project.id} className="flex items-center gap-1">
              <SidebarMenuButton
                asChild
                isActive={location.pathname.includes(project.url.split('/')[2])}
                tooltip={project.name}
              >
                <Link
                  to={project.url}
                  onClick={() => handleProjectClick(project.url)}
                >
                  {project.icon && <project.icon />}
                  <span>{project.name}</span>
                </Link>
              </SidebarMenuButton>
              {canReorder && !collapsed && allProjectIds.length > 1 && (
                <ReorderButtons
                  canMoveUp={index > 0}
                  canMoveDown={index >= 0 && index < allProjectIds.length - 1}
                  disabled={busy}
                  onMoveUp={() => void move(allProjectIds, index, -1)}
                  onMoveDown={() => void move(allProjectIds, index, 1)}
                />
              )}
            </SidebarMenuItem>
          )
        })}
      </SidebarMenu>
    </SidebarGroup>
  )
}
