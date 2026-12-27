import { useEffect, useId, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { backend as supabase } from '@/services/api';
import type { UserAssignmentConfig as AssignmentConfig } from '@/types/workflowConfig';
import { getUserAssignment, type AssignmentActionConfig } from './userAssignment';

const ASSIGNMENT_TYPES = ['user-picker', 'assignee', 'group-picker', 'submission-access'];

interface Field {
  id: string;
  label: string;
  field_type: string;
  custom_config?: Record<string, unknown> | string | null;
}

function parseConfig(value: Field['custom_config']): { allowMultiple?: boolean; maxSelections?: number } {
  if (typeof value === 'string') {
    try { return JSON.parse(value) || {}; } catch { return {}; }
  }
  return value || {};
}

function useAssignmentFields(formId?: string) {
  const [state, setState] = useState<{ formId?: string; fields: Field[]; loading: boolean; error?: string }>({
    fields: [], loading: Boolean(formId),
  });
  useEffect(() => {
    let cancelled = false;
    if (!formId) {
      setState({ formId, fields: [], loading: false });
      return;
    }
    setState({ formId, fields: [], loading: true });
    Promise.resolve(supabase.from('form_fields')
      .select('id, label, field_type, custom_config')
      .eq('form_id', formId)
      .in('field_type', ASSIGNMENT_TYPES)
      .order('field_order'))
      .then(({ data, error }) => {
        if (cancelled) return;
        setState({
          formId,
          fields: (data || []) as Field[],
          loading: false,
          error: error ? error.message : undefined,
        });
      })
      .catch((error) => {
        if (!cancelled) setState({ formId, fields: [], loading: false, error: error?.message || 'Failed to load fields' });
      });
    return () => { cancelled = true; };
  }, [formId]);
  if (state.formId !== formId) return { fields: [] as Field[], loading: Boolean(formId), error: undefined };
  return state;
}

interface Props {
  config: AssignmentActionConfig;
  triggerFormId?: string;
  triggerFormName?: string;
  onChange: (assignment: AssignmentConfig) => void;
}

export function UserAssignmentConfig({ config, triggerFormId, triggerFormName, onChange }: Props) {
  const id = useId();
  const assignment = getUserAssignment(config);
  const enabled = Boolean(assignment?.enabled);
  const isCombination = config.actionType === 'create_combination_records';
  const source = isCombination ? (assignment?.source || 'parent') : 'parent';
  const sourceFormId = source === 'first_source'
    ? config.sourceLinkedFormId
    : source === 'second_source'
      ? config.secondSourceLinkedFormId
      : triggerFormId;

  const sources = useAssignmentFields(enabled ? sourceFormId : undefined);
  const targets = useAssignmentFields(enabled ? config.targetFormId : undefined);

  const current: AssignmentConfig = assignment || {
    enabled: false,
    source: 'parent',
    sourceFieldId: '',
    mode: 'per_user',
    targetFieldId: '',
    preventDuplicates: true,
  };
  const update = (changes: Partial<AssignmentConfig>) => onChange({ ...current, ...changes });

  const targetMismatch = Boolean(current.targetFormId && current.targetFormId !== config.targetFormId);
  const targetValue = targetMismatch ? '' : current.targetFieldId;
  const selectedTarget = targets.fields.find(f => f.id === targetValue);
  const selectedSource = sources.fields.find(f => f.id === current.sourceFieldId);
  const targetConfig = parseConfig(selectedTarget?.custom_config);
  const singleUserTarget = selectedTarget &&
    ['user-picker', 'assignee'].includes(selectedTarget.field_type) &&
    !(targetConfig.allowMultiple || (targetConfig.maxSelections || 1) > 1);

  return (
    <div className="space-y-3 rounded border p-3">
      <div className="flex items-start gap-2">
        <Checkbox
          id={`${id}-enabled`}
          checked={enabled}
          onCheckedChange={(checked) => update({ enabled: checked === true })}
          className="mt-0.5"
        />
        <div className="space-y-1">
          <Label htmlFor={`${id}-enabled`} className="cursor-pointer">Assign to Users or Groups (Optional)</Label>
          <p className="text-xs text-muted-foreground">Create assigned records using the users or groups selected in a record.</p>
        </div>
      </div>

      {enabled && (
        <div className="space-y-3">
          {isCombination && (
            <div className="space-y-1">
              <Label htmlFor={`${id}-source-record`}>Read Users or Groups From</Label>
              <Select
                value={source}
                onValueChange={(value) => update({ source: value as AssignmentConfig['source'], sourceFieldId: '' })}
              >
                <SelectTrigger id={`${id}-source-record`}><SelectValue /></SelectTrigger>
                <SelectContent className="bg-background">
                  <SelectItem value="parent">Parent record{triggerFormName ? ` (${triggerFormName})` : ''}</SelectItem>
                  <SelectItem value="first_source">Records in first Cross-Reference Lookup</SelectItem>
                  {config.combinationMode === 'dual' && (
                    <SelectItem value="second_source">Records in second Cross-Reference Lookup</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor={`${id}-source`}>
              {source === 'parent' ? 'Parent User or Group Field *' : 'Linked Record User or Group Field *'}
            </Label>
            {!sourceFormId ? (
              <p className="text-xs text-amber-600">
                {source === 'parent' ? 'Select a form in the Start Node first.' : 'Select the corresponding Cross-Reference Lookup first.'}
              </p>
            ) : sources.loading ? (
              <p className="text-xs text-muted-foreground">Loading fields...</p>
            ) : sources.error ? (
              <p className="text-xs text-destructive">Could not load fields: {sources.error}</p>
            ) : sources.fields.length === 0 ? (
              <p className="text-xs text-amber-600">Add a user, group, or Submission Access Control field to this form in Form Builder.</p>
            ) : (
              <Select value={selectedSource ? current.sourceFieldId : ''} onValueChange={(value) => update({ sourceFieldId: value })}>
                <SelectTrigger id={`${id}-source`}><SelectValue placeholder="Select user or group field" /></SelectTrigger>
                <SelectContent className="bg-background">
                  {sources.fields.map(f => <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="space-y-2">
            <Label>How Should Records Be Created? *</Label>
            <RadioGroup
              value={current.mode}
              onValueChange={(mode) => update({
                mode: mode as AssignmentConfig['mode'],
                ...(mode === 'shared' && current.targetFieldId === '__submitted_by__' ? { targetFieldId: '' } : {}),
                ...(mode === 'shared' ? { alsoSubmittedBy: false } : {}),
              })}
              className="flex flex-col gap-2"
            >
              <div className="flex items-start gap-2">
                <RadioGroupItem id={`${id}-shared`} value="shared" className="mt-0.5" />
                <Label htmlFor={`${id}-shared`} className="font-normal cursor-pointer">
                  <span className="block">One shared record for all</span>
                  <span className="block text-xs text-muted-foreground mt-1">All selected users and groups are assigned to the same record.</span>
                </Label>
              </div>
              <div className="flex items-start gap-2">
                <RadioGroupItem id={`${id}-per-user`} value="per_user" className="mt-0.5" />
                <Label htmlFor={`${id}-per-user`} className="font-normal cursor-pointer">
                  <span className="block">Separate record for each user</span>
                  <span className="block text-xs text-muted-foreground mt-1">Creates one record for each selected user and each member of a selected group.</span>
                </Label>
              </div>
            </RadioGroup>
            <p className="text-xs text-muted-foreground">
              {current.mode === 'shared'
                ? 'Example: 3 selected users → 1 shared record.'
                : 'Example: 3 selected users → 3 records, one for each user.'}
              {isCombination && ' This applies to each linked record or pair.'}
            </p>
          </div>

          <div className="space-y-1">
            <Label htmlFor={`${id}-target`}>Save Assignment in New Record *</Label>
            {targets.loading ? (
              <p className="text-xs text-muted-foreground">Loading fields...</p>
            ) : targets.error ? (
              <p className="text-xs text-destructive">Could not load fields: {targets.error}</p>
            ) : (
              <Select
                value={targetValue}
                onValueChange={(value) => update({ targetFieldId: value, targetFormId: config.targetFormId })}
              >
                <SelectTrigger id={`${id}-target`}><SelectValue placeholder="Select assignment field" /></SelectTrigger>
                <SelectContent className="bg-background">
                  {targets.fields
                    .filter(f => current.mode === 'shared' || f.field_type !== 'group-picker')
                    .map(f => <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>)}
                  {current.mode === 'per_user' && <SelectItem value="__submitted_by__">Submitted By</SelectItem>}
                </SelectContent>
              </Select>
            )}
            {!targets.loading && targets.fields.length === 0 && (
              <p className="text-xs text-amber-600">
                Add a user, group, or Submission Access Control field to the form for new records in Form Builder.
              </p>
            )}
            {current.mode === 'shared' && singleUserTarget && (
              <p className="text-xs text-amber-600">This field allows only one user. Enable multiple users for a shared assignment.</p>
            )}
            <p className="text-xs text-muted-foreground">This assignment overrides any other value copied or set for the same field.</p>
          </div>

          {!isCombination && (
            <div className="flex items-start gap-2">
              <Checkbox
                id={`${id}-duplicates`}
                checked={current.preventDuplicates !== false}
                onCheckedChange={(checked) => update({ preventDuplicates: checked === true })}
                className="mt-0.5"
              />
              <Label htmlFor={`${id}-duplicates`} className="text-xs font-normal cursor-pointer">
                Skip records already created for the same parent and assignment
              </Label>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

