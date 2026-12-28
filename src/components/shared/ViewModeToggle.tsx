import { Grid, List } from 'lucide-react';
import { Button } from '@/components/ui/button';

export type ViewMode = 'grid' | 'list';

interface ViewModeToggleProps {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
  modes?: ViewMode[];
  labels?: Partial<Record<ViewMode, string>>;
}

const ICONS = {
  grid: Grid,
  list: List,
} as const;

/** Shared Grid / List buttons for collection pages. */
export function ViewModeToggle({
  value,
  onChange,
  modes = ['grid', 'list'],
  labels,
}: ViewModeToggleProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {modes.map((mode) => {
        const Icon = ICONS[mode];
        const label = labels?.[mode] ?? (mode === 'grid' ? 'Grid' : 'List');
        const selected = value === mode;
        return (
          <Button
            key={mode}
            type="button"
            variant={selected ? 'default' : 'outline'}
            size="sm"
            onClick={() => onChange(mode)}
            aria-pressed={selected}
          >
            <Icon className="me-1 h-4 w-4" />
            {label}
          </Button>
        );
      })}
    </div>
  );
}
