import { CrossReferenceResponseCell } from './CrossReferenceResponseCell';

/** Required on one questionnaire answer. Blank is treated as Yes, matching submit validation. */
export function CrossReferenceRequiredCell({
  recordId,
  formId,
  fieldId,
  value,
  label,
  editable,
  onSaved,
}: {
  recordId: string;
  formId: string;
  fieldId: string;
  value: string;
  label: string;
  editable: boolean;
  onSaved: (id: string, values: Record<string, unknown>) => void;
}) {
  const current = value === 'No' ? 'No' : 'Yes';
  if (!editable) return <span>{current}</span>;
  return (
    <CrossReferenceResponseCell
      recordId={recordId}
      formId={formId}
      fieldId={fieldId}
      value={current}
      control="select"
      options={['Yes', 'No']}
      label={label}
      allowEmpty={false}
      onSaved={onSaved}
    />
  );
}
