import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MultiSelectField } from '@/components/form-fields/MultiSelectField';
import { FormField } from '@/types/form';
import {
  formatQuestionnaireWeights,
  questionnaireAllowsMultipleAnswers,
  questionnaireAnswerChoices,
  questionnaireAnswerOptions,
  questionnaireChoiceValues,
  questionnaireOptionLabels,
  questionnaireWeightChoices,
  questionnaireWeightMap,
  type QuestionnaireFieldRef,
} from '@/lib/questionnaireDropdownFields';

const EMPTY = '__empty__';

function optionObjects(labels: string[]) {
  return labels.map((label) => ({ id: `opt-${label}`, value: label, label }));
}

export function QuestionnaireCustomValuesField({
  field,
  value,
  disabled,
  onChange,
  showSelectedLabels,
}: {
  field: FormField;
  value: unknown;
  disabled?: boolean;
  onChange: (value: string[]) => void;
  showSelectedLabels?: boolean;
}) {
  const selected = questionnaireChoiceValues(value);
  const labels = questionnaireOptionLabels(field.options, selected);
  return (
    <MultiSelectField
      field={{ ...field, type: 'multi-select', options: optionObjects(labels) }}
      value={selected}
      onChange={onChange}
      disabled={disabled}
      showSelectedLabels={showSelectedLabels}
    />
  );
}

export function QuestionnaireCustomAnswerField({
  field,
  fields,
  formData,
  value,
  disabled,
  onChange,
}: {
  field: FormField;
  fields: QuestionnaireFieldRef[];
  formData: Record<string, unknown>;
  value: unknown;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const choices = questionnaireAnswerChoices(fields, formData);
  const options = questionnaireAnswerOptions(fields, formData);
  const multiple = questionnaireAllowsMultipleAnswers(fields, formData);
  const selected = questionnaireChoiceValues(value);
  if (multiple) {
    return (
      <MultiSelectField
        field={{ ...field, type: 'multi-select', options: options.map((option) => ({ id: `opt-${option.label}`, value: option.label, label: option.label })), placeholder: field.placeholder || 'Select choices' }}
        value={selected}
        disabled={disabled}
        onChange={(next) => onChange(choices.filter((choice) => next.includes(choice)).join('\n'))}
      />
    );
  }
  const current = selected[0] || '';
  return (
    <Select
      value={current || EMPTY}
      disabled={disabled}
      onValueChange={(next) => onChange(next === EMPTY ? '' : next)}
    >
      <SelectTrigger aria-label={field.label}>
        <SelectValue placeholder="Select" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={EMPTY}>Select</SelectItem>
        {options.map((option) => <SelectItem key={option.label} value={option.label}>{option.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function QuestionnaireValueWeightsField({
  field,
  fields,
  formData,
  value,
  disabled,
  onChange,
}: {
  field: FormField;
  fields: QuestionnaireFieldRef[];
  formData: Record<string, unknown>;
  value: unknown;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const choices = questionnaireWeightChoices(fields, formData);
  const weights = questionnaireWeightMap(value);
  const weightOptions = questionnaireOptionLabels(field.options, [...weights.values()].map(String));
  if (choices.length === 0) {
    return <p className="text-sm text-muted-foreground">Value weights apply when the response is a dropdown.</p>;
  }
  return (
    <div className="space-y-2">
      {choices.map((choice) => {
        const current = weights.get(choice) ?? weights.get(choice.match(/^\d+/)?.[0] || '');
        const selected = current == null ? '' : String(current);
        return (
          <div key={choice} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-sm">{choice}</span>
            <span className="text-xs text-muted-foreground">Value</span>
            <Select
              value={selected || EMPTY}
              disabled={disabled}
              onValueChange={(next) => {
                const updated = new Map(weights);
                if (next === EMPTY) updated.delete(choice);
                else updated.set(choice, Number(next));
                onChange(formatQuestionnaireWeights(choices, updated));
              }}
            >
              <SelectTrigger aria-label={`${field.label}: ${choice}`} className="w-28">
                <SelectValue placeholder="Weight" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EMPTY}>Weight</SelectItem>
                {weightOptions.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        );
      })}
    </div>
  );
}
