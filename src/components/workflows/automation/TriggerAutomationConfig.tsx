import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { backend as supabase } from '@/services/api';
import { validateWorkflowFilter, validateLinkedRecordFilter, WorkflowFilterCondition } from '@/lib/workflow-filters';
import { LinkedRecordFilterConfig } from '../LinkedRecordFilterConfig';
import { resolveCrossRefLinkedForm } from '@/utils/crossRefConfig';
import { Choice, useFormFieldList, WorkflowFilterEditor, workflowApi } from './common';

const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;

export function validateTriggerAutomation(c: any): string | null {
  const target = c.triggerTarget || 'workflow';
  try {
    if (target === 'workflow') {
      if (!c.targetWorkflowId) return 'Select the workflow to trigger';
      const mode = c.triggerRecordMode || 'current';
      if (mode === 'linked' && !c.triggerCrossReferenceFieldId) return 'Select a cross-reference field';
      if (mode === 'matching') {
        if (!c.triggerTargetFormId) return 'Select the form containing the records';
        if (c.triggerFilter?.conditions?.some((condition: WorkflowFilterCondition) => condition.valueType === 'parent')) {
          validateLinkedRecordFilter(c.triggerFilter);
        } else {
          validateWorkflowFilter(c.triggerFilter);
        }
      }
      if (mode === 'linked' || mode === 'created') {
        validateLinkedRecordFilter(c.triggerSelectionFilter);
        if (c.triggerSelectionFilter?.conditions?.length && !c.triggerSelectionFormId) {
          return 'Select the form containing the records to filter';
        }
      }
    } else if (target === 'data_feed') {
      if (!c.targetDataFeedId) return 'Select a data feed';
    } else if (target === 'integration') {
      if (!c.targetIntegrationId) return 'Select an integration';
    } else if (target === 'sql') {
      if (c.sqlMode === 'saved') {
        if (!c.savedQueryId) return 'Select a saved SQL query';
      } else if (!c.sqlQuery?.trim()) return 'Enter a SQL query';
    }
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  return null;
}

export function TriggerAutomationConfig({ config, onChange, workflowId, projectId, triggerFormId, nodes = [] }: {
  config: any;
  onChange: (config: any) => void;
  workflowId?: string;
  projectId?: string;
  triggerFormId?: string;
  nodes?: Array<{ id: string; label: string; type: string; actionType?: string; targetFormId?: string }>;
}) {
  const [catalog, setCatalog] = useState<any>(null);
  const [error, setError] = useState('');
  const [sqlForm, setSqlForm] = useState('');
  const target = config.triggerTarget || 'workflow';
  const mode = config.triggerRecordMode || 'current';
  const selectedWorkflow = catalog?.workflows?.find((w: any) => w.id === config.targetWorkflowId);
  const currentFields = useFormFieldList(triggerFormId);
  const sqlFields = useFormFieldList(sqlForm);

  useEffect(() => {
    let cancelled = false;
    setError('');
    const load = async () => {
      try {
        let pid = projectId;
        if (!pid && workflowId) {
          const { data } = await supabase.from('workflows').select('project_id').eq('id', workflowId).maybeSingle();
          pid = (data as any)?.project_id;
        }
        const result = await workflowApi('catalog', { projectId: pid });
        if (!cancelled) setCatalog(result);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [projectId, workflowId]);

  const [linkedFilterForm, setLinkedFilterForm] = useState<{ fieldId?: string; formId?: string }>({});
  useEffect(() => {
    let cancelled = false;
    const fieldId = config.triggerCrossReferenceFieldId;
    if (mode !== 'linked' || !fieldId) {
      setLinkedFilterForm({});
      return;
    }
    void (async () => {
      const { data } = await supabase.from('form_fields').select('custom_config, field_type').eq('id', fieldId).maybeSingle();
      if (!cancelled) setLinkedFilterForm({
        fieldId,
        formId: data ? resolveCrossRefLinkedForm(data.custom_config, data.field_type).targetFormId : undefined,
      });
    })();
    return () => { cancelled = true; };
  }, [mode, config.triggerCrossReferenceFieldId]);

  const creator = nodes.find(n => n.id === config.triggerCreatedByNodeId);
  const creatorForms = [...new Set(nodes
    .filter(n => ['create_record', 'create_linked_record', 'create_combination_records'].includes(n.actionType || ''))
    .map(n => n.targetFormId).filter(Boolean))] as string[];
  const selectionFormId = mode === 'linked'
    ? (linkedFilterForm.fieldId === config.triggerCrossReferenceFieldId ? linkedFilterForm.formId : undefined)
      || config.triggerSelectionFormId || selectedWorkflow?.formId || ''
    : config.triggerSelectionFormId || creator?.targetFormId || selectedWorkflow?.formId
      || (creatorForms.length === 1 ? creatorForms[0] : '');
  const selectionFormName = catalog?.forms?.find((f: { id: string; name: string }) => f.id === selectionFormId)?.name;

  const set = (patch: Record<string, any>) => onChange({ ...config, triggerTarget: target, ...patch });

  useEffect(() => {
    if (target === 'workflow' && mode === 'matching' && !config.triggerTargetFormId && selectedWorkflow?.formId) {
      onChange({ ...config, triggerTarget: target, triggerTargetFormId: selectedWorkflow.formId });
    }
  }, [target, mode, config, selectedWorkflow?.formId, onChange]);
  const crossFields = currentFields.filter(f => /cross|reference|lookup|relation/i.test(f.field_type || ''));
  const creators = nodes.filter(n => n.type === 'action' && (
    ['create_record', 'create_linked_record', 'create_combination_records'].includes(n.actionType || '')
  ));
  const saved = catalog?.savedQueries?.find((q: any) => q.id === config.savedQueryId);
  const selectedSqlForm = catalog?.forms?.find((f: any) => f.id === sqlForm);

  useEffect(() => {
    if (!sqlForm && triggerFormId) setSqlForm(triggerFormId);
  }, [sqlForm, triggerFormId]);

  const template = (kind: 'select' | 'update' | 'insert') => {
    if (!selectedSqlForm) return;
    const name = quote(selectedSqlForm.name);
    const field = sqlFields[0] ? quote(sqlFields[0].label) : '"Field"';
    let sql = `SELECT * FROM ${name} LIMIT 100`;
    if (kind === 'update') {
      sql = `UPDATE FORM ${name}\nSET ${field} = 'New value'\nWHERE ${sqlForm === triggerFormId ? 'id = {{submission_id}}' : `${field} = 'Old value'`}`;
    } else if (kind === 'insert') {
      sql = `INSERT INTO ${name} (${field})\nVALUES ('Value')`;
    }
    set({ sqlQuery: sql });
  };

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!catalog && !error && <p className="text-sm text-muted-foreground">Loading available actions…</p>}
      <Choice label="What do you want to run?" value={target}
        onChange={v => set({ triggerTarget: v, triggerTargetName: '' })}
        options={[
          { value: 'workflow', label: 'Another workflow' },
          { value: 'data_feed', label: 'Data feed' },
          { value: 'integration', label: 'Integration' },
          { value: 'sql', label: 'SQL query' },
        ]} />

      {target === 'workflow' && (
        <>
          <Choice label="Workflow to trigger" value={config.targetWorkflowId || ''} placeholder="Select a workflow"
            options={(catalog?.workflows || []).filter((w: any) => w.id !== workflowId).map((w: any) => ({
              value: w.id, label: `${w.name}${w.status !== 'active' ? ` (${w.status})` : ''}`,
            }))}
            onChange={v => {
              const w = catalog?.workflows.find((x: any) => x.id === v);
              set({
                targetWorkflowId: v,
                triggerTargetName: w?.name || '',
                triggerTargetFormId: w?.formId || '',
                triggerFilter: { conditions: [], logic: '' },
                triggerSelectionFilter: undefined,
                triggerSelectionFormId: undefined,
                ...(w && !w.formId ? { triggerRecordMode: 'none' } : mode === 'none' && w?.formId ? { triggerRecordMode: 'current' } : {}),
              });
            }} />
          <Choice label="Run for" value={mode} onChange={v => set({
            triggerRecordMode: v,
            triggerSelectionFilter: undefined,
            triggerSelectionFormId: undefined,
            ...(v === 'matching' ? { triggerTargetFormId: selectedWorkflow?.formId || config.triggerTargetFormId || '' } : {}),
          })} options={[
            { value: 'current', label: 'Current record' },
            { value: 'linked', label: 'Linked records in a cross-reference field' },
            { value: 'created', label: 'Records created by this workflow' },
            { value: 'matching', label: 'Records matching filters' },
            { value: 'none', label: 'No record' },
          ]} />
          {mode === 'linked' && (
            <Choice label="Cross-reference field" value={config.triggerCrossReferenceFieldId || ''} placeholder="Select a field"
              onChange={v => set({ triggerCrossReferenceFieldId: v, triggerSelectionFilter: undefined, triggerSelectionFormId: undefined })}
              options={(crossFields.length ? crossFields : currentFields).map(f => ({ value: f.id, label: f.label }))} />
          )}
          {mode === 'created' && (
            <Choice label="Created by" value={config.triggerCreatedByNodeId || ''} placeholder="Any record creation action"
              onChange={v => set({ triggerCreatedByNodeId: v, triggerSelectionFilter: undefined, triggerSelectionFormId: undefined })}
              options={creators.map(n => ({ value: n.id, label: n.label }))} />
          )}
          {((mode === 'linked' && config.triggerCrossReferenceFieldId) || mode === 'created') && (
            <>
              {mode === 'created' && (
                <Choice label="Form for created record filters" value={selectionFormId} placeholder="Select a form"
                  options={(catalog?.forms || []).map((f: { id: string; name: string }) => ({ value: f.id, label: f.name }))}
                  onChange={v => set({ triggerSelectionFormId: v, triggerSelectionFilter: { conditions: [], logic: '' } })} />
              )}
              {mode === 'linked' && !selectionFormId && (
                <Choice label="Form for linked record filters" value={selectionFormId} placeholder="Select a form"
                  options={(catalog?.forms || []).map((f: { id: string; name: string }) => ({ value: f.id, label: f.name }))}
                  onChange={v => set({ triggerSelectionFormId: v, triggerSelectionFilter: { conditions: [], logic: '' } })} />
              )}
              {selectionFormId && (
                <LinkedRecordFilterConfig
                  key={`${mode}-${selectionFormId}`}
                  targetFormId={selectionFormId}
                  targetFormName={selectionFormName}
                  triggerFormId={triggerFormId}
                  value={config.triggerSelectionFilter}
                  onChange={triggerSelectionFilter => set({ triggerSelectionFilter, triggerSelectionFormId: selectionFormId })}
                  label={mode === 'linked' ? 'Filter Linked Records (Optional)' : 'Filter Created Records (Optional)'}
                  description={`Select records using fields from ${selectionFormName || 'the selected form'}. The workflow will run only for matching records.`}
                  emptyMessage={mode === 'linked'
                    ? 'No filters. The workflow will run for all linked records.'
                    : 'No filters. The workflow will run for all created records.'}
                />
              )}
            </>
          )}
          {mode === 'matching' && (
            <>
              <Choice label="Records form" value={config.triggerTargetFormId || ''} placeholder="Select a form"
                disabled={!!selectedWorkflow?.formId}
                onChange={v => set({ triggerTargetFormId: v, triggerFilter: { conditions: [], logic: '' } })}
                options={(catalog?.forms || []).map((f: any) => ({ value: f.id, label: f.name }))} />
              {(config.triggerTargetFormId || selectedWorkflow?.formId) ? (
                <LinkedRecordFilterConfig
                  key={config.triggerTargetFormId || selectedWorkflow?.formId}
                  targetFormId={config.triggerTargetFormId || selectedWorkflow?.formId}
                  targetFormName={catalog?.forms?.find((f: { id: string; name: string }) => f.id === (config.triggerTargetFormId || selectedWorkflow?.formId))?.name}
                  triggerFormId={triggerFormId}
                  value={config.triggerFilter}
                  onChange={triggerFilter => set({ triggerFilter })}
                  label="Filter Records (Optional)"
                  description="Select records using fields from this form. The workflow will run for each matching record."
                  emptyMessage="No filters. The workflow will run for all records in this form."
                />
              ) : (
                <WorkflowFilterEditor value={config.triggerFilter} fields={[]}
                  onChange={triggerFilter => set({ triggerFilter })} />
              )}
            </>
          )}
          <p className="text-xs text-muted-foreground">
            The selected workflow is added to the queue, and this workflow continues to its next node. Workflow loops are blocked.
          </p>
        </>
      )}

      {target === 'data_feed' && (
        <>
          <Choice label="Data feed" value={config.targetDataFeedId || ''} placeholder="Select a data feed"
            onChange={v => set({ targetDataFeedId: v, triggerTargetName: catalog?.dataFeeds.find((f: any) => f.id === v)?.name || '' })}
            options={(catalog?.dataFeeds || []).map((f: any) => ({ value: f.id, label: `${f.name}${f.is_active ? '' : ' (inactive)'}` }))} />
          {catalog && !catalog.dataFeeds.length && <p className="text-xs text-muted-foreground">This project has no data feeds.</p>}
          <p className="text-xs text-muted-foreground">The workflow waits for the data feed to finish before continuing.</p>
        </>
      )}

      {target === 'integration' && (
        <>
          <Choice label="Integration" value={config.targetIntegrationId || ''} placeholder="Select an integration"
            onChange={v => set({ targetIntegrationId: v, triggerTargetName: catalog?.integrations.find((f: any) => f.id === v)?.name || '' })}
            options={(catalog?.integrations || []).map((f: any) => ({ value: f.id, label: `${f.name}${f.status ? ` (${String(f.status).toLowerCase()})` : ''}` }))} />
          {catalog && !catalog.integrations.length && <p className="text-xs text-muted-foreground">No integrations are available for this project.</p>}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!config.integrationPassCurrentRecord}
              onChange={e => set({ integrationPassCurrentRecord: e.target.checked })} />
            Send the current record to the integration
          </label>
          <p className="text-xs text-muted-foreground">The workflow waits for the integration to finish before continuing.</p>
        </>
      )}

      {target === 'sql' && (
        <>
          {catalog && !catalog.admin && (
            <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">
              SQL actions require the workflow creator to be an organization or project administrator.
            </p>
          )}
          <Choice label="Query source" value={config.sqlMode || 'custom'}
            onChange={v => set({ sqlMode: v, triggerTargetName: v === 'saved' ? saved?.name || '' : '' })}
            options={[{ value: 'custom', label: 'Write a query' }, { value: 'saved', label: 'Saved SQL Builder query' }]} />
          {config.sqlMode === 'saved' ? (
            <>
              <Choice label="Saved query" value={config.savedQueryId || ''} placeholder="Select a saved query"
                onChange={v => set({ savedQueryId: v, triggerTargetName: catalog?.savedQueries.find((q: any) => q.id === v)?.name || '' })}
                options={(catalog?.savedQueries || []).map((q: any) => ({ value: q.id, label: q.name }))} />
              {saved && <pre className="whitespace-pre-wrap break-words rounded-md bg-muted p-2 text-xs">{saved.query}</pre>}
              {catalog && !catalog.savedQueries.length && <p className="text-xs text-muted-foreground">No saved queries are available.</p>}
            </>
          ) : (
            <>
              <Choice label="Build a query for form" value={sqlForm} placeholder="Select a form" onChange={setSqlForm}
                options={(catalog?.forms || []).map((f: any) => ({ value: f.id, label: f.name }))} />
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" disabled={!sqlForm} onClick={() => template('select')}>Select</Button>
                <Button type="button" size="sm" variant="outline" disabled={!sqlForm} onClick={() => template('update')}>Update</Button>
                <Button type="button" size="sm" variant="outline" disabled={!sqlForm} onClick={() => template('insert')}>Insert</Button>
              </div>
              <div className="space-y-1">
                <Label htmlFor="workflow-sql-query" className="text-xs">SQL query</Label>
                <Textarea id="workflow-sql-query" rows={7} className="font-mono text-xs" spellCheck={false}
                  value={config.sqlQuery || ''} onChange={e => set({ sqlQuery: e.target.value })}
                  placeholder={'SELECT * FROM "Form name" WHERE id = {{submission_id}}'} />
              </div>
              <Choice label="Insert a value from the current record" value="" placeholder="Choose a parameter"
                onChange={v => { if (v) set({ sqlQuery: `${config.sqlQuery || ''}${v}` }); }}
                options={[
                  { value: '{{submission_id}}', label: 'Current record internal ID' },
                  { value: '{{submission_ref_id}}', label: 'Current record ID' },
                  { value: '{{form_id}}', label: 'Current form ID' },
                  ...currentFields.map(f => ({ value: `{{field:${f.id}}}`, label: f.label })),
                ]} />
            </>
          )}
          <div className="rounded-md bg-muted/50 p-2 text-xs text-muted-foreground space-y-1">
            <p>Queries run on forms in this project. Use SELECT, INSERT INTO, or UPDATE FORM with a WHERE condition.</p>
            <p>Put form and field names in double quotes. Use parameters such as <code>{'{{submission_id}}'}</code> to refer to the current record.</p>
          </div>
        </>
      )}
    </div>
  );
}
