import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { backend as supabase } from '@/services/api';
import { schemaCache, type FormDefinition } from '@/services/schemaCache';
import { useProject } from '@/contexts/ProjectContext';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useOrganizationUsers } from '@/hooks/useOrganizationUsers';
import { sortBySavedOrder } from '@/lib/savedOrder';
import type { FieldQueryScope } from '@/lib/field-query-scope';
import { buildQueryNameCatalog, identityIds, type QueryIdentity, type QueryNameCatalog } from '@/lib/query-names';

type Person = { id: string; email?: string; first_name?: string; last_name?: string };
const person = (u: Person): QueryIdentity => ({
  id: u.id,
  name: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email || u.id,
  email: u.email,
});
const EMPTY_FORMS: Record<string, FormDefinition> = {};
const EMPTY: never[] = [];

/** Names for the forms, fields, users, and groups a query can reference. */
export function useQueryNameCatalog(scope: FieldQueryScope | null | undefined, query: string): QueryNameCatalog {
  const { currentProject } = useProject();
  const { currentOrganization } = useOrganization();
  const { users: orgUsers } = useOrganizationUsers();
  const users = orgUsers.length ? orgUsers : EMPTY;
  const [forms, setForms] = useState<Record<string, FormDefinition>>(EMPTY_FORMS);
  const projectId = currentProject?.id;
  const orgId = currentOrganization?.id;

  useEffect(() => {
    let cancelled = false;
    schemaCache.getCache().then(cache => { if (!cancelled) setForms(cache.forms); });
    return () => { cancelled = true; };
  }, []);

  const { data: projectForms } = useQuery({
    queryKey: ['query-name-project-forms', projectId],
    enabled: !scope && !!projectId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await supabase.from('forms').select('id, sort_order').eq('project_id', projectId!).neq('status', 'deleted');
      return (data || []).map(f => ({ id: f.id as string, sort_order: typeof f.sort_order === 'number' ? f.sort_order : null }));
    },
  });

  const writable = useMemo(() => {
    if (scope) return [scope.currentForm, ...scope.linkedForms.filter(f => f.id !== scope.currentForm.id)];
    const all = Object.values(forms);
    if (!projectId) return all;
    const order = new Map((projectForms || EMPTY).map(f => [f.id, f.sort_order]));
    return sortBySavedOrder(
      all.filter(f => order.has(f.id)).map(form => ({ form, sort_order: order.get(form.id) ?? null })),
      (a, b) => a.form.name.localeCompare(b.form.name),
    ).map(entry => entry.form);
  }, [scope, forms, projectId, projectForms]);

  const { data: members = EMPTY } = useQuery({
    queryKey: ['query-name-project-users', projectId],
    enabled: !!projectId,
    staleTime: 120_000,
    queryFn: async () => {
      const { data } = await supabase.from('project_users').select('user_id').eq('project_id', projectId!);
      return (data || []).map(m => m.user_id as string);
    },
  });

  const { data: groups = EMPTY } = useQuery({
    queryKey: ['query-name-groups', orgId],
    enabled: !!orgId,
    staleTime: 120_000,
    queryFn: async () => {
      const { data } = await supabase.from('groups').select('id, name').eq('organization_id', orgId!);
      return (data || []).map(g => ({ id: g.id as string, name: g.name as string }));
    },
  });

  const referencedUsers = identityIds(query, 'USER').join(',');
  const referencedGroups = identityIds(query, 'GROUP').join(',');

  const missingUsers = useMemo(() => {
    const known = new Set(users.map(u => u.id));
    const wanted = new Set<string>(members);
    if (referencedUsers) referencedUsers.split(',').forEach(id => wanted.add(id));
    for (const form of writable) {
      for (const field of Object.values(form.fields)) {
        const allowed = field.customConfig?.allowedUsers;
        if (Array.isArray(allowed)) allowed.forEach(id => wanted.add(String(id)));
      }
    }
    return [...wanted].filter(id => !known.has(id) && /^[0-9a-f-]{36}$/i.test(id)).sort().join(',');
  }, [users, members, referencedUsers, writable]);

  const { data: extraUsers = EMPTY } = useQuery({
    queryKey: ['query-name-extra-users', missingUsers],
    enabled: !!missingUsers,
    staleTime: 120_000,
    placeholderData: prev => prev,
    queryFn: async () => {
      const { data } = await supabase.from('user_profiles').select('id, email, first_name, last_name').in('id', missingUsers.split(','));
      return (data || []) as Person[];
    },
  });

  const missingGroups = useMemo(() => {
    const known = new Set(groups.map(g => g.id));
    return referencedGroups.split(',').filter(id => id && !known.has(id)).join(',');
  }, [groups, referencedGroups]);

  const { data: extraGroups = EMPTY } = useQuery({
    queryKey: ['query-name-extra-groups', missingGroups],
    enabled: !!missingGroups,
    staleTime: 120_000,
    placeholderData: prev => prev,
    queryFn: async () => {
      const { data } = await supabase.from('groups').select('id, name').in('id', missingGroups.split(','));
      return (data || []).map(g => ({ id: g.id as string, name: g.name as string }));
    },
  });

  const currentFormId = scope?.currentForm.id;
  return useMemo(() => buildQueryNameCatalog({
    forms,
    writable,
    currentFormId,
    users: [...extraUsers, ...users].map(person),
    groups: [...extraGroups, ...groups],
  }), [forms, writable, currentFormId, users, extraUsers, groups, extraGroups]);
}
