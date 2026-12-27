/* eslint-disable @typescript-eslint/no-explicit-any -- Database client responses vary by query. */
import { useSyncExternalStore } from 'react';
import type { FilterIdentity } from './typed-filters';

interface State {
  identity: FilterIdentity;
  organizationId?: string;
  groupsLoaded: boolean;
  loadedAt: number;
}

const TTL = 60000;
const emptyState = (): State => ({ identity: {}, groupsLoaded: false, loadedAt: 0 });
let state: State = emptyState();
let version = 0;
let generation = 0;
let initialized: Promise<any> | null = null;
let pending: Promise<void> | null = null;
let pendingGroups = false;
const listeners = new Set<() => void>();

function notify() {
  version++;
  listeners.forEach(listener => listener());
}

function reset() {
  generation++;
  state = emptyState();
  pending = null;
  pendingGroups = false;
}

async function client(): Promise<any> {
  if (!initialized) {
    initialized = import('@/services/api').then(({ backend }) => {
      backend.auth.onAuthStateChange((event, session) => {
        const next = session?.user?.id;
        if (event === 'SIGNED_OUT' || !next) {
          if (state.identity.userId || pending) {
            reset();
            notify();
          }
          return;
        }
        if (state.identity.userId && state.identity.userId !== next) {
          reset();
          notify();
          setTimeout(() => { void ensureRecordFilterIdentity(true); }, 0);
        }
      });
      return backend;
    }).catch(error => {
      initialized = null;
      throw error;
    });
  }
  return initialized;
}

async function allRows(makeQuery: () => any): Promise<any[]> {
  const result: any[] = [];
  for (let offset = 0; ;) {
    const { data, error } = await makeQuery().order('id').range(offset, offset + 499);
    if (error) throw new Error(error.message);
    if (!data?.length) break;
    result.push(...data);
    offset += data.length;
  }
  return result;
}

async function load(includeGroups: boolean, currentGeneration: number): Promise<void> {
  const db = await client();
  const { data, error } = await db.auth.getSession();
  if (error) throw error;
  const userId: string | undefined = data?.session?.user?.id;
  if (currentGeneration !== generation) return;
  if (!userId) {
    state = { ...emptyState(), loadedAt: Date.now() };
    return;
  }
  const profileResult = await db.from('user_profiles')
    .select('id, organization_id').eq('id', userId).maybeSingle();
  if (profileResult.error) throw new Error(profileResult.error.message);
  if (currentGeneration !== generation) return;
  const organizationId: string | undefined = profileResult.data?.organization_id || undefined;
  const next: State = {
    identity: { userId },
    organizationId,
    groupsLoaded: false,
    loadedAt: Date.now(),
  };

  if (includeGroups && organizationId) {
    const [groups, users] = await Promise.all([
      allRows(() => db.from('groups').select('id').eq('organization_id', organizationId)),
      allRows(() => db.from('user_profiles').select('id').eq('organization_id', organizationId)),
    ]);
    if (currentGeneration !== generation) return;
    const groupIds = groups.map(g => String(g.id));
    const allowedGroups = new Set(groupIds);
    const allowedUsers = new Set(users.map(u => String(u.id)));
    const direct = new Map<string, Array<{ id: string; type: string }>>();
    for (let i = 0; i < groupIds.length; i += 100) {
      const chunk = groupIds.slice(i, i + 100);
      const memberships = await allRows(() => db.from('group_memberships')
        .select('id, group_id, member_id, member_type').in('group_id', chunk));
      for (const m of memberships) {
        const group = String(m.group_id);
        const member = String(m.member_id);
        if (!allowedGroups.has(group)) continue;
        if (m.member_type === 'user' && !allowedUsers.has(member)) continue;
        if (m.member_type === 'group' && !allowedGroups.has(member)) continue;
        if (!direct.has(group)) direct.set(group, []);
        direct.get(group)!.push({ id: member, type: m.member_type });
      }
    }

    const groupMembers: Record<string, string[]> = {};
    const userGroups: Record<string, string[]> = {};
    for (const group of groupIds) {
      const members = new Set<string>();
      const visited = new Set<string>();
      const visit = (id: string) => {
        if (visited.has(id) || !allowedGroups.has(id)) return;
        visited.add(id);
        for (const member of direct.get(id) || []) {
          if (member.type === 'group') visit(member.id);
          else if (member.type === 'user') members.add(member.id);
        }
      };
      visit(group);
      groupMembers[group.toLowerCase()] = [...members];
      for (const member of members) {
        const key = member.toLowerCase();
        (userGroups[key] ||= []).push(group);
      }
    }

    // Confirm the session and organization have not changed while loading.
    const [latestSession, latestProfile] = await Promise.all([
      db.auth.getSession(),
      db.from('user_profiles').select('organization_id').eq('id', userId).maybeSingle(),
    ]);
    if (currentGeneration !== generation) return;
    if (latestSession.error || latestProfile.error
      || latestSession.data?.session?.user?.id !== userId
      || latestProfile.data?.organization_id !== organizationId) {
      throw new Error('The signed-in user or organization changed while loading filters.');
    }
    next.identity = { userId, groups: userGroups[userId.toLowerCase()] || [], groupMembers, userGroups };
    next.groupsLoaded = true;
  }
  if (currentGeneration === generation) state = next;
}

export function ensureRecordFilterIdentity(includeGroups = false): Promise<void> {
  if (pending) {
    if (includeGroups && !pendingGroups) {
      return pending.then(() => ensureRecordFilterIdentity(true));
    }
    return pending;
  }
  if (state.loadedAt && Date.now() - state.loadedAt < TTL && (!includeGroups || state.groupsLoaded)) {
    return Promise.resolve();
  }
  const currentGeneration = generation;
  const groups = includeGroups || state.groupsLoaded;
  pendingGroups = groups;
  const promise = load(groups, currentGeneration)
    .catch(error => {
      console.error('Could not load user and group information for filters:', error);
      if (currentGeneration === generation) {
        state = { ...emptyState(), loadedAt: Date.now() };
      }
    })
    .finally(() => {
      if (currentGeneration === generation) {
        pending = null;
        pendingGroups = false;
        notify();
      }
    });
  pending = promise;
  return promise;
}

export function getRecordFilterIdentity(includeGroups = false, organizationId?: string): FilterIdentity {
  if (!state.loadedAt || Date.now() - state.loadedAt >= TTL || (includeGroups && !state.groupsLoaded && state.identity.userId && state.organizationId)) {
    void ensureRecordFilterIdentity(includeGroups);
  }
  if (organizationId && state.organizationId && String(organizationId) !== String(state.organizationId)) {
    return { userId: state.identity.userId };
  }
  return state.identity;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useRecordFilterIdentity(): number {
  return useSyncExternalStore(subscribe, () => version, () => version);
}
