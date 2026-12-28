import React, { useState, useRef, useMemo, useCallback } from 'react';
import { QueryEditor, QueryEditorRef } from '@/components/query/QueryEditor';
import { QueryResultsTable } from '@/components/query/QueryResultsTable';
import { FormsSidebar } from '@/components/query/FormsSidebar';
import { QueryTabs } from '@/components/query/QueryTabs';
import { SaveQueryDialog } from '@/components/query/SaveQueryDialog';
import { executeUserQuery, QueryResult } from '@/services/sqlParser';
import { useToast } from '@/hooks/use-toast';
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable';
import { useSavedQueries } from '@/hooks/useSavedQueries';
import { QueryTab, SavedQuery } from '@/types/queries';
import { FieldQuerySidebar } from '@/components/query/FieldQuerySidebar';
import { addWhereCondition } from '@/lib/query-field-values';
import {
  addFieldToQuery, crossRefJoin, insertJoinClause, isQueryInScope, nextJoinAlias, selectFieldQuery,
  type FieldQueryScope, type QueryScopeCrossRef,
} from '@/lib/field-query-scope';
import { useQueryHistory } from '@/hooks/useQueryHistory';
import { useQueryNameCatalog } from '@/hooks/useQueryNameCatalog';
import { readableMessage, resolveQueryNames } from '@/lib/query-names';
import { QueryHistory } from '@/components/query/QueryHistory';
import { Button } from '@/components/ui/button';
import { History } from 'lucide-react';
// QueryHistory and QueryResultsTable are already memoized in their own files

interface TabResult {
  result: QueryResult;
  executionTime: number;
}

const EMPTY_RESULT: QueryResult = { columns: [], rows: [], errors: [] };

export interface FieldQueryBuilderOptions {
  scope: FieldQueryScope;
  loading?: boolean;
  initialQuery: string;
  initialSavedQueryId?: string;
  execute: (query: string) => Promise<QueryResult>;
  renderActions: (tab: QueryTab) => React.ReactNode;
  renderNotes?: (query: string) => React.ReactNode;
}

