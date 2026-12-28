import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Copy, Filter, Plus, User, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useQuery } from '@tanstack/react-query';
import { useProject } from '@/contexts/ProjectContext';
import { useProjectMembership } from '@/hooks/useProjectMembership';
import { backend as supabase } from '@/services/api';
import { useGroups } from '@/hooks/useGroups';
import { useOrganizationUsers } from '@/hooks/useOrganizationUsers';
import type { FieldDefinition } from '@/services/schemaCache';
import {
  groupRef, optionRef, queryOptions, queryValueKind, userRef, valueCondition,
  type QueryValueKind, type ValueConditionOperator,
} from '@/lib/query-field-values';

interface Choice {
  key: string;
  id: string;
  label: string;
  detail?: string;
  ref: string;
  group: string;
  color?: string;
}

interface FieldValuePickerProps {
  field: FieldDefinition;
  onInsert: (text: string) => void;
  onAddCondition: (condition: string) => void;
}

function hasQueryValues(field: FieldDefinition): boolean {
  const kind = queryValueKind(field.type);
  if (!kind) return false;
  return kind !== 'option' || queryOptions(field.options).length > 0;
}

export function FieldValuePicker(props: FieldValuePickerProps) {
  const kind = queryValueKind(props.field.type);
  if (kind === 'option') {
    const choices: Choice[] = queryOptions(props.field.options).map(o => ({
      key: o.id, id: o.id, label: o.label, detail: o.value !== o.label ? o.value : undefined,
      ref: optionRef(props.field.id, o.id), group: 'Values', color: o.color,
    }));
    return <ChoiceList {...props} choices={choices} kind={kind} />;
  }
  return kind ? <IdentityPicker {...props} kind={kind} /> : null;
}

type Person = { id: string; email: string; first_name?: string; last_name?: string; role?: string };

function allowed(list: unknown): string[] | null {
  return Array.isArray(list) ? list.map(String) : null;
}

function IdentityPicker({ kind, ...props }: FieldValuePickerProps & { kind: QueryValueKind }) {
  const { users, loading: usersLoading } = useOrganizationUsers();
  const { groups, loading: groupsLoading } = useGroups();
  const { currentProject } = useProject();
  const { projectMembers, loading: membersLoading } = useProjectMembership(kind === 'user' ? currentProject?.id || '' : '');
  const cfg = (props.field.customConfig || {}) as Record<string, unknown>;
  const allowedUsers = allowed(cfg.allowedUsers);
  const allowedKey = allowedUsers?.join(',') ?? '';
  const { data: extraUsers = [] } = useQuery({
    queryKey: ['query-builder-users', allowedKey],
    enabled: !!allowedKey,
    queryFn: async () => {
      const { data } = await supabase.from('user_profiles').select('id, email, first_name, last_name').in('id', allowedKey.split(','));
      return (data || []) as Person[];
    },
  });

  const choices = useMemo(() => {
    const out: Choice[] = [];
    if (kind === 'user' || kind === 'access') {
      const members: Person[] = (projectMembers || []).map(m => ({ id: m.user_id, email: m.email, first_name: m.first_name, last_name: m.last_name, role: m.role }));
      const base: Person[] = kind === 'user' && members.length ? members : users || [];
      const only = allowed(cfg.allowedUsers);
      let people = base;
      if (only) {
        const known = new Map([...extraUsers, ...(users || []), ...base].map(u => [u.id, u]));
        people = only.map(id => known.get(id)).filter((u): u is Person => !!u);
      }
      if (kind === 'user' && cfg.roleFilter) people = people.filter(u => u.role === cfg.roleFilter);
      for (const u of people) {
        const name = [u.first_name, u.last_name].filter(Boolean).join(' ');
        out.push({ key: `user:${u.id}`, id: u.id, label: name || u.email, detail: name ? u.email : undefined, ref: userRef(u.id), group: 'Users' });
      }
    }
    if (kind === 'group' || kind === 'access') {
      const only = kind === 'access' ? allowed(cfg.allowedGroups) : null;
      for (const g of groups || []) {
        if (only && !only.includes(g.id)) continue;
        out.push({ key: `group:${g.id}`, id: g.id, label: g.name, ref: groupRef(g.id), group: 'Groups' });
      }
    }
    return out;
  }, [users, groups, projectMembers, extraUsers, kind, cfg.allowedUsers, cfg.allowedGroups, cfg.roleFilter]);
  return <ChoiceList {...props} choices={choices} kind={kind} loading={usersLoading || groupsLoading || (kind === 'user' && membersLoading)} />;
}

