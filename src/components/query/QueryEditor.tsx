import React, { useState, useEffect, useCallback, useRef, forwardRef, useImperativeHandle, memo, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable';
import { parseUserQuery, ParseResult } from '@/services/sqlParser';
import { Loader2, Play, Copy, Check, Save, ChevronDown, ChevronUp, Wand2, Keyboard, Sparkles } from 'lucide-react';

// No single iconClass - each icon gets its own color for visual distinction
import { formatSQL } from '@/utils/queryFormatter';
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog';
import { useToast } from '@/hooks/use-toast';
import { AIFormulaBuilder } from '@/components/ai/AIFormulaBuilder';
import { namedSql } from '@/lib/field-query-autocomplete';
import { queryNameEditor } from '@/lib/query-name-editor';
import { readableMessage, readableQuery, resolveQueryNames, type QueryNameCatalog } from '@/lib/query-names';
import { crossRefJoin, currentRef, fieldRef, linkedRecordsQuery, queryableFields, type FieldQueryScope } from '@/lib/field-query-scope';

// Import CodeMirror editor
import CodeMirror from '@uiw/react-codemirror';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView } from '@codemirror/view';

interface QueryEditorProps {
  onExecute: (sql: string) => void;
  isExecuting: boolean;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  /** When set, suggestions and examples are limited to this form and its cross-referenced forms. */
  scope?: FieldQueryScope;
  catalog: QueryNameCatalog;
}

export interface QueryEditorRef {
  insertAtCursor: (text: string) => void;
}

