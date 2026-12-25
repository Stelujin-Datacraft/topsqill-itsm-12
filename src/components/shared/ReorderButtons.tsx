import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ReorderButtonsProps {
  canMoveUp: boolean;
  canMoveDown: boolean;
  disabled?: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
}

export function ReorderButtons({
  canMoveUp,
  canMoveDown,
  disabled = false,
  onMoveUp,
  onMoveDown,
}: ReorderButtonsProps) {
  return (
    <div className="flex shrink-0 flex-col" onClick={(event) => event.stopPropagation()}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        aria-label="Move up"
        disabled={disabled || !canMoveUp}
        onClick={onMoveUp}
      >
        <ChevronUp className="h-3.5 w-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-6 w-6"
        aria-label="Move down"
        disabled={disabled || !canMoveDown}
        onClick={onMoveDown}
      >
        <ChevronDown className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
