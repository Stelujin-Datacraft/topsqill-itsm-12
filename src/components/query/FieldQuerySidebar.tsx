import { memo, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Copy, Crosshair, Database, GitMerge, Link2, Plus, Search, Settings, Table } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { useSavedQueries } from '@/hooks/useSavedQueries';
import type { FieldDefinition, FormDefinition } from '@/services/schemaCache';
import type { SavedQuery } from '@/types/queries';
import {
  currentRef, fieldRef, isQueryInScope, linkedRecordsQuery, linkedRef, queryableFields,
  type FieldQueryScope, type QueryScopeCrossRef,
} from '@/lib/field-query-scope';
import { SavedQueriesSection } from './SavedQueriesSection';
import { FieldTypeIcon } from '@/components/FieldTypeLabel';
import { ExpandableFieldRow } from './FieldValuePicker';

interface FieldQuerySidebarProps {
  scope: FieldQueryScope;
  loading?: boolean;
  onInsertText: (text: string) => void;
  onSelectQuery: (query: string, saved?: SavedQuery) => void;
  onAddField: (formId: string, fieldId: string, via?: QueryScopeCrossRef) => void;
  onJoin: (ref: QueryScopeCrossRef) => void;
  onAddCondition: (formId: string, fieldId: string, condition: string) => void;
}

function IconAction({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="h-6 w-6 p-0 opacity-70 hover:opacity-100 hover:bg-primary/10"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      title={title}
      aria-label={title}
    >
      {children}
    </Button>
  );
}

function Section({ title, icon, count, children, defaultOpen = true, scroll = false }: {
  title: string; icon: ReactNode; count: number; children: ReactNode; defaultOpen?: boolean; scroll?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="w-full">
        <div className="flex items-center gap-2 p-2 rounded-md hover:bg-muted/50 border border-border">
          {open ? <ChevronDown className="h-4 w-4 text-module-overview" /> : <ChevronRight className="h-4 w-4 text-module-overview" />}
          {icon}
          <span className="font-medium text-sm truncate">{title}</span>
          <span className="ml-auto text-xs text-muted-foreground">({count})</span>
        </div>
      </CollapsibleTrigger>
      <CollapsibleContent className={`mt-1 space-y-0.5 ${scroll ? 'max-h-[38vh] overflow-y-auto' : ''}`}>{children}</CollapsibleContent>
    </Collapsible>
  );
}

function Row({ icon, label, type, children, lead }: { icon: ReactNode; label: string; type?: string; children: ReactNode; lead?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-1 px-2 py-1.5 rounded-md hover:bg-muted/30">
      <div className="flex items-center gap-2 flex-1 min-w-0" title={label}>
        {lead}
        {icon}
        <span data-field-label className="text-xs truncate">{label}</span>
        {type && <Badge variant="secondary" className="text-[10px] px-1 py-0 flex-shrink-0">{type}</Badge>}
      </div>
      <div className="flex gap-0.5 flex-shrink-0">{children}</div>
    </div>
  );
}

