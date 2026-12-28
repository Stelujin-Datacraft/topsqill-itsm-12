// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.
/* eslint-disable @typescript-eslint/no-explicit-any -- Form values vary by field type. */
import type { CalcField } from './fields';
import { UUID_RE } from './parser';
import { ValueError } from './validate';

type Kind = 'user' | 'group';

/** Confirms that calculated users and groups exist, and turns emails and group names into ids. */
export class IdentityResolver {
  private known = new Map<string, Promise<string | null>>();
  constructor(private db: any, private organizationId?: string) {}

  private async find(kind: Kind, key: string): Promise<string | null> {
    const table = kind === 'user' ? 'user_profiles' : 'groups';
    let q = this.db.from(table).select('id');
    if (UUID_RE.test(key)) q = q.eq('id', key);
    else if (kind === 'user') {
      if (!key.includes('@')) return null;
      q = q.eq('email', key.trim());
      if (this.organizationId) q = q.eq('organization_id', this.organizationId);
    } else {
      q = q.eq('name', key.trim());
      if (this.organizationId) q = q.eq('organization_id', this.organizationId);
    }
    const { data, error } = await q.limit(1);
    if (error) throw new Error(error.message);
    return data?.[0]?.id || null;
  }

  /** Load many ids in one request before resolving them one by one. */
  private async warm(kind: Kind, keys: string[]) {
    const missing = keys.filter(k => UUID_RE.test(k) && !this.known.has(kind + k));
    if (missing.length < 2) return;
    const table = kind === 'user' ? 'user_profiles' : 'groups';
    const p = (async () => {
      const { data, error } = await this.db.from(table).select('id').in('id', missing);
      if (error) throw new Error(error.message);
      return new Set((data || []).map((r: any) => r.id));
    })();
    for (const k of missing) {
      const one = p.then(s => (s.has(k) ? k : null));
      one.catch(() => this.known.delete(kind + k));
      this.known.set(kind + k, one);
    }
  }

  async resolve(field: CalcField, kind: Kind, keys: string[]): Promise<string[]> {
    if (!keys.length) return keys;
    await this.warm(kind, keys);
    return Promise.all(keys.map(async k => {
      let p = this.known.get(kind + k);
      if (!p) {
        p = this.find(kind, k);
        this.known.set(kind + k, p);
        p.catch(() => this.known.delete(kind + k));
      }
      const id = await p;
      if (!id) throw new ValueError(`${field.label}: ${kind} "${k}" does not exist`);
      return id;
    }));
  }

  async check(field: CalcField | undefined, value: any): Promise<any> {
    if (!field || value === null || value === undefined || value === '') return value;
    switch (field.kind) {
      case 'user': return (await this.resolve(field, 'user', [value]))[0];
      case 'group': return (await this.resolve(field, 'group', [value]))[0];
      case 'users': return Array.isArray(value) ? [...new Set(await this.resolve(field, 'user', value))] : value;
      case 'access': {
        if (typeof value !== 'object') return value;
        const [users, groups] = await Promise.all([this.resolve(field, 'user', value.users || []), this.resolve(field, 'group', value.groups || [])]);
        return { users: [...new Set(users)], groups: [...new Set(groups)] };
      }
      default: return value;
    }
  }
}
