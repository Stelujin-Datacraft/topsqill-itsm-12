import { useState, type ReactNode } from 'react';
import { Maximize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const CARD =
  'rounded-2xl border border-border/60 bg-white p-2.5 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_16px_rgba(16,24,40,0.04)] h-full min-h-0 overflow-hidden flex flex-col';

interface InsightChartCardProps {
  title: string;
  description?: string;
  children: (expanded: boolean) => ReactNode;
}

export function InsightChartCard({ title, description, children }: InsightChartCardProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <article className={CARD}>
        <header className="mb-1 min-w-0 shrink-0 flex items-start gap-1">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold truncate">{title}</h3>
            {description ? (
              <p className="text-[11px] text-muted-foreground truncate">{description}</p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            title="Expand chart"
            aria-label={`Expand ${title}`}
            onClick={() => setOpen(true)}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </Button>
        </header>
        <div className="flex-1 min-h-0 overflow-hidden">{children(false)}</div>
      </article>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl h-[min(80vh,640px)] !flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-hidden">{children(true)}</div>
        </DialogContent>
      </Dialog>
    </>
  );
}
