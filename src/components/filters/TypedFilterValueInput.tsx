import { useEffect, useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { backend as supabase } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import {
  filterCategory, filterIsCount, filterIsMultipleValue, filterIsRange,
  filterIsRelativeAmount, filterNeedsNoValue, normalizeFieldType,
} from '@/lib/typed-filters';
import { resolveCrossRefLinkedForm } from '@/utils/crossRefConfig';

export interface TypedFilterField {
  id?: string;
  field_type?: string;
  options?: unknown;
  custom_config?: unknown;
}

export interface FilterChoice {
  value: string;
  label: string;
}

export function parseFilterChoices(options: unknown): FilterChoice[] {
  let raw = options;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(raw)) return [];
  const result: FilterChoice[] = [];
  for (const item of raw) {
    if (typeof item === 'string' || typeof item === 'number') {
      result.push({ value: String(item), label: String(item) });
    } else if (item && typeof item === 'object') {
      const o = item as Record<string, unknown>;
      const value = o.value ?? o.id ?? o.label;
      if (value !== undefined && value !== null) {
        result.push({ value: String(value), label: String(o.label ?? o.name ?? value) });
      }
    }
  }
  return result.filter((o, i) => result.findIndex(x => x.value === o.value) === i);
}

interface Directory {
  users: FilterChoice[];
  groups: FilterChoice[];
}

const directoryCache = new Map<string, { time: number; promise: Promise<Directory> }>();

function loadDirectory(organizationId: string): Promise<Directory> {
  const cached = directoryCache.get(organizationId);
  if (cached && Date.now() - cached.time < 60000) return cached.promise;
  const promise = (async () => {
    const [users, groups] = await Promise.all([
      supabase.from('user_profiles').select('id, email, first_name, last_name').eq('organization_id', organizationId),
      supabase.from('groups').select('id, name').eq('organization_id', organizationId),
    ]);
    if (users.error || groups.error) throw new Error(users.error?.message || groups.error?.message);
    return {
      users: (users.data || []).map((u: { id: string; email: string; first_name?: string; last_name?: string }) => {
        const name = [u.first_name, u.last_name].filter(Boolean).join(' ');
        return { value: u.id, label: name ? `${name} (${u.email})` : u.email };
      }),
      groups: (groups.data || []).map((g: { id: string; name: string }) => ({ value: g.id, label: g.name })),
    };
  })();
  directoryCache.set(organizationId, { time: Date.now(), promise });
  promise.catch(() => directoryCache.delete(organizationId));
  return promise;
}

export function useFilterChoices(field: TypedFilterField | undefined, operator: string, enabled = true) {
  const { userProfile, user } = useAuth();
  const category = filterCategory(field?.field_type);
  const groupOperator = operator === 'user_in_group' || operator === 'user_not_in_group';
  const userOperator = operator === 'group_contains_user';
  const directory = enabled && (groupOperator || userOperator || ['user', 'group', 'access'].includes(category));
  const linkedForm = category === 'reference'
    ? resolveCrossRefLinkedForm(field?.custom_config, field?.field_type).targetFormId
    : undefined;
  const [organizationId, setOrganizationId] = useState<string | undefined>(userProfile?.organization_id || undefined);
  const [directoryData, setDirectoryData] = useState<Directory>({ users: [], groups: [] });
  const [records, setRecords] = useState<{ formId?: string; choices: FilterChoice[] }>({ choices: [] });
  const [error, setError] = useState('');

  useEffect(() => {
    if (userProfile?.organization_id) {
      setOrganizationId(userProfile.organization_id);
      return;
    }
    if (!directory || !user?.id) return;
    let cancelled = false;
    void Promise.resolve(supabase.from('user_profiles').select('organization_id').eq('id', user.id).maybeSingle())
      .then(({ data }) => { if (!cancelled) setOrganizationId(data?.organization_id || undefined); });
    return () => { cancelled = true; };
  }, [directory, user?.id, userProfile?.organization_id]);

  useEffect(() => {
    if (!directory || !organizationId) {
      setDirectoryData({ users: [], groups: [] });
      return;
    }
    let cancelled = false;
    loadDirectory(organizationId)
      .then(data => { if (!cancelled) { setDirectoryData(data); setError(''); } })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load users and groups'); });
    return () => { cancelled = true; };
  }, [directory, organizationId]);

  useEffect(() => {
    if (!enabled || !linkedForm) return;
    let cancelled = false;
    void Promise.resolve(supabase.from('form_submissions')
      .select('id, submission_ref_id')
      .eq('form_id', linkedForm)
      .order('submitted_at', { ascending: false })
      .limit(500))
      .then(({ data, error: loadError }) => {
        if (cancelled) return;
        if (loadError) { setError(loadError.message); return; }
        setRecords({
          formId: linkedForm,
          choices: (data || []).map((r: { id: string; submission_ref_id?: string }) => ({
            value: r.submission_ref_id || r.id,
            label: r.submission_ref_id || r.id,
          })),
        });
      });
    return () => { cancelled = true; };
  }, [enabled, linkedForm]);

  let choices: FilterChoice[] = [];
  if (groupOperator) choices = directoryData.groups;
  else if (userOperator) choices = directoryData.users;
  else if (category === 'user') choices = directoryData.users;
  else if (category === 'group') choices = directoryData.groups;
  else if (category === 'access') {
    choices = [
      ...directoryData.users.map(u => ({ ...u, label: `User: ${u.label}` })),
      ...directoryData.groups.map(g => ({ ...g, label: `Group: ${g.label}` })),
    ];
  } else if (category === 'reference') {
    choices = records.formId === linkedForm ? records.choices : [];
  } else if (category === 'boolean') {
    choices = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }];
  } else {
    choices = parseFilterChoices(field?.options);
    if (!choices.length && field?.custom_config && typeof field.custom_config === 'object') {
      choices = parseFilterChoices((field.custom_config as Record<string, unknown>).options);
    }
    if (!choices.length && normalizeFieldType(field?.field_type) === 'checkbox') {
      choices = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }];
    }
  }
  return { choices, error };
}