function ChoiceList({ field, choices, kind, loading, onInsert, onAddCondition }: FieldValuePickerProps & {
  choices: Choice[]; kind: QueryValueKind; loading?: boolean;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [operator, setOperator] = useState<ValueConditionOperator>('any');
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const visible = choices.filter(c => !term || `${c.label} ${c.detail || ''} ${c.id}`.toLowerCase().includes(term));
  const groups = [...new Set(visible.map(c => c.group))];
  const multiple = kind === 'access' || /multi|checkbox|tags/i.test(field.type) || !!field.customConfig?.allowMultiple;
  const toggle = (key: string) => setSelected(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);

  const apply = () => {
    const refs = choices.filter(c => selected.includes(c.key)).map(c => c.ref);
    onAddCondition(valueCondition(`FIELD("${field.id}")`, refs, operator));
    setSelected([]);
  };

  if (loading && !choices.length) return <p className="px-2 py-1 text-xs text-muted-foreground">Loading...</p>;
  if (!choices.length) return <p className="px-2 py-1 text-xs text-muted-foreground">No values available for this field.</p>;

  return (
    <div className="my-1 rounded-md border border-border bg-background p-1.5 space-y-1.5" data-testid="field-value-picker">
      {choices.length > 8 && (
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search values..." className="h-7 text-xs" />
      )}
      <div className="max-h-56 overflow-y-auto">
        {groups.map(group => (
          <div key={group}>
            {kind !== 'option' && <p className="px-1 pt-1 text-[10px] font-semibold uppercase text-muted-foreground">{group}</p>}
            {visible.filter(c => c.group === group).map(c => (
              <div key={c.key} className="flex items-center gap-1.5 rounded px-1 py-1 hover:bg-muted/40">
                <Checkbox checked={selected.includes(c.key)} onCheckedChange={() => toggle(c.key)} aria-label={c.label} />
                {group === 'Users' && <User className="h-3 w-3 shrink-0 text-module-access" />}
                {group === 'Groups' && <Users className="h-3 w-3 shrink-0 text-module-access" />}
                {c.color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />}
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => toggle(c.key)} title={c.ref}>
                  <span className="block truncate text-xs">{c.label}{c.detail ? <span className="text-muted-foreground"> · {c.detail}</span> : null}</span>
                  <span className="block truncate font-mono text-[10px] text-muted-foreground">{c.id}</span>
                </button>
                <Button type="button" size="sm" variant="ghost" className="h-5 w-5 p-0" title={`Copy ID of ${c.label}`}
                  onClick={() => navigator.clipboard?.writeText(c.id)}>
                  <Copy className="h-3 w-3 text-module-relationship" />
                </Button>
                <Button type="button" size="sm" variant="ghost" className="h-5 w-5 p-0" title={`Insert ${c.label}`}
                  onClick={() => onInsert(c.ref)}>
                  <Plus className="h-3 w-3 text-module-forms" />
                </Button>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1 border-t border-border pt-1.5">
        <select
          aria-label={`${field.label} condition`}
          className="h-7 min-w-0 flex-1 rounded border border-input bg-background px-1 text-xs"
          value={operator}
          onChange={e => setOperator(e.target.value as ValueConditionOperator)}
        >
          <option value="any">Is any of</option>
          <option value="none">Is none of</option>
          {multiple && <option value="all">Includes all</option>}
        </select>
        <Button type="button" size="sm" className="h-7 px-2 text-xs" disabled={!selected.length} onClick={apply}>
          <Filter className="h-3 w-3 mr-1" />Add condition{selected.length ? ` (${selected.length})` : ''}
        </Button>
      </div>
    </div>
  );
}

/** A field row that can expand to show the values available for conditions. */
export function ExpandableFieldRow({ field, children, onInsert, onAddCondition }: {
  field: FieldDefinition;
  children: (toggle: ReactNode) => ReactNode;
  onInsert: (text: string) => void;
  onAddCondition: (condition: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!hasQueryValues(field)) return <>{children(<span className="-ml-1 -mr-1 w-3.5 shrink-0" />)}</>;
  const toggle = (
    <button
      type="button"
      className="-ml-1 -mr-1 flex h-5 w-3.5 shrink-0 items-center justify-center rounded hover:bg-primary/10"
      aria-expanded={open}
      aria-label={`Show values for ${field.label}`}
      title="Show values"
      onClick={() => setOpen(o => !o)}
    >
      {open ? <ChevronDown className="h-3.5 w-3.5 text-module-overview" /> : <ChevronRight className="h-3.5 w-3.5 text-module-overview" />}
    </button>
  );
  return (
    <div
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('[data-field-label]')) setOpen(o => !o);
      }}
    >
      {children(toggle)}
      {open && <FieldValuePicker field={field} onInsert={onInsert} onAddCondition={onAddCondition} />}
    </div>
  );
}