export const FieldQuerySidebar = memo(function FieldQuerySidebar({
  scope, loading, onInsertText, onSelectQuery, onAddField, onJoin, onAddCondition,
}: FieldQuerySidebarProps) {
  const { savedQueries, isLoading, deleteQuery } = useSavedQueries();
  const [search, setSearch] = useState('');
  const [openForms, setOpenForms] = useState<Set<string>>(new Set());
  const scopedSaved = useMemo(() => savedQueries.filter(q => isQueryInScope(q.query, scope)), [savedQueries, scope]);
  const term = search.trim().toLowerCase();
  const matches = (label: string) => !term || label.toLowerCase().includes(term);
  const copy = (text: string) => { navigator.clipboard?.writeText(text); };

  const toggle = (id: string) => setOpenForms(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const systemRows = (form: FormDefinition) => Object.values(form.systemColumns).filter(c => matches(c.label)).map(col => (
    <Row key={col.id} icon={<Settings className="h-3 w-3 text-module-overview flex-shrink-0" />} label={col.label} type={col.type}>
      <IconAction title={`Copy ${col.label}`} onClick={() => copy(col.id)}><Copy className="h-3 w-3 text-module-relationship" /></IconAction>
      <IconAction title={`Insert ${col.label}`} onClick={() => onInsertText(col.id)}><Plus className="h-3 w-3 text-module-forms" /></IconAction>
    </Row>
  ));

  const fieldRow = (form: FormDefinition, field: FieldDefinition, via?: QueryScopeCrossRef) => (
    <ExpandableFieldRow
      key={field.id}
      field={field}
      onInsert={onInsertText}
      onAddCondition={(condition) => onAddCondition(form.id, field.id, condition)}
    >
      {(toggle) => (
        <Row lead={toggle} icon={<FieldTypeIcon type={field.type} className="h-3 w-3" />} label={field.label} type={field.type}>
          {!via && (
            <IconAction title={`Insert this record's ${field.label}`} onClick={() => onInsertText(currentRef(field.id))}>
              <Crosshair className="h-3 w-3 text-module-workflows" />
            </IconAction>
          )}
          <IconAction title={`Insert ${field.label}`} onClick={() => onInsertText(fieldRef(field.id))}>
            <Plus className="h-3 w-3 text-module-forms" />
          </IconAction>
          <IconAction title={`Add ${field.label} to SELECT`} onClick={() => onAddField(form.id, field.id, via)}>
            <Database className="h-3 w-3 text-module-query" />
          </IconAction>
        </Row>
      )}
    </ExpandableFieldRow>
  );

  const currentFields = scope.fields.filter(f => matches(f.label));
  const crossRefs = scope.crossRefs.filter(r => matches(r.field.label) || matches(r.linkedForm?.name || ''));

  return (
    <div className="w-full h-full border-r border-border bg-muted/10 flex flex-col" data-testid="field-query-sidebar">
      <div className="p-3 border-b border-border space-y-2">
        <h2 className="font-semibold text-sm flex items-center">
          <Database className="h-4 w-4 mr-2 text-module-query" />
          Query Explorer
        </h2>
        <div className="relative">
          <Search className="h-3.5 w-3.5 absolute left-2 top-2.5 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search fields..." className="h-8 pl-7 text-xs" />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        <SavedQueriesSection
          savedQueries={scopedSaved}
          isLoading={isLoading}
          onSelectQuery={(q) => onSelectQuery(q.query, q)}
          onDeleteQuery={deleteQuery}
        />

        <Section title={`Current Form: ${scope.currentForm.name}`} icon={<Table className="h-4 w-4 text-module-reports flex-shrink-0" />} count={scope.fields.length} scroll>
          <Row icon={<Table className="h-3 w-3 text-module-reports flex-shrink-0" />} label={scope.currentForm.name} type="form">
            <IconAction title="Copy form ID" onClick={() => copy(scope.currentForm.id)}><Copy className="h-3 w-3 text-module-relationship" /></IconAction>
            <IconAction title="Insert form ID" onClick={() => onInsertText(`"${scope.currentForm.id}"`)}><Plus className="h-3 w-3 text-module-forms" /></IconAction>
          </Row>
          {systemRows(scope.currentForm)}
          {currentFields.map(f => fieldRow(scope.currentForm, f))}
        </Section>

        <Section title="Cross-References" icon={<Link2 className="h-4 w-4 text-module-relationship flex-shrink-0" />} count={scope.crossRefs.length}>
          {scope.crossRefs.length === 0 && (
            <p className="px-2 py-2 text-xs text-muted-foreground">This form has no cross-reference fields.</p>
          )}
          {crossRefs.map(ref => (
            <div key={ref.field.id} className="rounded-md border border-border/60 p-2 space-y-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <FieldTypeIcon type={ref.field.type} className="h-3 w-3" />
                <span className="text-xs font-medium truncate" title={ref.field.label}>{ref.field.label}</span>
                <span className="ml-auto flex gap-0.5">
                  <IconAction title={`Insert ${ref.field.label}`} onClick={() => onInsertText(fieldRef(ref.field.id))}>
                    <Plus className="h-3 w-3 text-module-forms" />
                  </IconAction>
                  {ref.linkedForm && (
                    <IconAction title={`Insert linked-records filter for ${ref.field.label}`} onClick={() => onInsertText(linkedRef(ref.field.id))}>
                      <Crosshair className="h-3 w-3 text-module-workflows" />
                    </IconAction>
                  )}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {ref.linkedForm ? `Links to ${ref.linkedForm.name}` : loading ? 'Loading linked form...' : 'No linked form configured'}
              </p>
              {ref.linkedForm && (
                <div className="flex flex-wrap gap-1">
                  <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]"
                    onClick={() => onSelectQuery(linkedRecordsQuery(ref))}>
                    <Database className="h-3 w-3 mr-1 text-module-query" />Linked records
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]"
                    onClick={() => onJoin(ref)}>
                    <GitMerge className="h-3 w-3 mr-1 text-module-relationship" />Join
                  </Button>
                </div>
              )}
            </div>
          ))}
        </Section>

        <Section title="Linked Forms" icon={<Table className="h-4 w-4 text-module-reports flex-shrink-0" />} count={scope.linkedForms.length}>
          {scope.linkedForms.length === 0 && (
            <p className="px-2 py-2 text-xs text-muted-foreground">
              {loading ? 'Loading linked forms...' : 'Forms linked through cross-references appear here.'}
            </p>
          )}
          {scope.linkedForms.map(form => {
            const via = scope.crossRefs.find(r => r.linkedForm?.id === form.id);
            const fields = queryableFields(form).filter(f => matches(f.label) || matches(form.name));
            if (term && !fields.length) return null;
            const open = !!term || openForms.has(form.id);
            return (
              <Collapsible key={form.id} open={open} onOpenChange={() => toggle(form.id)}>
                <div className="flex items-center justify-between gap-1 px-2 py-1.5 rounded-md hover:bg-muted/50">
                  <button type="button" className="flex items-center gap-2 flex-1 min-w-0 text-left" onClick={() => toggle(form.id)}>
                    {open ? <ChevronDown className="h-4 w-4 text-module-overview flex-shrink-0" /> : <ChevronRight className="h-4 w-4 text-module-overview flex-shrink-0" />}
                    <Table className="h-3.5 w-3.5 text-module-reports flex-shrink-0" />
                    <span className="text-sm font-medium truncate">{form.name}</span>
                  </button>
                  <IconAction title={`Insert ${form.name} ID`} onClick={() => onInsertText(`"${form.id}"`)}>
                    <Plus className="h-3 w-3 text-module-forms" />
                  </IconAction>
                </div>
                <CollapsibleContent className="ml-3">
                  {systemRows(form)}
                  {fields.map(f => fieldRow(form, f, via))}
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </Section>
      </div>
    </div>
  );
});
