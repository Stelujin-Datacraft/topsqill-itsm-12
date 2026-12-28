import { useState, useRef, useEffect, useMemo, lazy, Suspense } from 'react';
import { FieldConfiguration } from '../../hooks/useFieldConfiguration';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useSavedQueries } from '@/hooks/useSavedQueries';
import { useCurrentFormFields } from '@/hooks/useCurrentFormFields';
import { QueryTemplates } from '@/components/query/QueryTemplates';
import { schemaCache, type FormDefinition } from '@/services/schemaCache';
import { buildFieldQueryScope, currentRef, fieldRef, isQueryInScope, linkedRef, queryableFields } from '@/lib/field-query-scope';
import { scopedSql } from '@/lib/field-query-autocomplete';
import { FieldTypeIcon } from '@/components/FieldTypeLabel';
import CodeMirror from '@uiw/react-codemirror';
import { sql } from '@codemirror/lang-sql';
import { Database, FileText, Eye, RefreshCw, Plus, Code2, HelpCircle, BookOpen, BarChart3, Search, Check, ExternalLink } from 'lucide-react';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { EditorView } from '@codemirror/view';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const FieldQueryBuilderDialog = lazy(() =>
  import('@/components/query/FieldQueryBuilderDialog').then(m => ({ default: m.FieldQueryBuilderDialog })));

interface QueryFieldConfigProps {
  config: FieldConfiguration;
  onUpdate: (updates: Partial<FieldConfiguration>) => void;
  errors: Record<string, string>;
}

