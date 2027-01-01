import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { NavMain } from '@/components/nav-main';
import { ReorderButtons } from '@/components/shared/ReorderButtons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { useSidebarNav } from '@/hooks/useSidebarNav';
import { moveItem } from '@/lib/savedOrder';
import type { LucideIcon } from 'lucide-react';

export interface SidebarIndexItem {
  title: string;
  url: string;
  icon?: LucideIcon;
  isDisabled?: boolean;
  iconColor?: string;
  locked?: boolean;
}

interface SidebarIndexProps {
  items: SidebarIndexItem[];
  isAdmin: boolean;
  query: string;
  onQueryChange: (query: string) => void;
}

function applyPreferences(items: SidebarIndexItem[], preferences: Array<{ item_key: string; label: string | null; sort_order: number }>) {
  if (preferences.length === 0) return items;
  const byKey = new Map(preferences.map((item) => [item.item_key, item]));
  const result = items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const leftPref = byKey.get(left.item.url);
      const rightPref = byKey.get(right.item.url);
      if (!leftPref && !rightPref) return left.index - right.index;
      if (!leftPref) return 1;
      if (!rightPref) return -1;
      return leftPref.sort_order - rightPref.sort_order || left.index - right.index;
    })
    .map(({ item }) => {
      const label = byKey.get(item.url)?.label?.trim();
      return label ? { ...item, title: label } : item;
    });
  if (!byKey.has('/templates')) {
    const templatesAt = orderedIndex(result, '/templates');
    const formsAt = orderedIndex(result, '/forms');
    if (templatesAt >= 0 && formsAt >= 0 && templatesAt !== formsAt + 1) {
      const [templates] = result.splice(templatesAt, 1);
      result.splice(orderedIndex(result, '/forms') + 1, 0, templates);
    }
  }
  if (!byKey.has('/templates/assessments')) {
    const assessmentsAt = orderedIndex(result, '/templates/assessments');
    const templatesAt = orderedIndex(result, '/templates');
    if (assessmentsAt >= 0 && templatesAt >= 0 && assessmentsAt !== templatesAt + 1) {
      const [assessments] = result.splice(assessmentsAt, 1);
      result.splice(orderedIndex(result, '/templates') + 1, 0, assessments);
    }
  }
  return result;
}

function orderedIndex(items: SidebarIndexItem[], url: string) {
  return items.findIndex((item) => item.url === url);
}

export function SidebarIndex({ items, isAdmin, query, onQueryChange }: SidebarIndexProps) {
  const { state } = useSidebar();
  const collapsed = state === 'collapsed';
  const { preferences, save } = useSidebarNav();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<SidebarIndexItem[]>([]);
  const [saving, setSaving] = useState(false);

  const ordered = useMemo(() => applyPreferences(items, preferences), [items, preferences]);
  const term = query.trim().toLowerCase();
  const visible = (editing ? draft : ordered).filter((item) => !term || item.title.toLowerCase().includes(term));

  const startEdit = () => {
    setDraft(ordered.map((item) => ({ ...item })));
    setEditing(true);
  };

  const saveDraft = async () => {
    setSaving(true);
    try {
      const defaults = new Map(items.map((item) => [item.url, item.title]));
      if (draft.some((item) => !item.title.trim())) {
        toast.error('Each index item needs a name');
        return;
      }
      await save(draft.map((item) => ({
        item_key: item.url,
        label: item.title.trim() !== defaults.get(item.url) ? item.title.trim() : null,
      })));
      setEditing(false);
      toast.success('Sidebar index saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the sidebar index');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {!collapsed && (
        <div className="space-y-2 px-2">
          {isAdmin && !editing && (
            <Button type="button" variant="ghost" size="sm" className="h-7 w-full justify-start px-2 text-xs" onClick={startEdit}>
              Edit index
            </Button>
          )}
          {isAdmin && editing && (
            <div className="flex gap-1">
              <Button type="button" size="sm" className="h-7 flex-1" disabled={saving || !!term} onClick={() => void saveDraft()}>
                Save
              </Button>
              <Button type="button" size="sm" variant="outline" className="h-7 flex-1 bg-background text-foreground" disabled={saving} onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          )}
        </div>
      )}

      {editing && !collapsed ? (
        <SidebarGroup>
          <SidebarGroupLabel>Platform</SidebarGroupLabel>
          <SidebarMenu>
            {visible.map((item) => {
              const index = draft.findIndex((entry) => entry.url === item.url);
              return (
                <SidebarMenuItem key={item.url} className="flex items-center gap-1 px-1">
                  <Input
                    value={item.title}
                    aria-label={`Rename ${item.title}`}
                    className="h-8 bg-background text-black"
                    onChange={(event) => {
                      const title = event.target.value;
                      setDraft((current) => current.map((entry) => (entry.url === item.url ? { ...entry, title } : entry)));
                    }}
                  />
                  <ReorderButtons
                    canMoveUp={index > 0}
                    canMoveDown={index < draft.length - 1}
                    disabled={saving || !!term}
                    onMoveUp={() => setDraft((current) => moveItem(current, index, -1))}
                    onMoveDown={() => setDraft((current) => moveItem(current, index, 1))}
                  />
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>
      ) : (
        <NavMain items={visible} />
      )}
    </>
  );
}