export function filterInputType(fieldType: string | undefined, operator: string): string {
  if (filterIsRelativeAmount(operator) || filterIsCount(operator)) return 'number';
  if (filterIsMultipleValue(operator)) return 'text';
  switch (filterCategory(fieldType)) {
    case 'date': return 'date';
    case 'datetime': return 'datetime-local';
    case 'time': return 'time';
    case 'number': return 'number';
    default: return 'text';
  }
}

interface Props {
  label: string;
  field?: TypedFilterField;
  operator: string;
  value?: string;
  valueTo?: string;
  onChange: (value: string) => void;
  onChangeTo?: (value: string) => void;
}

export function TypedFilterValueInput({ label, field, operator, value = '', valueTo = '', onChange, onChangeTo }: Props) {
  const id = useId();
  const [search, setSearch] = useState('');
  const noValue = filterNeedsNoValue(operator);
  const numericInput = filterIsRelativeAmount(operator) || filterIsCount(operator);
  const textOperator = ['contains', 'not_contains', 'starts_with', 'ends_with'].includes(operator);
  const { choices, error } = useFilterChoices(field, operator, !noValue && !numericInput && !textOperator);
  if (noValue) return null;

  const inputType = filterInputType(field?.field_type, operator);
  const selectClass = 'flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

  if (filterIsRange(operator)) {
    return (
      <div className="space-y-2">
        <div className="space-y-1">
          <Label htmlFor={`${id}-from`} className="text-xs font-medium">{label} from</Label>
          <Input id={`${id}-from`} type={inputType} className="h-9" value={value} onChange={e => onChange(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-to`} className="text-xs font-medium">{label} to</Label>
          <Input id={`${id}-to`} type={inputType} className="h-9" value={valueTo} onChange={e => onChangeTo?.(e.target.value)} />
        </div>
      </div>
    );
  }

  if (!numericInput && !textOperator && choices.length > 0) {
    const category = filterCategory(field?.field_type);
    const multiple = filterIsMultipleValue(operator)
      || (['multi', 'access', 'reference'].includes(category) && ['equals', 'not_equals'].includes(operator));
    if (multiple) {
      const selected = value ? value.split(',').map(v => v.trim()).filter(Boolean) : [];
      const all = [
        ...choices,
        ...selected.filter(v => !choices.some(c => c.value === v)).map(v => ({ value: v, label: v })),
      ];
      const visible = all.filter(c => c.label.toLowerCase().includes(search.toLowerCase()));
      return (
        <fieldset className="space-y-1 min-w-0">
          <legend className="text-xs font-medium">{label}</legend>
          {all.length > 8 && (
            <Input aria-label={`Search ${label}`} className="h-8" placeholder="Search..." value={search}
              onChange={e => setSearch(e.target.value)} />
          )}
          <div className="max-h-40 overflow-y-auto rounded-md border bg-background p-2 space-y-1">
            {visible.map(choice => (
              <label key={choice.value} className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={selected.includes(choice.value)}
                  onChange={e => onChange((e.target.checked
                    ? [...selected, choice.value]
                    : selected.filter(v => v !== choice.value)).join(','))} />
                <span className="break-words min-w-0">{choice.label}</span>
              </label>
            ))}
            {!visible.length && <p className="text-xs text-muted-foreground">No matching options</p>}
          </div>
        </fieldset>
      );
    }
    return (
      <div className="space-y-1">
        <Label htmlFor={id} className="text-xs font-medium">{label}</Label>
        <select id={id} aria-label={label} className={selectClass} value={value} onChange={e => onChange(e.target.value)}>
          <option value="">Select value</option>
          {value && !choices.some(c => c.value === value) && <option value={value}>{value}</option>}
          {choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
    );
  }

  let placeholder = 'Value';
  if (filterIsRelativeAmount(operator)) placeholder = 'Number';
  else if (operator === 'file_extension') placeholder = 'pdf, docx';
  else if (operator === 'email_domain') placeholder = 'example.com';
  else if (filterIsMultipleValue(operator)) placeholder = 'Comma-separated values';

  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs font-medium">
        {filterIsRelativeAmount(operator) ? `${label} (number of ${operator === 'more_than_days_ago' ? 'days' : operator.split('_').pop()})` : label}
      </Label>
      <Input id={id} type={inputType} className="h-9" value={value}
        min={numericInput ? (filterIsCount(operator) ? 0 : 1) : undefined}
        step={numericInput ? 1 : inputType === 'number' ? 'any' : undefined}
        placeholder={placeholder} onChange={e => onChange(e.target.value)} />
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