// Wrap with memo to prevent unnecessary re-renders when parent state changes
export const QueryEditor = memo(forwardRef<QueryEditorRef, QueryEditorProps>(({ 
  onExecute, 
  isExecuting,
  value,
  onChange,
  onSave,
  scope,
  catalog
}, ref) => {
  const editorViewRef = useRef<EditorView | null>(null);
  const [parseResult, setParseResult] = useState<ParseResult>({
    errors: []
  });
  // CRITICAL FIX: Use ref for parseResult to avoid cascading re-renders
  const parseResultRef = useRef(parseResult);
  parseResultRef.current = parseResult;
  
  const [isValidating, setIsValidating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [showIds, setShowIds] = useState(false);
  const { toast } = useToast();

  // Expose insertAtCursor method via ref
  useImperativeHandle(ref, () => ({
    insertAtCursor: (text: string) => {
      if (editorViewRef.current) {
        const view = editorViewRef.current;
        const { from } = view.state.selection.main;
        view.dispatch({
          changes: { from, insert: text },
          selection: { anchor: from + text.length }
        });
      } else {
        // Fallback if editor view not available
        onChange(value + text);
      }
    }
  }));

  const validateQuery = useCallback((input: string) => {
    if (!input.trim()) {
      setParseResult({
        errors: []
      });
      return;
    }

    setIsValidating(true);
    try {
      const result = parseUserQuery(resolveQueryNames(input, catalog));
      setParseResult(result);
    } catch (error) {
      console.error('Validation error:', error);
      setParseResult({
        errors: ['Validation failed: ' + (error instanceof Error ? error.message : 'Unknown error')]
      });
    } finally {
      setIsValidating(false);
    }
  }, [catalog]);

  // CRITICAL FIX: Skip validation while executing to prevent re-render cascade
  // This stops the freeze when Execute button is clicked
  useEffect(() => {
    // Don't re-validate while a query is executing
    if (isExecuting) return;
    
    const timeoutId = setTimeout(() => {
      validateQuery(value);
    }, 500);

    return () => clearTimeout(timeoutId);
  }, [value, validateQuery, isExecuting]);

  // CRITICAL FIX: Use ref for parseResult to avoid dependency chain that causes re-renders
  // This prevents handleExecute -> handleKeyDown -> useEffect cascade
  const handleExecute = useCallback(() => {
    const currentParseResult = parseResultRef.current;
    const isValid = currentParseResult.sql && currentParseResult.errors.length === 0;
    if (!isValid || isExecuting) return;
    onExecute(currentParseResult.sql!);
  }, [isExecuting, onExecute]); // Removed parseResult dependency!

  const handleCopy = useCallback(async () => {
    try {
      const stored = resolveQueryNames(value, catalog);
      const readable = readableQuery(stored, catalog);
      await navigator.clipboard.writeText(!showIds && resolveQueryNames(readable, catalog) === stored ? readable : stored);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy text: ', err);
    }
  }, [value, catalog, showIds]);

  const handleFormat = useCallback(() => {
    try {
      const formatted = formatSQL(resolveQueryNames(value, catalog));
      onChange(formatted);
      toast({
        title: "Query formatted",
        description: "Your SQL query has been formatted"
      });
    } catch (error) {
      toast({
        title: "Format failed",
        description: "Could not format the query",
        variant: "destructive"
      });
    }
  }, [value, onChange, toast, catalog]);

  // PERFORMANCE FIX: Memoize keyboard handler to prevent constant listener churn
  // Cross-platform: support both Ctrl (Windows/Linux) and Cmd/Meta (Mac)
  const handleKeyDown = useCallback((event: KeyboardEvent) => {
    const mod = event.ctrlKey || event.metaKey;
    if (!mod) return;

    // Mod+Enter: Execute
    if (event.key === 'Enter') {
      event.preventDefault();
      handleExecute();
    }
    // Mod+S: Save
    else if (event.key === 's' || event.key === 'S') {
      event.preventDefault();
      onSave();
    }
    // Mod+F: Format (avoid clashing with browser find on Cmd+F by allowing only when editor focused — keep behaviour consistent)
    else if (event.key === 'f' || event.key === 'F') {
      event.preventDefault();
      handleFormat();
    }
    // Mod+K: Clear
    else if (event.key === 'k' || event.key === 'K') {
      event.preventDefault();
      onChange('');
    }
    // Mod+/: Show shortcuts
    else if (event.key === '/' || event.key === '?') {
      event.preventDefault();
      setShortcutsOpen(true);
    }
  }, [handleExecute, handleFormat, onSave, onChange]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // PERFORMANCE FIX: Memoize CodeMirror extensions to prevent recreation on every render
  const editorExtensions = useMemo(() => [namedSql(catalog, scope), queryNameEditor(catalog, { showNames: !showIds }), EditorView.lineWrapping], [catalog, scope, showIds]);
  const allowedForms = useMemo(() => scope
    ? [scope.currentForm, ...scope.linkedForms.filter(f => f.id !== scope.currentForm.id)].map(form => ({
        id: form.id,
        name: form.name,
        fields: queryableFields(form).map(f => ({ id: f.id, label: f.label, type: f.type })),
      }))
    : undefined, [scope]);
  const scopedExamples = useMemo(() => {
    if (!scope) return [];
    const formId = scope.currentForm.id;
    const sample = scope.fields.find(f => f.type !== 'query-field') || scope.fields[0];
    const examples: Array<{ label: string; query: string }> = [
      { label: `All ${scope.currentForm.name} records`, query: `SELECT *\nFROM "${formId}"\nLIMIT 10` },
      { label: 'Only the open record', query: `SELECT *\nFROM "${formId}"\nWHERE submission_id = @submission_id` },
    ];
    if (sample) {
      examples.push({
        label: `Records with the same ${sample.label} as the open record`,
        query: `SELECT ${fieldRef(sample.id)}\nFROM "${formId}"\nWHERE ${fieldRef(sample.id)} = ${currentRef(sample.id)}`,
      });
    }
    for (const ref of scope.crossRefs) {
      if (!ref.linkedForm) continue;
      examples.push({ label: `Records linked through ${ref.field.label}`, query: linkedRecordsQuery(ref) });
      const linkedField = queryableFields(ref.linkedForm).find(f => f.type !== 'query-field');
      if (linkedField) {
        examples.push({
          label: `Join ${ref.linkedForm.name} through ${ref.field.label}`,
          query: `SELECT submission_id, linked.${fieldRef(linkedField.id)}\nFROM "${formId}"\n${crossRefJoin(ref).trim()}`,
        });
      }
    }
    return examples;
  }, [scope]);
  
  // PERFORMANCE FIX: Memoize onCreateEditor callback
  const handleEditorCreate = useCallback((view: EditorView) => {
    editorViewRef.current = view;
  }, []);

  // PERFORMANCE FIX: Memoize basicSetup and style objects to prevent recreation
  const editorBasicSetup = useMemo(() => ({
    lineNumbers: true,
    highlightActiveLine: true,
    searchKeymap: true,
    autocompletion: true,
    bracketMatching: true,
    closeBrackets: true,
    highlightSelectionMatches: true
  }), []);

  const editorStyle = useMemo(() => ({
    fontSize: '14px',
    fontFamily: 'Monaco, Menlo, "Ubuntu Mono", monospace',
    width: '100%',
    overflow: 'auto' as const
  }), []);

  const isValid = parseResult.sql && parseResult.errors.length === 0;

  return (
    <div className="h-full flex flex-col bg-background overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-border bg-muted/20 py-[9px]">
        <div className="flex items-center gap-2">
          <h3 className="text-lg font-semibold">SQL Query</h3>
          {isValidating && <Loader2 className="h-4 w-4 animate-spin" />}
          {!isValidating && isValid && (
            <div className="w-2 h-2 bg-green-500 rounded-full" title="Query is valid" />
          )}
          {!isValidating && parseResult.errors.length > 0 && (
            <div className="w-2 h-2 bg-red-500 rounded-full" title="Query has errors" />
          )}
        </div>
        <div className="flex items-center gap-2">
          <AIFormulaBuilder
            onApply={(result) => {
              if (result.query) {
                onChange(result.query);
              }
            }}
            formulaType="sql_query"
            allowedForms={allowedForms}
            buttonLabel="AI Query"
            buttonSize="sm"
          />
          
          <Button
            onClick={() => setShowIds(v => !v)}
            size="sm"
            variant="outline"
            aria-pressed={showIds}
            title={showIds ? 'Show form, field, and value names' : 'Show the IDs stored behind the names'}
          >
            {showIds ? 'Show names' : 'Show IDs'}
          </Button>

          <Button 
            onClick={handleFormat}
            size="sm"
            variant="outline"
            disabled={!value}
            title="Format SQL (Ctrl+F)"
          >
            <Wand2 className="h-4 w-4 text-module-forms" />
          </Button>
          
          <Button onClick={handleCopy} variant="outline" size="sm" className="gap-2" title="Copy to clipboard">
            {copied ? <Check className="h-4 w-4 text-foreground" /> : <Copy className="h-4 w-4 text-module-relationship" />}
            {copied ? 'Copied!' : 'Copy'}
          </Button>
          
          <Button
            onClick={onSave}
            variant="outline"
            size="sm"
            className="gap-2"
            disabled={!value.trim()}
            title="Save query (Ctrl+S)"
          >
            <Save className="h-4 w-4 text-module-workflows" />
            Save
          </Button>
          
          <Button 
            onClick={() => setShortcutsOpen(true)}
            size="sm"
            variant="ghost"
            title="Keyboard shortcuts (Ctrl+?)"
          >
            <Keyboard className="h-4 w-4 text-module-reports" />
          </Button>
          
          <Button onClick={handleExecute} disabled={!isValid || isExecuting} size="sm" className="gap-2">
            {isExecuting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}

            Execute
          </Button>
        </div>
      </div>

      {/* Resizable Panels for Editor and Bottom Content */}
      <ResizablePanelGroup direction="vertical" className="flex-1">
        {/* Editor Panel */}
        <ResizablePanel defaultSize={60} minSize={30}>
          <div className="h-full overflow-hidden border border-border rounded-md m-4">
            <CodeMirror 
              value={value} 
              height="100%" 
              extensions={editorExtensions}
              onChange={onChange}
              onCreateEditor={handleEditorCreate}
              basicSetup={editorBasicSetup}
              theme="light"
              style={editorStyle}
            />
          </div>
        </ResizablePanel>

        {/* Resizable Handle */}
        <ResizableHandle withHandle />

        {/* Bottom Content Panel */}
        <ResizablePanel defaultSize={40} minSize={20}>
          <div className="h-full overflow-y-auto flex flex-col">
            {/* Errors */}
            {parseResult.errors.length > 0 && (
              <div className="p-3 border-t border-border space-y-2">
                {parseResult.errors.map((error, index) => (
                  <Alert key={index} variant="destructive">
                    <AlertDescription className="text-sm">
                      <span className="font-medium">Parse Error:</span> {readableMessage(error, catalog)}
                    </AlertDescription>
                  </Alert>
                ))}
              </div>
            )}

            {/* Example Queries */}
            <Collapsible open={examplesOpen} onOpenChange={setExamplesOpen}>
              <div className="border-t border-border bg-muted/10">
                <CollapsibleTrigger className="w-full p-3 flex items-center justify-between hover:bg-muted/20 transition-colors">
                  <h4 className="text-sm font-medium text-muted-foreground">Example Queries</h4>
                  {examplesOpen ? <ChevronUp className="h-4 w-4 text-module-overview" /> : <ChevronDown className="h-4 w-4 text-module-overview" />}
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="p-3 pt-0 space-y-1 text-xs text-muted-foreground font-mono max-h-[400px] overflow-y-auto">
                    {scope && (
                      <div className="space-y-2 mb-3">
                        <div className="font-semibold mt-2">Queries for {scope.currentForm.name}:</div>
                        <div className="font-sans">CURRENT("field") reads a field on the open record. LINKED("cross-reference") keeps only the records linked to the open record.</div>
                        {scopedExamples.map(example => (
                          <button
                            key={example.label}
                            type="button"
                            className="block w-full text-left rounded border border-border p-2 hover:bg-muted/40"
                            onClick={() => onChange(example.query)}
                          >
                            <span className="block font-sans font-medium text-foreground">{example.label}</span>
                            <span className="block whitespace-pre-wrap break-all">{showIds ? example.query : readableQuery(example.query, catalog)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="font-semibold mt-2">SELECT queries - Basic:</div>
                    <div>SELECT FIELD("Field Name") FROM "Form Name"</div>
                    <div>SELECT FIELD("name-field"), FIELD("email-field") FROM "Form Name" WHERE FIELD("status") = 'active'</div>
                    <div>SELECT FIELD("price") FROM "Form Name" ORDER BY FIELD("price") DESC LIMIT 10</div>
                    <div>SELECT DISTINCT FIELD("category") FROM "Form Name"</div>
                    
                    <div className="font-semibold mt-2">Aggregate Functions:</div>
                    <div>SELECT COUNT(FIELD("Field Name")) FROM "Form Name"</div>
                    <div>SELECT SUM(FIELD("amount")), AVG(FIELD("rating")) FROM "Form Name"</div>
                    <div>SELECT MIN(FIELD("price")), MAX(FIELD("price")) FROM "Form Name"</div>
                    <div>SELECT FIELD("category"), COUNT(FIELD("id")) FROM "Form Name" GROUP BY FIELD("category")</div>
                    <div>SELECT FIELD("status"), AVG(FIELD("score")) FROM "Form Name" GROUP BY FIELD("status") HAVING AVG(FIELD("score")) &gt; 70</div>
                    
                    <div className="font-semibold mt-2">String Functions:</div>
                    <div>SELECT UPPER(FIELD("name")) FROM "Form Name"</div>
                    <div>SELECT CONCAT(FIELD("first-name"), ' ', FIELD("last-name")) AS full_name FROM "Form Name"</div>
                    <div>SELECT LENGTH(FIELD("description")), TRIM(FIELD("title")) FROM "Form Name"</div>
                    <div>SELECT SUBSTRING(FIELD("code"), 1, 5) AS short_code FROM "Form Name"</div>
                    <div>SELECT REPLACE(FIELD("text"), 'old', 'new') FROM "Form Name"</div>
                    <div>SELECT LEFT(FIELD("email"), 3), RIGHT(FIELD("phone"), 4) FROM "Form Name"</div>
                    
                    <div className="font-semibold mt-2">Math Functions:</div>
                    <div>SELECT ROUND(FIELD("price"), 2), ABS(FIELD("balance")) FROM "Form Name"</div>
                    <div>SELECT CEIL(FIELD("value")), FLOOR(FIELD("amount")) FROM "Form Name"</div>
                    <div>SELECT MOD(FIELD("quantity"), 10) FROM "Form Name"</div>
                    <div>SELECT SQRT(FIELD("area")), POWER(FIELD("base"), 2) FROM "Form Name"</div>
                    
                    <div className="font-semibold mt-2">Date Functions:</div>
                    <div>SELECT NOW(), FIELD("created-date") FROM "Form Name"</div>
                    <div>SELECT YEAR(FIELD("date")), MONTH(FIELD("date")), DAY(FIELD("date")) FROM "Form Name"</div>
                    <div>SELECT DATEDIFF(NOW(), FIELD("start-date")) AS days_elapsed FROM "Form Name"</div>
                    
                    <div className="font-semibold mt-2">Conditional Functions:</div>
                    <div>SELECT IF(FIELD("score") &gt; 70, 'Pass', 'Fail') AS result FROM "Form Name"</div>
                    <div>SELECT COALESCE(FIELD("nickname"), FIELD("full-name"), 'Anonymous') AS display_name FROM "Form Name"</div>
                    <div>SELECT IFNULL(FIELD("middle-name"), 'N/A') AS middle FROM "Form Name"</div>
                    <div>SELECT CASE WHEN FIELD("score") &gt;= 90 THEN 'A' WHEN FIELD("score") &gt;= 80 THEN 'B' WHEN FIELD("score") &gt;= 70 THEN 'C' ELSE 'F' END AS grade FROM "Form Name"</div>
                    
                    <div className="font-semibold mt-2">Advanced WHERE Operators:</div>
                    <div>SELECT * FROM "Form Name" WHERE FIELD("status") IN ('active', 'pending', 'approved')</div>
                    <div>SELECT * FROM "Form Name" WHERE FIELD("age") BETWEEN 18 AND 65</div>
                    <div>SELECT * FROM "Form Name" WHERE FIELD("email") IS NOT NULL</div>
                    <div>SELECT * FROM "Form Name" WHERE FIELD("deleted-at") IS NULL</div>
                    <div>SELECT * FROM "Form Name" WHERE FIELD("name") LIKE '%John%'</div>
                    <div>SELECT * FROM "Form Name" WHERE FIELD("category") NOT IN ('archived', 'deleted')</div>
                    <div>SELECT * FROM "Form Name" WHERE NOT (FIELD("status") = 'inactive')</div>
                    <div>SELECT * FROM "Form Name" WHERE FIELD("name") NOT LIKE '%test%'</div>
                    
                    <div className="font-semibold mt-2">Dropdown, User, and Group Values:</div>
                    <div>SELECT * FROM "Form Name" WHERE FIELD("status") = OPTION("status", "Active")</div>
                    <div>SELECT * FROM "Form Name" WHERE FIELD("status") IN (OPTION("status", "Active"), OPTION("status", "Pending"))</div>
                    <div>SELECT * FROM "Form Name" WHERE FIELD("access") IN (USER("User Name"), GROUP("Group Name"))</div>

                    <div className="font-semibold mt-2">UPDATE from Linked Records:</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Count") = (SELECT COUNT(*) FROM "Linked Form" WHERE LINKED("Cross-reference")) WHERE submission_id = @submission_id</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Status") = CASE WHEN EXISTS (SELECT * FROM "Linked Form" WHERE LINKED("Cross-reference")) AND NOT EXISTS (SELECT * FROM "Linked Form" WHERE LINKED("Cross-reference") AND FIELD("Status") != 'Approved') THEN 'Approved' ELSE 'Pending' END WHERE submission_id = @submission_id</div>

                    <div className="font-semibold mt-2">Dates and Multiple Values in Calculations:</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Days Left") = DATEDIFF(FIELD("Due Date"), TODAY()) WHERE submission_id = @submission_id</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Status") = CASE WHEN DATEDIFF(FIELD("Due Date"), TODAY()) &lt; 0 THEN 'Overdue' ELSE 'On Track' END WHERE submission_id = @submission_id</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Tags") = ARRAY('Urgent', 'Review') WHERE submission_id = @submission_id</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Access") = ARRAY(USER("User Name"), GROUP("Group Name")) WHERE submission_id = @submission_id</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Tags") = ARRAY_APPEND(FIELD("Tags"), 'Reviewed') WHERE submission_id = @submission_id</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Tags") = ARRAY_REMOVE(FIELD("Tags"), 'Urgent') WHERE submission_id = @submission_id</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Owners") = (SELECT ARRAY_AGG(FIELD("Owner")) FROM "Linked Form" WHERE LINKED("Cross-reference")) WHERE submission_id = @submission_id</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Summary") = (SELECT STRING_AGG(FIELD("Name"), ', ') FROM "Linked Form" WHERE LINKED("Cross-reference")) WHERE submission_id = @submission_id</div>

                    <div className="font-semibold mt-2">System Columns:</div>
                    <div>SELECT submission_id, submitted_by, submitted_at, FIELD("response") FROM "Form Name"</div>
                    
                    <div className="font-semibold mt-2">UPDATE queries - Single Record:</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("Field Name") = 'new-value' WHERE submission_id = "submission-uuid"</div>
                    
                    <div className="font-semibold mt-2">UPDATE queries - Bulk Update:</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("status") = 'approved' WHERE FIELD("status") = 'pending'</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("target") = FIELD("source") WHERE FIELD("category") = 'active'</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("discount") = '10%' WHERE FIELD("price") &gt; "100"</div>
                    
                    <div className="font-semibold mt-2">UPDATE with Functions:</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("name") = UPPER(FIELD("name")) WHERE FIELD("type") = 'company'</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("full-name") = CONCAT(FIELD("first"), ' ', FIELD("last")) WHERE submission_id = "uuid"</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("code") = LEFT(FIELD("original-code"), 5) WHERE FIELD("status") = 'active'</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("price") = ROUND(FIELD("price"), 2) WHERE FIELD("category") = 'products'</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("updated-at") = NOW() WHERE FIELD("modified") = 'true'</div>
                    
                    <div className="font-semibold mt-2">UPDATE with Arithmetic:</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("price") = FIELD("price") * 1.1 WHERE FIELD("category") = 'premium'</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("quantity") = FIELD("quantity") + 10 WHERE FIELD("stock-low") = 'true'</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("discount") = FIELD("price") * 0.2 WHERE FIELD("member") = 'vip'</div>
                    
                    <div className="font-semibold mt-2">UPDATE with CASE WHEN:</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("grade") = CASE WHEN FIELD("score") &gt;= 90 THEN 'A' WHEN FIELD("score") &gt;= 80 THEN 'B' ELSE 'C' END WHERE submission_id = "uuid"</div>
                    <div>UPDATE FORM "Form Name" SET FIELD("status") = CASE WHEN FIELD("paid") = 'true' THEN 'active' ELSE 'inactive' END WHERE FIELD("user-type") = 'customer'</div>
                    
                    {!scope && (<>
                    <div className="font-semibold mt-2">Internal Database Queries - Users:</div>
                    <div>SELECT * FROM user_profiles WHERE organization_id = 'org-uuid'</div>
                    <div>SELECT COUNT(*) FROM user_profiles WHERE organization_id = 'org-uuid'</div>
                    <div>SELECT id, email, first_name, last_name, role FROM user_profiles WHERE id = 'user-uuid'</div>
                    <div>SELECT * FROM user_profiles WHERE role = 'admin' AND organization_id = 'org-uuid'</div>
                    
                    <div className="font-semibold mt-2">Internal Database Queries - Projects:</div>
                    <div>SELECT * FROM projects WHERE organization_id = 'org-uuid'</div>
                    <div>SELECT COUNT(*) FROM projects WHERE organization_id = 'org-uuid'</div>
                    <div>SELECT name, description, status, created_at FROM projects WHERE id = 'project-uuid'</div>
                    <div>SELECT * FROM projects WHERE created_by = 'user-uuid'</div>
                    
                    <div className="font-semibold mt-2">Internal Database Queries - Forms:</div>
                    <div>SELECT * FROM forms WHERE organization_id = 'org-uuid'</div>
                    <div>SELECT COUNT(*) FROM forms WHERE organization_id = 'org-uuid'</div>
                    <div>SELECT * FROM forms WHERE project_id = 'project-uuid'</div>
                    <div>SELECT name, status, reference_id FROM forms WHERE id = 'form-uuid'</div>
                    <div>SELECT COUNT(*) FROM forms WHERE project_id = 'project-uuid' AND status = 'published'</div>
                    
                    <div className="font-semibold mt-2">Internal Database Queries - Form Fields:</div>
                    <div>SELECT * FROM form_fields WHERE form_id = 'form-uuid'</div>
                    <div>SELECT COUNT(*) FROM form_fields WHERE form_id = 'form-uuid'</div>
                    <div>SELECT label, field_type, required FROM form_fields WHERE form_id = 'form-uuid' ORDER BY field_order</div>
                    <div>SELECT * FROM form_fields WHERE form_id = 'form-uuid' AND is_enabled = true</div>
                    
                    <div className="font-semibold mt-2">Internal Database Queries - Submissions:</div>
                    <div>SELECT * FROM form_submissions WHERE form_id = 'form-uuid'</div>
                    <div>SELECT COUNT(*) FROM form_submissions WHERE form_id = 'form-uuid'</div>
                    <div>SELECT submission_ref_id, submitted_at, submitted_by, submission_data FROM form_submissions WHERE form_id = 'form-uuid'</div>
                    <div>SELECT * FROM form_submissions WHERE approval_status = 'pending'</div>
                    
                    <div className="font-semibold mt-2">Internal Database Queries - Workflows:</div>
                    <div>SELECT * FROM workflows WHERE organization_id = 'org-uuid'</div>
                    <div>SELECT COUNT(*) FROM workflows WHERE organization_id = 'org-uuid'</div>
                    <div>SELECT name, status, trigger_type FROM workflows WHERE project_id = 'project-uuid'</div>
                    
                    <div className="font-semibold mt-2">Internal Database Queries - Reports:</div>
                    <div>SELECT * FROM reports WHERE organization_id = 'org-uuid'</div>
                    <div>SELECT COUNT(*) FROM reports WHERE organization_id = 'org-uuid'</div>
                    <div>SELECT name, description, created_at FROM reports WHERE project_id = 'project-uuid'</div>
                    </>)}
                    
                  </div>
                </CollapsibleContent>
              </div>
            </Collapsible>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
      
      <KeyboardShortcutsDialog 
        open={shortcutsOpen} 
        onOpenChange={setShortcutsOpen} 
      />
    </div>
  );
}));
