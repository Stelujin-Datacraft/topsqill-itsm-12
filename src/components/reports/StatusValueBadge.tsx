import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { statusBadgeAppearance } from '@/lib/statusBadge';

interface StatusValueBadgeProps {
  label: string;
  color?: string | null;
  image?: string | null;
  className?: string;
}

export function StatusValueBadge({ label, color, image, className }: StatusValueBadgeProps) {
  const appearance = statusBadgeAppearance(label, color);
  return (
    <Badge
      variant="outline"
      className={cn(
        'text-xs font-semibold border px-2 py-0.5 inline-flex items-center gap-1.5 rounded-full',
        appearance.className,
        className,
      )}
      style={appearance.style}
    >
      {image ? (
        <img
          src={image}
          alt=""
          className="h-3.5 w-3.5 object-cover rounded-full border border-white/40"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
      ) : null}
      <span>{label}</span>
    </Badge>
  );
}