export function QueryFieldConfig({ config, onUpdate, errors }: QueryFieldConfigProps) {
  const customConfig = config.customConfig || {};
  const { savedQueries, isLoading: savedQueriesLoading } = useSavedQueries();
  const { formFieldOptions, currentForm } = useCurrentFormFields();
  const [selectedFieldForInsert, setSelectedFieldForInsert] = useState<string>('');
  const [fieldSearchOpen, setFieldSearchOpen] = useState(false);
  const editorViewRef = useRef<EditorView | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [schemaForms, setSchemaForms] = useState<Record<string, FormDefinition>>({});
  const [schemaLoading, setSchemaLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    schemaCache.getCache()
      .then(cache => { if (!cancelled) setSchemaForms(cache.forms); })
      .finally(() => { if (!cancelled) setSchemaLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const scope = useMemo(() => {
    if (!currentForm?.id) return null;
    const order = new Map<string, number>();
    [...(currentForm.pages || [])].sort((a, b) => a.order - b.order)
      .forEach(page => (page.fields || []).forEach(id => order.set(id, order.size)));
    const rank = (id: string) => order.get(id) ?? Number.MAX_SAFE_INTEGER;
    const fields = [...(currentForm.fields || [])].sort((a, b) => rank(a.id) - rank(b.id));
    return buildFieldQueryScope({ id: currentForm.id, name: currentForm.name || 'Current form', fields }, schemaForms);
  }, [currentForm?.id, currentForm?.name, currentForm?.fields, currentForm?.pages, schemaForms]);

  const editorExtensions = useMemo(() => [scope ? scopedSql(scope) : sql(), EditorView.lineWrapping], [scope]);

  const scopedSavedQueries = useMemo(() => scope
    ? savedQueries.filter(q => q.id === customConfig.savedQueryId || isQueryInScope(q.query, scope))
    : savedQueries, [savedQueries, scope, customConfig.savedQueryId]);

  const helperGroups = useMemo(() => {
    if (!scope) return [{ heading: 'Fields', items: formFieldOptions.map(f => ({ value: f.value, label: f.label, insert: fieldRef(f.value), type: f.type as string | undefined })) }];
    return [
      {
        heading: `${scope.currentForm.name} fields`,
        items: scope.fields.map(f => ({ value: f.id, label: f.label, insert: fieldRef(f.id), type: f.type })),
      },
      {
        heading: 'Value on the open record',
        items: scope.fields.map(f => ({ value: `current:${f.id}`, label: `${f.label} (this record)`, insert: currentRef(f.id), type: f.type })),
      },
      {
        heading: 'Cross-references',
        items: scope.crossRefs.flatMap(ref => [
          { value: ref.field.id, label: ref.field.label, insert: fieldRef(ref.field.id), type: ref.field.type },
          ...(ref.linkedForm ? [{ value: `linked:${ref.field.id}`, label: `${ref.field.label} (linked records filter)`, insert: linkedRef(ref.field.id), type: ref.field.type }] : []),
        ]),
      },
      ...scope.linkedForms.filter(form => form.id !== scope.currentForm.id).map(form => ({
        heading: `Linked form: ${form.name}`,
        items: [
          { value: `form:${form.id}`, label: `${form.name} (form ID)`, insert: `"${form.id}"`, type: undefined as string | undefined },
          ...queryableFields(form).map(f => ({ value: f.id, label: `${form.name}: ${f.label}`, insert: fieldRef(f.id), type: f.type })),
        ],
      })),
    ].filter(g => g.items.length);
  }, [scope, formFieldOptions]);
  const selectedHelper = helperGroups.flatMap(g => g.items).find(i => i.value === selectedFieldForInsert);

  const updateCustomConfig = (key: string, value: any) => {
    onUpdate({
      customConfig: {
        ...customConfig,
        [key]: value
      }
    });
  };

  const handleSavedQuerySelect = (savedQueryId: string) => {
    const selectedQuery = savedQueries.find(q => q.id === savedQueryId);
    if (selectedQuery) {
      onUpdate({ customConfig: { ...customConfig, savedQueryId, query: selectedQuery.query } });
    }
  };

  const clearSavedQuery = () => {
    updateCustomConfig('savedQueryId', '');
  };

  const insertFieldIdAtCursor = () => {
    if (!selectedFieldForInsert || !editorViewRef.current) return;
    
    const view = editorViewRef.current;
    const selection = view.state.selection.main;
    if (selectedHelper) {
      const textToInsert = selectedHelper.insert;
      
      view.dispatch({
        changes: {
          from: selection.from,
          to: selection.to,
          insert: textToInsert
        },
        selection: { anchor: selection.from + textToInsert.length }
      });
      
      const newQuery = view.state.doc.toString();
      updateCustomConfig('query', newQuery);
    }
  };

  const insertFormIdAtCursor = () => {
    if (!currentForm?.id || !editorViewRef.current) return;
    
    const view = editorViewRef.current;
    const selection = view.state.selection.main;
    const textToInsert = `"${currentForm.id}"`;
    
    view.dispatch({
      changes: {
        from: selection.from,
        to: selection.to,
        insert: textToInsert
      },
      selection: { anchor: selection.from + textToInsert.length }
    });
    
    const newQuery = view.state.doc.toString();
    updateCustomConfig('query', newQuery);
  };

  const handleTemplateSelect = (query: string) => {
    onUpdate({ customConfig: { ...customConfig, query, savedQueryId: '' } });
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      <Card className="bg-primary/5 border-primary/20">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <HelpCircle className="h-4 w-4" />
            Query Field - Dynamic Data Display
          </CardTitle>
          <CardDescription className="text-xs">
            Execute SQL-like queries on form submissions and display results dynamically. 
            Perfect for dashboards, reports, and data summaries.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <p className="font-semibold">Use Cases:</p>
              <ul className="list-disc list-inside space-y-0.5 text-muted-foreground">
                <li>Dynamic lookups</li>
                <li>Real-time calculations</li>
                <li>Form summaries</li>
                <li>Data dashboards</li>
              </ul>
            </div>
            <div className="space-y-1">
              <p className="font-semibold">Features:</p>
              <ul className="list-disc list-inside space-y-0.5 text-muted-foreground">
                <li>Auto-refresh</li>
                <li>Field-based triggers</li>
                <li>Aggregations (SUM, AVG, COUNT)</li>
                <li>Filtering & sorting</li>
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="config" className="w-full">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="config">
            <Database className="h-4 w-4 mr-2 text-module-query" />
            Configuration
          </TabsTrigger>
          <TabsTrigger value="templates">
            <Code2 className="h-4 w-4 mr-2" />
            Templates & Guide
          </TabsTrigger>
        </TabsList>

        <TabsContent value="config" className="space-y-6 mt-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Database className="h-4 w-4 text-module-query" />
                Query Configuration
              </CardTitle>
              <CardDescription className="text-xs">
                Write SQL queries to fetch and display data from form submissions
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-3 p-3 rounded-md border border-primary/20 bg-primary/5">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">Build with Query Builder</p>
                  <p className="text-xs text-muted-foreground">
                    Create and test a query using this form's fields, cross-references, and linked forms.
                  </p>
                </div>
                <Button type="button" size="sm" onClick={() => setBuilderOpen(true)} disabled={!scope} className="shrink-0">
                  <ExternalLink className="h-4 w-4 mr-2" />
                  Open Query Builder
                </Button>
              </div>

              <div className="space-y-2">
                <Label className="text-sm">Saved Queries (Optional)</Label>
                <div className="flex gap-2">
                  <Select
                    value={customConfig.savedQueryId || ''}
                    onValueChange={handleSavedQuerySelect}
                  >
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder={savedQueriesLoading ? "Loading..." : "Select a saved query"} />
                    </SelectTrigger>
                    <SelectContent>
                      {scopedSavedQueries.length === 0 && (
                        <p className="px-2 py-1.5 text-xs text-muted-foreground">No saved queries for this form</p>
                      )}
                      {scopedSavedQueries.map((query) => (
                        <SelectItem key={query.id} value={query.id}>
                          <div className="flex items-center gap-2">
                            <FileText className="h-3 w-3" />
                            {query.name}
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {customConfig.savedQueryId && (
                    <Button variant="outline" size="sm" onClick={clearSavedQuery}>
                      Clear
                    </Button>
                  )}
                </div>
                {customConfig.savedQueryId && (
                  <Badge variant="secondary" className="text-xs">
                    Using saved query: {savedQueries.find(q => q.id === customConfig.savedQueryId)?.name}
                  </Badge>
                )}
              </div>

              <div className="space-y-3 p-3 bg-muted/30 rounded-md border">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-medium">Query Helper</Label>
                  <Badge variant="outline" className="text-xs">Insert IDs into query</Badge>
                </div>
                
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Current Form ID</Label>
                  <div className="flex gap-2">
                    <Input 
                      value={currentForm?.id || 'No form loaded'} 
                      readOnly 
                      className="flex-1 text-xs font-mono bg-background"
                    />
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={insertFormIdAtCursor}
                      disabled={!currentForm?.id}
                      title="Insert form ID at cursor"
                    >
                      <Plus className="h-4 w-4 text-module-forms" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Insert Field ID</Label>
                  <div className="flex gap-2">
                    <Popover open={fieldSearchOpen} onOpenChange={setFieldSearchOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          role="combobox"
                          aria-expanded={fieldSearchOpen}
                          className="flex-1 justify-between font-normal"
                        >
                          {selectedHelper ? (
                            <span className="truncate">
                              {selectedHelper.label}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">Select a field...</span>
                          )}
                          <Search className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[400px] p-0" align="start">
                        <Command>
                          <CommandInput placeholder="Search fields..." />
                          <CommandList className="max-h-[300px]">
                            <CommandEmpty>No field found.</CommandEmpty>
                            {helperGroups.map(group => (
                            <CommandGroup key={group.heading} heading={group.heading}>
                              {group.items.map((field) => (
                                <CommandItem
                                  key={field.value}
                                  value={`${field.label} ${field.value}`}
                                  onSelect={() => {
                                    setSelectedFieldForInsert(field.value);
                                    setFieldSearchOpen(false);
                                  }}
                                  className="flex items-center justify-between"
                                >
                                  {field.type && <FieldTypeIcon type={field.type} className="mr-2" />}
                                  <div className="flex flex-col min-w-0 flex-1">
                                    <span className="font-medium truncate">{field.label}</span>
                                    <span className="text-xs text-muted-foreground font-mono truncate">{field.insert}</span>
                                  </div>
                                  <Check
                                    className={cn( "ml-2 h-4 w-4 shrink-0",
                                      selectedFieldForInsert === field.value ? "opacity-100" : "opacity-0"
                                    )}
                                  />
                                </CommandItem>
                              ))}
                            </CommandGroup>
                            ))}
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={insertFieldIdAtCursor}
                      disabled={!selectedFieldForInsert}
                      title="Insert field ID at cursor"
                    >
                      <Plus className="h-4 w-4 text-module-forms" />
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Search and select a field, then click + to insert its ID at the cursor position
                  </p>
                </div>
              </div>

              <Separator />

              <div className="space-y-2">
                <Label className="text-sm font-medium">SQL Query</Label>
                <div className="border rounded-md overflow-hidden min-w-0">
                  <CodeMirror
                    value={customConfig.query || ''}
                    height="200px"
                    extensions={editorExtensions}
                    onChange={(value) => {
                      if (value === (customConfig.query || '')) return;
                      onUpdate({ customConfig: { ...customConfig, query: value, savedQueryId: '' } });
                    }}
                    onCreateEditor={(view) => {
                      editorViewRef.current = view;
                    }}
                    placeholder={'SELECT FIELD("field-id") FROM "form-id" WHERE...'}
                    basicSetup={{
                      lineNumbers: true,
                      highlightActiveLineGutter: false,
                      foldGutter: false,
                    }}
                  />
                </div>
                {errors.query && (
                  <p className="text-xs text-destructive">{errors.query}</p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Eye className="h-4 w-4 text-module-overview" />
                Display Options
              </CardTitle>
              <CardDescription className="text-xs">
                Configure how query results are displayed
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Label className="text-sm">Show Query Code</Label>
                  <p className="text-xs text-muted-foreground">Display the SQL query to users</p>
                </div>
                <Switch
                  checked={customConfig.displayMode !== 'data'}
                  onCheckedChange={(checked) =>
                    updateCustomConfig('displayMode', checked ? 'code-and-data' : 'data')
                  }
                />
              </div>

              <div className="flex items-center justify-between">
                <div className="space-y-1">
                  <Label className="text-sm">Show Results</Label>
                  <p className="text-xs text-muted-foreground">Display query results</p>
                </div>
                <Switch
                  checked={customConfig.showResults !== false}
                  onCheckedChange={(checked) =>
                    updateCustomConfig('showResults', checked)
                  }
                />
              </div>

              <div className="space-y-2">
                <Label className="text-sm">Maximum Results</Label>
                <Input
                  type="number"
                  min="1"
                  max="1000"
                  value={customConfig.maxResults || 100}
                  onChange={(e) =>
                    updateCustomConfig('maxResults', parseInt(e.target.value) || 100)
                  }
                  placeholder="100"
                />
                <p className="text-xs text-muted-foreground">
                  Limit the number of rows displayed (1-1000)
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <RefreshCw className="h-4 w-4 text-module-feeds" />
                Execution Options
              </CardTitle>
              <CardDescription className="text-xs">
                Control when and how the query executes
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label className="text-sm">Execute Query</Label>
                <Select
                  value={customConfig.executeOn || 'load'}
                  onValueChange={(value) => updateCustomConfig('executeOn', value)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="load">On Load</SelectItem>
                    <SelectItem value="field-change">On Field Change</SelectItem>
                    <SelectItem value="submit">On Submit</SelectItem>
                    <SelectItem value="manual">Manual Only</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {customConfig.executeOn === 'load' && 'Query runs automatically when the form loads'}
                  {customConfig.executeOn === 'field-change' && 'Query runs when a target field changes'}
                  {customConfig.executeOn === 'submit' && 'Query runs when the form is submitted'}
                  {customConfig.executeOn === 'manual' && 'Query only runs when manually triggered'}
                </p>
              </div>

              {customConfig.executeOn === 'field-change' && (
                <div className="space-y-2">
                  <Label className="text-sm">Target Field</Label>
                  <Select
                    value={customConfig.targetFieldId || ''}
                    onValueChange={(value) => updateCustomConfig('targetFieldId', value)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select a field to watch" />
                    </SelectTrigger>
                    <SelectContent>
                      {formFieldOptions.map((field) => (
                        <SelectItem key={field.value} value={field.value}>
                          {field.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Query will execute whenever this field's value changes
                  </p>
                </div>
              )}

              <Separator />

              <div className="space-y-2">
                <Label className="text-sm">Auto-Refresh Interval (seconds)</Label>
                <Input
                  type="number"
                  min="0"
                  value={customConfig.refreshInterval === undefined ? '' : customConfig.refreshInterval}
                  onChange={(e) => {
                    const value = e.target.value;
                    updateCustomConfig('refreshInterval', value === '' ? 0 : parseInt(value) || 0);
                  }}
                  placeholder="0"
                />
                <p className="text-xs text-muted-foreground">
                  Set to 0 to disable auto-refresh. Query will re-execute at this interval.
                </p>
              </div>
              
              <Separator />
              
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-sm">Enable Query Validation</Label>
                  <Switch
                    checked={customConfig.enableValidation !== false}
                    onCheckedChange={(checked) => updateCustomConfig('enableValidation', checked)}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Validates SQL syntax and shows warnings before execution
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-module-reports" />
                Display Options
              </CardTitle>
              <CardDescription className="text-xs">
                Customize how query results are displayed
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label className="text-sm">Chart Type</Label>
                <Select
                  value={customConfig.chartType || 'none'}
                  onValueChange={(value) => updateCustomConfig('chartType', value === 'none' ? undefined : value)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No Chart</SelectItem>
                    <SelectItem value="bar">Bar Chart</SelectItem>
                    <SelectItem value="line">Line Chart</SelectItem>
                    <SelectItem value="pie">Pie Chart</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Display results as a chart (requires at least 2 columns)
                </p>
              </div>

              {customConfig.chartType && customConfig.chartType !== 'none' && (
                <div className="flex items-center justify-between">
                  <div className="space-y-1">
                    <Label className="text-sm">Colorful Chart</Label>
                    <p className="text-xs text-muted-foreground">Display chart with multiple colors</p>
                  </div>
                  <Switch
                    checked={customConfig.colorfulChart !== false}
                    onCheckedChange={(checked) => updateCustomConfig('colorfulChart', checked)}
                  />
                </div>
              )}

              <Separator />

              <div className="space-y-2">
                <Label className="text-sm">Max Results</Label>
                <Input
                  type="number"
                  min="10"
                  max="1000"
                  value={customConfig.maxResults || 100}
                  onChange={(e) =>
                    updateCustomConfig('maxResults', parseInt(e.target.value) || 100)
                  }
                  placeholder="100"
                />
                <p className="text-xs text-muted-foreground">
                  Maximum number of rows to display (default: 100)
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Code2 className="h-4 w-4" />
                Query Variables
              </CardTitle>
              <CardDescription className="text-xs">
                Use dynamic variables in your queries
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <div className="text-xs space-y-1">
                  <p className="font-medium">Available Variables:</p>
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <code className="text-xs bg-muted px-2 py-1 rounded">@current_user</code>
                    <code className="text-xs bg-muted px-2 py-1 rounded">@current_user_email</code>
                    <code className="text-xs bg-muted px-2 py-1 rounded">@today</code>
                    <code className="text-xs bg-muted px-2 py-1 rounded">@now</code>
                    <code className="text-xs bg-muted px-2 py-1 rounded">@form_id</code>
                    <code className="text-xs bg-muted px-2 py-1 rounded">@submission_id</code>
                    <code className="text-xs bg-muted px-2 py-1 rounded">@yesterday</code>
                    <code className="text-xs bg-muted px-2 py-1 rounded">@this_week_start</code>
                    <code className="text-xs bg-muted px-2 py-1 rounded">@this_month_start</code>
                    <code className="text-xs bg-muted px-2 py-1 rounded">@this_year_start</code>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground mt-3">
                  Use these variables in your queries - they will be replaced with actual values at runtime
                </p>
                <div className="mt-3 p-2 bg-muted rounded text-xs">
                  <p className="font-medium mb-1">Example:</p>
                  <code className="text-xs">
                    SELECT * FROM submissions<br/>
                    WHERE submitted_by = @current_user<br/>
                    AND submitted_at &gt;= @this_week_start
                  </code>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="templates" className="mt-6">
          <QueryTemplates 
            onSelectTemplate={handleTemplateSelect}
            currentFormId={currentForm?.id}
            scope={scope || undefined}
          />
        </TabsContent>
      </Tabs>

      {builderOpen && scope && (
        <Suspense fallback={null}>
          <FieldQueryBuilderDialog
            open={builderOpen}
            onOpenChange={setBuilderOpen}
            scope={scope}
            loading={schemaLoading}
            fieldLabel={config.label}
            query={customConfig.query || ''}
            savedQueryId={customConfig.savedQueryId || ''}
            onApply={(query, savedQueryId) => onUpdate({ customConfig: { ...customConfig, query, savedQueryId } })}
          />
        </Suspense>
      )}

      {Object.keys(errors).length > 0 && (
        <Card className="border-destructive">
          <CardHeader>
            <CardTitle className="text-sm text-destructive">Configuration Errors</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="text-sm space-y-1">
              {Object.entries(errors).map(([field, error]) => (
                <li key={field} className="text-destructive">
                  • {error}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
