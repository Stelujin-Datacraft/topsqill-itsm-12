import { useMemo, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export const EMPTY_FILTER_VALUE = '(empty)';

export function formatFilterCell(value: unknown): string {
  if (value === null || value === undefined || value === '') return EMPTY_FILTER_VALUE;
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    const parts = value.map((item) => formatFilterCell(item)).filter((part) => part !== EMPTY_FILTER_VALUE);
    return parts.length ? parts.join(', ') : EMPTY_FILTER_VALUE;
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const label = rec.label ?? rec.value ?? rec.name ?? rec.email;
    if (label != null && String(label).trim() !== '') return String(label);
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

interface ColumnValueFilterProps {
  values: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}

export function ColumnTextFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <Input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-7 text-xs rounded-sm px-1.5 bg-white"
    />
  );
}

const VALUE_LIST_TYPES = new Set([
  'select',
  'multi-select',
  'radio',
  'dropdown',
  'dynamic-dropdown',
  'user-picker',
]);

export function usesColumnValueListFilter(
  columnId: string,
  field?: { type?: string; field_type?: string },
) {
  if (columnId === '__user') return true;
  const type = String(field?.field_type || field?.type || '').toLowerCase();
  return VALUE_LIST_TYPES.has(type);
}

export function ColumnValueFilter({
  values,
  selected,
  onChange,
  placeholder = '',
}: ColumnValueFilterProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return values;
    return values.filter((value) => value.toLowerCase().includes(term));
  }, [values, query]);
  const active = selected.length > 0;
  const label = active ? selected.join(', ') : placeholder;

  const toggle = (value: string, checked: boolean) => {
    if (checked) {
      onChange([...selected, value]);
    } else {
      onChange(selected.filter((item) => item !== value));
    }
  };

  return (
    <Popover open={open} onOpenChange={(next) => {
      setOpen(next);
      if (!next) setQuery('');
    }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={label}
          className={cn(
            'w-full min-w-[4.5rem] h-7 px-1.5 text-left text-xs border rounded-sm bg-white flex items-center gap-1',
            active ? 'border-amber-400 bg-amber-50 text-foreground' : 'border-input text-muted-foreground',
          )}
        >
          <span className={cn('truncate flex-1', !active && 'italic')}>{label}</span>
          {active && (
            <span
              role="button"
              tabIndex={0}
              className="shrink-0 text-muted-foreground hover:text-foreground"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onChange([]);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  event.stopPropagation();
                  onChange([]);
                }
              }}
            >
              <X className="h-3 w-3" />
            </span>
          )}
          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2" onOpenAutoFocus={(event) => event.preventDefault()}>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search values..."
          className="h-7 text-xs mb-2"
        />
        <div className="flex items-center justify-between mb-1.5">
          <button
            type="button"
            className="text-[11px] text-primary hover:underline"
            onClick={() => onChange(filtered)}
          >
            Select all
          </button>
          <button
            type="button"
            className="text-[11px] text-muted-foreground hover:underline"
            onClick={() => onChange([])}
          >
            Clear
          </button>
        </div>
        <div className="max-h-56 overflow-y-auto space-y-0.5">
          {filtered.length === 0 ? (
            <div className="text-xs text-muted-foreground px-1 py-2">No values</div>
          ) : filtered.map((value) => (
            <label key={value} className="flex items-center gap-2 text-xs py-0.5 px-1 rounded hover:bg-muted/60 cursor-pointer">
              <Checkbox
                checked={selectedSet.has(value)}
                onCheckedChange={(checked) => toggle(value, Boolean(checked))}
              />
              <span className="truncate" title={value}>{value}</span>
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
