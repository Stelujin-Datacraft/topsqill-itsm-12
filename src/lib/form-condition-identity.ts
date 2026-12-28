/* eslint-disable @typescript-eslint/no-explicit-any -- Database client shared by form runtimes. */
import { filterNeedsGroups, filterNeedsIdentity } from './typed-filters';
import type { FilterIdentity } from './typed-filters';
import { isTypedCondition } from './form-conditions';
import type { FormCondition } from './form-conditions';

interface Entry {
  time: number;
  identity?: FilterIdentity;
  promise: Promise<FilterIdentity>;
}

const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const TTL = 60000;
let version = 0;
let activeUser: string | undefined;
let watching = false;

export function subscribeFormConditionIdentity(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function formConditionIdentityVersion(): number {
  return version;
}

function notify() {
  version++;
  listeners.forEach(listener => listener());
}

function flatten(input: any, out: FormCondition[] = []): FormCondition[] {
  if (!input) return out;
  if (Array.isArray(input)) {
    input.forEach(item => flatten(item, out));
  } else if (typeof input === 'object') {
    if (isTypedCondition(input)) out.push(input);
    if (input.conditions) flatten(input.conditions, out);
    if (input.condition) flatten(input.condition, out);
  }
  return out;
}

export function typedConditions(input: any): FormCondition[] {
  return flatten(input);
}

function needsContext(c: FormCondition): boolean {
  const op = c.operator || '';
  return filterNeedsIdentity(op) || op === 'is_record_submitter'
    || c.compareToField === '__current_record__' || c.compareToFieldTo === '__current_record__';
}

async function load(userOverride: string | undefined, groups: boolean, submissionId?: string): Promise<FilterIdentity> {
  const { backend } = await import('@/services/api');
  if (!watching) {
    watching = true;
    backend.auth.onAuthStateChange((_event, session) => {
      const next = session?.user?.id;
      if (next !== activeUser) {
        activeUser = next;
        cache.clear();
        notify();
      }
    });
  }
  let userId = userOverride;
  if (!userId) {
    const { data } = await backend.auth.getSession();
    userId = data.session?.user?.id;
  }
  activeUser = userId;
  const result: FilterIdentity = { userId };

  if (submissionId) {
    const { data, error } = await backend.from('form_submissions')
      .select('id, submission_ref_id, submitted_by')
      .eq('id', submissionId).maybeSingle();
    if (error) throw new Error(error.message);
    result.recordId = submissionId;
    result.recordRef = data?.submission_ref_id || undefined;
    result.recordSubmittedBy = data?.submitted_by || undefined;
  } else {
    // A new form is submitted by the person filling it in.
    result.recordSubmittedBy = userId;
  }

  if (groups && userId) {
    const { loadFilterIdentity } = await import('./filter-identity');
    const loaded = await loadFilterIdentity(
      backend,
      { conditions: [{ field: '', operator: 'in_current_user_groups' }] },
      {},
      userId,
    );
    result.groups = loaded.groups;
    result.groupMembers = loaded.groupMembers;
    result.userGroups = loaded.userGroups;
  }
  return result;
}

function entryFor(conditions: FormCondition[], userId?: string, submissionId?: string): Entry | undefined {
  const relevant = conditions.filter(c => isTypedCondition(c) && needsContext(c));
  if (!relevant.length) return undefined;
  const groups = relevant.some(c => filterNeedsGroups(c.operator || ''));
  const needsRecord = relevant.some(c =>
    ['is_current_record', 'is_not_current_record', 'is_record_submitter'].includes(c.operator || '')
    || c.compareToField === '__current_record__' || c.compareToFieldTo === '__current_record__');
  const record = needsRecord ? submissionId : undefined;
  const key = JSON.stringify([userId || '', groups, record || '']);
  const existing = cache.get(key);
  if (existing && Date.now() - existing.time < TTL) return existing;
  if (existing && !existing.identity && Date.now() - existing.time < TTL * 2) {
    // Keep waiting for an in-flight request only if it is still pending is unnecessary;
    // expired entries are refreshed below.
  }

  const entry: Entry = {
    time: Date.now(),
    identity: existing?.identity,
    promise: Promise.resolve({}),
  };
  entry.promise = load(userId, groups, record).then(identity => {
    entry.identity = identity;
    entry.time = Date.now();
    notify();
    return identity;
  }).catch(error => {
    console.error('Failed to load user and record information for form conditions:', error);
    entry.identity = { userId };
    // Retry sooner after a failure.
    entry.time = Date.now() - TTL + 10000;
    notify();
    return entry.identity;
  });
  cache.set(key, entry);
  return entry;
}

/** Synchronous access for form rules; starts loading when the identity is not cached. */
export function getFormConditionIdentity(
  conditions: any,
  userId?: string,
  submissionId?: string,
): FilterIdentity {
  const list = flatten(conditions);
  const entry = entryFor(list, userId, submissionId);
  return entry?.identity || { userId };
}

export async function loadFormConditionIdentity(
  conditions: any,
  userId?: string,
  submissionId?: string,
): Promise<FilterIdentity> {
  const entry = entryFor(flatten(conditions), userId, submissionId);
  return entry ? entry.promise : { userId };
}