export function QueryBuilder({ field }: { field?: FieldQueryBuilderOptions }) {
  // Per-tab results map keyed by tabId so switching tabs shows that tab's own result
  const [tabResults, setTabResults] = useState<Record<string, TabResult>>({});
  const [isExecuting, setIsExecuting] = useState(false);
  const [tabs, setTabs] = useState<QueryTab[]>([
    {
      id: '1',
      name: field ? 'Field Query' : 'Query 1',
      query: field?.initialQuery || '',
      isActive: true,
      isDirty: false,
      savedQueryId: field?.initialSavedQueryId || undefined,
    }
  ]);
  const [activeTabId, setActiveTabId] = useState('1');
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const { toast } = useToast();
  const { saveQuery } = useSavedQueries();
  const { history, addToHistory, removeFromHistory, clearHistory } = useQueryHistory();
  const editorRef = useRef<QueryEditorRef>(null);
  // CRITICAL FIX: Use ref to access current tabs without causing re-renders
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const fieldRef = useRef(field);
  fieldRef.current = field;

  // PERFORMANCE FIX: Memoize activeTab to prevent recalculation
  const activeTab = useMemo(() => tabs.find(tab => tab.id === activeTabId), [tabs, activeTabId]);
  const currentQuery = activeTab?.query || '';
  const catalog = useQueryNameCatalog(field?.scope, currentQuery);
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;
  const storedQuery = useCallback((tabId: string) =>
    resolveQueryNames(tabsRef.current.find(t => t.id === tabId)?.query || '', catalogRef.current), []);

  // Active tab's result + execution time (defaults to empty when tab has no result yet)
  const activeTabResult = tabResults[activeTabId];
  const queryResult = activeTabResult?.result || EMPTY_RESULT;
  const executionTime = activeTabResult?.executionTime || 0;

  // CRITICAL FIX: Memoize updateTabQuery with stable reference
  const updateTabQuery = useCallback((query: string) => {
    setTabs(prevTabs => prevTabs.map(tab => 
      tab.id === activeTabId 
        ? { ...tab, query, isDirty: !tab.savedQueryId || query !== tab.query }
        : tab
    ));
  }, [activeTabId]);

  // PERFORMANCE FIX: Memoize onSave to prevent breaking QueryEditor memoization
  const handleOpenSaveDialog = useCallback(() => {
    setShowSaveDialog(true);
  }, []);

  // CRITICAL FIX: Remove tabs from dependencies - use ref instead to prevent
  // executeQuery from being recreated on every keystroke
  // Use requestAnimationFrame to batch state updates and prevent UI freeze
  const executeQuery = useCallback(async (sql: string) => {
    // Capture which tab triggered the execution so the result is stored against
    // *that* tab even if the user switches tabs while it's running
    const execTabId = activeTabId;

    requestAnimationFrame(async () => {
      setIsExecuting(true);
      const startTime = performance.now();
      
      try {
        const currentTabQuery = storedQuery(execTabId);
        
        await new Promise(resolve => setTimeout(resolve, 0));
        
        const result = fieldRef.current ? await fieldRef.current.execute(currentTabQuery) : await executeUserQuery(currentTabQuery);
        const endTime = performance.now();
        const execTime = Math.round(endTime - startTime);
        
        setTabResults(prev => ({
          ...prev,
          [execTabId]: { result, executionTime: execTime }
        }));
        
        addToHistory({
          query: currentTabQuery,
          executionTime: execTime,
          rowCount: result.rows.length,
          success: result.errors.length === 0,
          error: result.errors[0]
        });
        
        if (result.errors.length > 0) {
          toast({
            title: "Query Failed",
            description: readableMessage(result.errors[0], catalogRef.current),
            variant: "destructive",
          });
        } else {
          toast({
            title: "Query Executed",
            description: `Found ${result.rows.length} result${result.rows.length === 1 ? '' : 's'} in ${execTime}ms`,
          });
        }

      } catch (err) {
        const endTime = performance.now();
        const execTime = Math.round(endTime - startTime);
        const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred';
        
        setTabResults(prev => ({
          ...prev,
          [execTabId]: {
            result: { columns: [], rows: [], errors: [errorMessage] },
            executionTime: execTime,
          }
        }));
        
        const currentTabQuery = tabsRef.current.find(t => t.id === execTabId)?.query || '';
        addToHistory({
          query: currentTabQuery,
          executionTime: execTime,
          rowCount: 0,
          success: false,
          error: errorMessage
        });
        
        toast({
          title: "Query Failed",
          description: readableMessage(errorMessage, catalogRef.current),
          variant: "destructive",
        });
      } finally {
        setIsExecuting(false);
      }
    });
  }, [activeTabId, addToHistory, toast, storedQuery]);

  // Helper: find the smallest unused "Query N" number
  const getNextQueryNumber = useCallback((existing: QueryTab[]) => {
    const used = new Set(
      existing
        .map(t => {
          const m = t.name.match(/^Query (\d+)$/);
          return m ? parseInt(m[1], 10) : null;
        })
        .filter((n): n is number => n !== null)
    );
    let n = 1;
    while (used.has(n)) n++;
    return n;
  }, []);

  const handleNewTab = useCallback(() => {
    const newId = Date.now().toString();
    setTabs(prevTabs => {
      const newTab: QueryTab = {
        id: newId,
        name: `Query ${getNextQueryNumber(prevTabs)}`,
        query: '',
        isActive: false,
        isDirty: false
      };
      return [...prevTabs, newTab];
    });
    setActiveTabId(newId);
  }, [getNextQueryNumber]);

  // CRITICAL FIX: Use ref instead of tabs dependency
  const handleTabClose = useCallback((tabId: string) => {
    setTabs(prevTabs => {
      if (prevTabs.length === 1) return prevTabs;
      return prevTabs.filter(tab => tab.id !== tabId);
    });

    // Drop the closed tab's stored result so memory doesn't leak
    setTabResults(prev => {
      if (!(tabId in prev)) return prev;
      const next = { ...prev };
      delete next[tabId];
      return next;
    });

    setActiveTabId(prevActiveId => {
      if (prevActiveId === tabId) {
        const currentTabs = tabsRef.current;
        return currentTabs.find(t => t.id !== tabId)?.id || '1';
      }
      return prevActiveId;
    });
  }, []);

  // CRITICAL FIX: Use ref instead of tabs dependency
  const handleSaveQuery = useCallback(async (name: string) => {
    const currentTabQuery = storedQuery(activeTabId);
    const savedQuery = await saveQuery(name, currentTabQuery);
    if (savedQuery) {
      // Mark the current tab as saved and not dirty
      setTabs(prevTabs => prevTabs.map(tab => 
        tab.id === activeTabId 
          ? { ...tab, name, isDirty: false, savedQueryId: savedQuery.id }
          : tab
      ));
    }
  }, [saveQuery, activeTabId, storedQuery]); // Removed tabs dependency

  // CRITICAL FIX: Use ref-based insertion to avoid dependency on currentQuery
  // This prevents FormsSidebar from re-rendering on every keystroke
  const insertText = useCallback((text: string) => {
    if (editorRef.current) {
      editorRef.current.insertAtCursor(text);
    } else {
      // Fallback: use functional update to avoid currentQuery dependency
      setTabs(prevTabs => prevTabs.map(tab => 
        tab.id === activeTabId 
          ? { ...tab, query: tab.query + text, isDirty: true }
          : tab
      ));
    }
  }, [activeTabId]); // NO currentQuery dependency - this is the key fix!

  // CRITICAL FIX: Use functional update to check current query without depending on it
  // This prevents FormsSidebar from re-rendering on every keystroke
  const handleSelectQuery = useCallback((query: string, saved?: SavedQuery) => {
    const savedInfo = saved && fieldRef.current ? { savedQueryId: saved.id, name: saved.name } : {};
    setTabs(prevTabs => {
      const activeTab = prevTabs.find(t => t.id === activeTabId);
      const currentQueryIsEmpty = !activeTab?.query?.trim();
      
      if (currentQueryIsEmpty) {
        // Update existing tab
        return prevTabs.map(tab => 
          tab.id === activeTabId 
            ? { ...tab, query, isDirty: true, ...savedInfo }
            : tab
        );
      } else {
        // Create new tab with the query
        const newId = Date.now().toString();
        const newTab: QueryTab = {
          id: newId,
          name: `Query ${getNextQueryNumber(prevTabs)}`,
          query,
          isActive: false,
          isDirty: true,
          ...savedInfo
        };
        // We need to also set active tab, but can't do that inside this callback
        // So schedule it for next tick
        setTimeout(() => setActiveTabId(newId), 0);
        return [...prevTabs, newTab];
      }
    });
  }, [activeTabId, getNextQueryNumber]);

  const handleAddField = useCallback((formId: string, fieldId: string, via?: QueryScopeCrossRef) => {
    const current = tabsRef.current.find(t => t.id === activeTabId)?.query || '';
    const next = addFieldToQuery(current, formId, fieldId, via);
    if (next === null) handleSelectQuery(selectFieldQuery(formId, fieldId, via));
    else updateTabQuery(next);
  }, [activeTabId, handleSelectQuery, updateTabQuery]);

  const handleJoin = useCallback((ref: QueryScopeCrossRef) => {
    const scope = fieldRef.current?.scope;
    if (!scope) return;
    const current = tabsRef.current.find(t => t.id === activeTabId)?.query || '';
    const fromCurrent = new RegExp(`FROM\\s+["']?${scope.currentForm.id}`, 'i').test(current);
    if (current.trim() && !fromCurrent) {
      handleSelectQuery(insertJoinClause('', crossRefJoin(ref), scope.currentForm.id));
      return;
    }
    updateTabQuery(insertJoinClause(current, crossRefJoin(ref, nextJoinAlias(current)), scope.currentForm.id));
  }, [activeTabId, handleSelectQuery, updateTabQuery]);

  const handleAddCondition = useCallback((formId: string, fieldId: string, condition: string) => {
    const current = tabsRef.current.find(t => t.id === activeTabId)?.query || '';
    const next = addWhereCondition(current, condition, formId, fieldId);
    if (current.trim() && next === addWhereCondition('', condition, formId, fieldId)) handleSelectQuery(next);
    else updateTabQuery(next);
  }, [activeTabId, handleSelectQuery, updateTabQuery]);

  const scope = field?.scope;
  const visibleHistory = useMemo(
    () => scope ? history.filter(h => isQueryInScope(h.query, scope)) : history,
    [history, scope],
  );

  // CRITICAL FIX: Memoize resultsData to prevent expensive recalculations on every keystroke
  const resultsData = useMemo(() => {
    if (queryResult.columns.length === 0) return null;
    
    return queryResult.rows.map(row => {
      const obj: Record<string, any> = {};
      queryResult.columns.forEach((col, index) => {
        obj[col] = row[index];
      });
      return obj;
    });
  }, [queryResult.columns, queryResult.rows]);

  const resultsError = useMemo(() => 
    queryResult.errors.length > 0 ? readableMessage(queryResult.errors[0], catalog) : null,
    [queryResult.errors, catalog]
  );

  // CRITICAL FIX: Memoize queryStats to prevent object recreation on every render
  // This was breaking QueryResultsTable memoization
  const queryStats = useMemo(() => ({
    rowsAffected: resultsData?.length || 0,
    rowsScanned: resultsData?.length || 0,
    bytesProcessed: 1024
  }), [resultsData?.length]);

  // CRITICAL FIX: Memoize toggle handler to prevent recreation
  const handleToggleHistory = useCallback(() => {
    setShowHistory(prev => !prev);
  }, []);

  return (
    <>
      <div className={field ? "h-full min-h-0 flex overflow-hidden" : "h-[calc(100vh-8rem)] flex overflow-hidden"}>
        <ResizablePanelGroup direction="horizontal" className="w-full">
          {/* Forms Sidebar */}
          <ResizablePanel defaultSize={field ? 28 : 26} minSize={12} maxSize={45} collapsible>
            {field ? (
              <FieldQuerySidebar
                scope={field.scope}
                loading={field.loading}
                onInsertText={insertText}
                onSelectQuery={handleSelectQuery}
                onAddField={handleAddField}
                onJoin={handleJoin}
                onAddCondition={handleAddCondition}
              />
            ) : (
              <FormsSidebar onInsertText={insertText} onSelectQuery={handleSelectQuery} onAddCondition={handleAddCondition} />
            )}
          </ResizablePanel>
          
          <ResizableHandle withHandle />
          
          {/* Query History Sidebar (conditional) */}
          {showHistory && (
            <>
              <ResizablePanel defaultSize={15} minSize={12} maxSize={30}>
                <QueryHistory
                  history={visibleHistory}
                  catalog={catalog}
                  onSelectQuery={handleSelectQuery}
                  onRemove={removeFromHistory}
                  onClear={clearHistory}
                  onClose={() => setShowHistory(false)}
                />
              </ResizablePanel>
              <ResizableHandle withHandle />
            </>
          )}
          
          {/* Main Query Area */}
          <ResizablePanel defaultSize={field ? (showHistory ? 57 : 72) : (showHistory ? 59 : 74)}>
            <div className="h-full flex flex-col">
              {/* Query Tabs with History Toggle */}
              <div className="flex items-center justify-between border-b border-border">
                <QueryTabs
                  tabs={tabs}
                  activeTabId={activeTabId}
                  onTabSelect={setActiveTabId}
                  onTabClose={handleTabClose}
                  onNewTab={handleNewTab}
                />
                <div className="flex items-center gap-2">
                {field && activeTab && field.renderActions({ ...activeTab, query: resolveQueryNames(activeTab.query, catalog) })}
                <Button
                  variant={showHistory ? "secondary" : "ghost"}
                  size="sm"
                  onClick={handleToggleHistory}
                  className="mr-2"
                  title="Toggle query history"
                >
                  <History className="icon-md text-module-reports" />
                </Button>
                </div>
              </div>
              {field?.renderNotes && activeTab && field.renderNotes(resolveQueryNames(activeTab.query, catalog))}
              
              <ResizablePanelGroup direction="vertical" className="flex-1">
                {/* Query Editor */}
                <ResizablePanel defaultSize={50} minSize={30}>
                  <div className="h-full border-r border-border">
                    <QueryEditor 
                      ref={editorRef}
                      onExecute={executeQuery} 
                      isExecuting={isExecuting}
                      value={currentQuery}
                      onChange={updateTabQuery}
                      onSave={handleOpenSaveDialog}
                      scope={field?.scope}
                      catalog={catalog}
                    />
                  </div>
                </ResizablePanel>
                
                <ResizableHandle withHandle />
                
                {/* Results Panel */}
                <ResizablePanel defaultSize={50} minSize={20}>
                  <div className="h-full">
                    <QueryResultsTable 
                      data={resultsData}
                      error={resultsError}
                      isLoading={isExecuting}
                      executionTime={executionTime}
                      queryStats={queryStats}
                    />
                  </div>
                </ResizablePanel>
              </ResizablePanelGroup>
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
      <SaveQueryDialog
        open={showSaveDialog}
        onOpenChange={setShowSaveDialog}
        onSave={handleSaveQuery}
        defaultName={`Query ${tabs.length}`}
      />
    </>
  );
}
