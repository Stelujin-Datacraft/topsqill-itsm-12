import { useEffect, useRef, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { MultiSelectField } from '@/components/form-fields/MultiSelectField';
import { FormField } from '@/types/form';
import { loadQuestionnaireChoiceWeights } from '@/lib/questionnaireChoiceWeightLoad';
import {
  questionnaireAllowsMultipleAnswers,
  questionnaireAnswerChoices,
  questionnaireAnswerOptions,
  questionnaireRatingChoiceLabels,
  questionnaireChoiceValues,
  questionnaireChoiceWeights,
  questionnaireOptionLabels,
  questionnaireValueWeightChoices,
  questionnaireValueWeightText,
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

export function QuestionnaireReadonlyChoicesField({
  field,
  value,
}: {
  field: FormField;
  value: unknown;
}) {
  return (
    <Textarea
      id={field.id}
      value={questionnaireChoiceValues(value).join('\n')}
      disabled
      readOnly
    />
  );
}

export function QuestionnaireRatingChoicesField({
  fields,
  formData,
}: {
  fields: QuestionnaireFieldRef[];
  formData: Record<string, unknown>;
}) {
  return (
    <Textarea
      value={questionnaireRatingChoiceLabels(fields, formData).join('\n')}
      disabled
      readOnly
    />
  );
}

export function QuestionnaireRatingAnswerField({
  fields,
  formData,
  value,
  disabled,
  onChange,
  field,
}: {
  fields: QuestionnaireFieldRef[];
  formData: Record<string, unknown>;
  value: unknown;
  disabled?: boolean;
  onChange: (value: string) => void;
  field: FormField;
}) {
  const choices = questionnaireAnswerChoices(fields, formData);
  const stored = questionnaireChoiceValues(value)[0] || '';
  const current = choices.find((choice) => choice === stored || choice.startsWith(`${stored} `)) || stored;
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
        {choices.map((choice) => <SelectItem key={choice} value={choice}>{choice}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function QuestionnaireValueWeightsField({
  fields,
  formData,
  formId,
}: {
  fields: QuestionnaireFieldRef[];
  formData: Record<string, unknown>;
  formId?: string;
}) {
  const choices = questionnaireValueWeightChoices(fields, formData);
  const choiceKey = choices.join('\n');
  const optionKey = JSON.stringify(questionnaireChoiceWeights(fields));
  const fieldsRef = useRef(fields);
  const formDataRef = useRef(formData);
  fieldsRef.current = fields;
  formDataRef.current = formData;
  const [weights, setWeights] = useState(() => questionnaireChoiceWeights(fields));
  useEffect(() => {
    let cancelled = false;
    const local = questionnaireChoiceWeights(fieldsRef.current);
    setWeights(local);
    if (!formId) return;
    loadQuestionnaireChoiceWeights(formId, formDataRef.current).then((loaded) => {
      if (!cancelled) setWeights(loaded);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [formId, choiceKey, optionKey]);
  return (
    <Textarea
      value={questionnaireValueWeightText(choices, weights)}
      disabled
      readOnly
    />
  );
}

export function QuestionnaireLabelSelectField({
  field,
  value,
  disabled,
  onChange,
}: {
  field: FormField;
  value: unknown;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const options = (field.options || []).map((option) => (
    typeof option === 'string' ? { label: option, value: option } : { label: String(option.label || option.value || ''), value: String(option.value || option.label || '') }
  )).filter((option) => option.label);
  const stored = questionnaireChoiceValues(value)[0] || '';
  const current = options.find((option) => option.label === stored || option.value === stored)?.label || '';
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
