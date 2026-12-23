import { useEffect, useState, type ReactNode } from 'react';
import { Maximize2, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const CARD =
  'rounded-lg border border-border/60 bg-white px-1 py-0.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] h-full min-h-0 overflow-hidden flex flex-col';

interface InsightChartCardProps {
  title: string;
  description?: string;
  onRename?: (title: string) => Promise<void> | void;
  children: (expanded: boolean) => ReactNode;
}

export function InsightChartCard({ title, description, onRename, children }: InsightChartCardProps) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(title);
  }, [title]);

  const commit = async () => {
    const next = draft.trim();
    if (!onRename || saving) {
      setEditing(false);
      setDraft(title);
      return;
    }
    if (!next || next === title) {
      setDraft(title);
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onRename(next);
      setEditing(false);
    } catch {
      setDraft(title);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <article className={CARD}>
        <header className="min-w-0 shrink-0 flex items-center gap-1">
          <div className="min-w-0 flex-1">
            {editing ? (
              <input
                autoFocus
                value={draft}
                disabled={saving}
                aria-label="New report name"
                className="w-full h-5 text-[12px] font-semibold leading-tight bg-transparent border-b border-primary outline-none"
                onChange={(event) => setDraft(event.target.value)}
                onBlur={() => { void commit(); }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void commit();
                  }
                  if (event.key === 'Escape') {
                    setDraft(title);
                    setEditing(false);
                  }
                }}
              />
            ) : (
              <button
                type="button"
                className={`min-w-0 w-full flex items-center gap-1 text-left ${onRename ? 'cursor-text group' : 'cursor-default'}`}
                title={onRename ? 'Save as a new report' : undefined}
                onClick={() => {
                  if (!onRename) return;
                  setDraft(title);
                  setEditing(true);
                }}
              >
                <h3 className="text-[12px] font-semibold truncate leading-tight">{title}</h3>
                {onRename ? (
                  <Pencil className="h-2.5 w-2.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                ) : null}
              </button>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 shrink-0"
            title={description ? `Expand chart · ${description}` : 'Expand chart'}
            aria-label={`Expand ${title}`}
            onClick={() => setOpen(true)}
          >
            <Maximize2 className="h-3 w-3" />
          </Button>
        </header>
        <div className="flex-1 min-h-0 overflow-hidden">{children(false)}</div>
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
