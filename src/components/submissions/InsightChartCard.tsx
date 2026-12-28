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
  'rounded-lg border border-border/60 bg-white px-1.5 py-0.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] h-full min-h-0 overflow-hidden flex flex-col';

interface InsightChartCardProps {
  title: string;
  description?: string;
  cardId?: string;
  controlsVisible?: boolean;
  children: (expanded: boolean) => ReactNode;
}

export function InsightChartCard({
  title,
  description,
  cardId,
  controlsVisible = true,
  children,
}: InsightChartCardProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <article
        className={`${CARD}${controlsVisible ? ' insight-card-active' : ''}`}
        data-insight-card={cardId}
      >
        <header className={`min-w-0 shrink-0 flex items-center gap-1${controlsVisible ? ' pr-3' : ''}`}>
          <div className="min-w-0 flex-1">
            <h3 className="text-[11px] font-semibold truncate leading-none">{title}</h3>
          </div>
          {controlsVisible ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-5 w-5 shrink-0"
              title={description ? `Expand chart · ${description}` : 'Expand chart'}
              aria-label={`Expand ${title}`}
              onClick={() => setOpen(true)}
            >
              <Maximize2 className="h-3 w-3" />
            </Button>
          ) : null}
        </header>
        <div className="insight-chart-fit flex-1 min-h-0 overflow-hidden">{children(false)}</div>
      </article>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl flex flex-col gap-4 overflow-visible sm:max-h-[85vh]">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          <div className="h-[420px] min-h-[280px]">{children(true)}</div>
        </DialogContent>
      </Dialog>
    </>
  );
}
