import React from 'react';
import { Badge } from '@/components/ui/badge';
import { Hash } from 'lucide-react';
import { formatSubmissionRefId } from '@/lib/submissionRef';

interface SubmissionRefDisplayProps {
  submissionRefId?: string;
  submissionId?: string;
  formReferenceId?: string;
  formName?: string;
  submissionPrefix?: string;
  showFormPrefix?: boolean;
  variant?: 'default' | 'compact' | 'badge';
  className?: string;
}

/**
 * Shows one record ID: the editable form prefix followed by the date and serial.
 * Legacy IDs that still start with the project reference are displayed with the form prefix.
 */
export function SubmissionRefDisplay({
  submissionRefId,
  submissionId,
  formReferenceId,
  formName,
  submissionPrefix,
  showFormPrefix = true,
  variant = 'default',
  className = '',
}: SubmissionRefDisplayProps) {
  const storedId = submissionRefId || (submissionId ? submissionId.slice(0, 8) : 'N/A');
  const displayId = showFormPrefix
    ? (formatSubmissionRefId(storedId, submissionPrefix, formName, formReferenceId) || storedId)
    : storedId;

  if (variant === 'compact') {
    return (
      <span className={`inline-flex items-center font-mono text-xs ${className}`}>
        {displayId}
      </span>
    );
  }

  if (variant === 'badge') {
    return (
      <div className={`inline-flex items-center gap-1 ${className}`}>
        <Badge variant="outline" className="flex items-center gap-1 font-mono">
          <Hash className="h-3 w-3" />
          {displayId}
        </Badge>
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      <span className="font-mono text-sm">{displayId}</span>
    </div>
  );
}
