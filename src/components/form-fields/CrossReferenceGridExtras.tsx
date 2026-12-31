import { useRef, useState, type ReactNode } from 'react';
import { CircleHelp, MessageSquare, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { CrossReferenceEvidenceFile, CrossReferenceResponseEditor } from '@/lib/crossReferenceResponse';
import { CrossReferenceEvidenceCell } from './CrossReferenceEvidenceCell';
import { CrossReferenceResponseCell } from './CrossReferenceResponseCell';

function GridIconButton({
  label,
  active,
  children,
}: {
  label: string;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <PopoverTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        title={label}
        aria-label={label}
        className={cn('h-7 w-7 p-0 text-primary', active && 'bg-primary/10')}
      >
        {children}
      </Button>
    </PopoverTrigger>
  );
}

export function CrossReferenceGridExtras({
  recordId,
  formId,
  question,
  guidance,
  note,
  evidence,
  editor,
  showNotes = true,
  showEvidence = true,
  disabled,
  onSaved,
}: {
  recordId: string;
  formId: string;
  question: string;
  guidance: string;
  note: string;
  evidence: CrossReferenceEvidenceFile[];
  editor: CrossReferenceResponseEditor;
  showNotes?: boolean;
  showEvidence?: boolean;
  disabled?: boolean;
  onSaved?: (id: string, values: Record<string, unknown>) => void;
}) {
  const subject = question || recordId;
  const [commentOpen, setCommentOpen] = useState(false);
  const flushComment = useRef<(() => Promise<void>) | null>(null);
  return (
    <div className="flex items-center gap-0.5">
      {guidance && (
        <Popover>
          <GridIconButton label={`Notes for ${subject}`} active>
            <CircleHelp className="h-4 w-4" />
          </GridIconButton>
          <PopoverContent align="start" className="w-80">
            <p className="text-sm font-medium">Notes</p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{guidance}</p>
          </PopoverContent>
        </Popover>
      )}
      {showNotes && editor.notesFieldId && (
        <Popover open={commentOpen} onOpenChange={(open) => {
          if (open) {
            setCommentOpen(true);
            return;
          }
          void (async () => {
            await flushComment.current?.();
            setCommentOpen(false);
          })();
        }}>
          <GridIconButton label={`Comment for ${subject}`} active={Boolean(note)}>
            <MessageSquare className="h-4 w-4" />
          </GridIconButton>
          <PopoverContent align="start" className="w-80">
            <p className="mb-2 text-sm font-medium">Comment</p>
            <CrossReferenceResponseCell
              recordId={recordId}
              formId={formId}
              fieldId={editor.notesFieldId}
              value={note}
              control="text"
              options={[]}
              label={`Comment for ${subject}`}
              disabled={disabled}
              onSaved={(id, values) => onSaved?.(id, values)}
              flushRef={flushComment}
            />
          </PopoverContent>
        </Popover>
      )}
      {showEvidence && editor.evidenceFieldId && (
        <Popover>
          <GridIconButton label={`Attachment for ${subject}`} active={evidence.length > 0}>
            <Paperclip className="h-4 w-4" />
          </GridIconButton>
          <PopoverContent align="start" className="w-80">
            <p className="mb-2 text-sm font-medium">Attachment</p>
            <CrossReferenceEvidenceCell
              recordId={recordId}
              formId={formId}
              fieldId={editor.evidenceFieldId}
              value={evidence}
              label={`Evidence for ${subject}`}
              disabled={disabled}
              onSaved={(id, values) => onSaved?.(id, values)}
            />
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
