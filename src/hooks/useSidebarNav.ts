import { useCallback, useEffect, useState } from 'react';
import { backend as supabase } from '@/services/api';
import { useOrganization } from '@/contexts/OrganizationContext';

export interface SidebarNavPreference {
  item_key: string;
  label: string | null;
  sort_order: number;
}

export function useSidebarNav() {
  const { currentOrganization } = useOrganization();
  const [preferences, setPreferences] = useState<SidebarNavPreference[]>([]);

  const reload = useCallback(async () => {
    if (!currentOrganization?.id) {
      setPreferences([]);
      return;
    }
    const { data, error } = await supabase
      .from('sidebar_nav_items')
      .select('item_key, label, sort_order')
      .eq('organization_id', currentOrganization.id)
      .order('sort_order', { ascending: true });
    if (error) {
      setPreferences([]);
      return;
    }
    setPreferences((data || []) as SidebarNavPreference[]);
  }, [currentOrganization?.id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const save = useCallback(async (items: Array<{ item_key: string; label: string | null }>) => {
    const { error } = await supabase.rpc('save_sidebar_nav_items', {
      p_items: items,
    });
    if (error) throw new Error(error.message || 'Could not save the sidebar index');
    await reload();
  }, [reload]);

  return { preferences, save, reload };
}
