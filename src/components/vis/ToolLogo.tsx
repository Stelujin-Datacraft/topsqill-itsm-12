import { useState } from 'react';
import { logoOf } from '@/lib/vis/catalogueTools';
import { cn } from '@/lib/utils';

function initialsOf(name: string): string {
  const words = name.replace(/\(.*?\)/g, '').split(/[\s./-]+/).filter((word) => /^[\p{L}\p{N}]/u.test(word));
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || name).slice(0, 2)).toUpperCase();
}

/** A tool's logo on a white tile, so it reads the same in dark mode, or its initials when we have no logo. */
export function ToolLogo({ name, className }: { name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : logoOf(name);
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border/70',
        src ? 'bg-white p-1.5' : 'bg-muted text-xs font-semibold text-muted-foreground',
        className,
      )}
    >
      {src
        ? <img src={src} alt="" loading="lazy" className="size-full object-contain" onError={() => setFailed(true)} />
        : initialsOf(name)}
    </span>
  );
}
