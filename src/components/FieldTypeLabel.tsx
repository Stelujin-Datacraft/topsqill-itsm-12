import type { ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { getFieldIconColor, getFieldTypeIcon } from '@/lib/fieldTypeAppearance';

export function FieldTypeIcon({ type, className }: { type: string; className?: string }) {
  const Icon = getFieldTypeIcon(type);
  return (
    <Icon
      aria-hidden
      className={cn('h-3.5 w-3.5 shrink-0', getFieldIconColor(type), className)}
    />
  );
}

export function FieldTypeLabel({
  htmlFor,
  type,
  label,
  required,
  className,
}: {
  htmlFor?: string;
  type: string;
  label: ReactNode;
  required?: boolean;
  className?: string;
}) {
  return (
    <Label htmlFor={htmlFor} className={cn('inline-flex items-center gap-1.5', className)}>
      <FieldTypeIcon type={type} />
      <span>{label}</span>
      {required ? <span className="text-red-500 ml-1">*</span> : null}
    </Label>
  );
}
