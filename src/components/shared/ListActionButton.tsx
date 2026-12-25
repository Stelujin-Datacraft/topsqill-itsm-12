import type { MouseEvent, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ListActionButtonProps {
  title: string;
  compact?: boolean;
  disabled?: boolean;
  destructive?: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}

export function ListActionButton({
  title,
  compact = false,
  disabled = false,
  destructive = false,
  onClick,
  children,
}: ListActionButtonProps) {
  return (
    <Button
      type="button"
      size="sm"
      variant={compact ? 'ghost' : 'outline'}
      className={cn(compact && 'h-8 px-2', destructive && 'text-primary hover:text-primary')}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
