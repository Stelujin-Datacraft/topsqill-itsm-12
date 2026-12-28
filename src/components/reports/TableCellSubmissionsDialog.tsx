import React, { useState, useEffect, useMemo } from 'react';
import { isTypedRecordFilter, prepareRecordFilters } from '@/lib/record-filters';
import { evaluateChartFilters } from '@/lib/record-filter-charts';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { backend as supabase } from '@/services/api';
import { Loader2, ChevronDown, ChevronRight, Maximize2, Minimize2, Search, ArrowUpDown, ArrowUp, ArrowDown, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { exportData, ExportFormat } from '@/utils/exportUtils';
import { useToast } from '@/hooks/use-toast';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { extractComparableValue, extractNumericValue } from '@/utils/filterUtils';
import { FormDataCell } from './FormDataCell';
import { SubmissionRefDisplay } from '@/components/SubmissionRefDisplay';
import { OpenLink } from '@/components/shared/OpenLink';
interface TableCellSubmissionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  formId: string;
  dimensionField: string;
  dimensionValue: string;
  groupField?: string;
  groupValue?: string;
  dimensionLabel?: string;
  groupLabel?: string;
  submissionId?: string;
  displayFields?: string[];
  fieldLabels?: Record<string, string>;
  // Cross-reference drilldown support
  crossRefTargetFormId?: string;
  crossRefDisplayFields?: string[];
  crossRefLinkedIds?: string[];
  // Extra field/value filters to AND with the dimension filter.
  // Used when opening the dialog from a drilled-in chart so that previously
  // applied drill-down filters are honored.
  additionalFilters?: Array<{ field: string; value: string }>;
  reportFilterConfig?: {
    filters?: any[];
    useManualFilterLogic?: boolean;
    filterLogicExpression?: string;
  };
}

interface SubmissionRecord {
  id: string;
  submission_ref_id: string;
  submission_data: Record<string, any>;
}

export function TableCellSubmissionsDialog({ 
  open, 
  onOpenChange, 
  formId,
  dimensionField,
  dimensionValue,
  groupField,
  groupValue,
  dimensionLabel,
  groupLabel,
  submissionId,
  displayFields = [],
  fieldLabels = {},
  crossRefTargetFormId,
  crossRefDisplayFields,
  crossRefLinkedIds,
  additionalFilters = [],
  reportFilterConfig
}: TableCellSubmissionsDialogProps) {
  const { toast } = useToast();
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedSubmissions, setExpandedSubmissions] = useState<Set<string>>(new Set());
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<string>('_submission_ref');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [fieldTypeMap, setFieldTypeMap] = useState<Record<string, string>>({});
  const [formFields, setFormFields] = useState<any[]>([]);

  useEffect(() => {
    if (open && (formId || crossRefTargetFormId)) {
      loadSubmissions();
      loadFieldTypes();
      setExpandedSubmissions(new Set());
      setIsFullScreen(false);
      setSearchQuery('');
      setSortField('_submission_ref');
      setSortDirection('desc');
    }
  }, [open, formId, dimensionField, dimensionValue, groupField, groupValue, submissionId, crossRefTargetFormId, crossRefLinkedIds, JSON.stringify(additionalFilters)]);

  const loadFieldTypes = async () => {
    // Use crossRefTargetFormId if available (for cross-reference drilldown)
    const targetFormId = crossRefTargetFormId || formId;
    if (!targetFormId) return;
    
    try {
      const { data: fields, error } = await supabase
        .from('form_fields')
        .select('id, field_type, label, custom_config, options')
        .eq('form_id', targetFormId);
      
      if (error) throw error;
      
      const typeMap: Record<string, string> = {};
      fields?.forEach(field => {
        typeMap[field.id] = field.field_type;
      });
      setFieldTypeMap(typeMap);
      setFormFields(fields || []);
    } catch (error) {
      console.error('Error loading field types:', error);
    }
  };

  // Helper function to extract dimension value - same logic as ChartPreview
  const getDimensionValue = (submissionData: any, dim: string): string => {
    if (dim === '_default') return 'Total';
    const val = submissionData[dim];
    if (typeof val === 'object' && val !== null) {
      if (val.status) return val.status;
      if (val.label) return val.label;
      return JSON.stringify(val);
    }
    if (val === null || val === undefined || val === '') {
      return 'Not Specified';
    }
    return String(val);
  };

  // Build every plausible string representation of a stored value so we can
  // match what the chart bar displayed. The chart's "name" can come from:
  //   - server-side PostgREST (`submission_data->>field`) which JSON-stringifies
  //     objects/arrays and stringifies primitives
  //   - client-side extraction which may unwrap `.status` / `.label` / `.value`
  //     from option objects or join array values
  // We compare against all of them to avoid false "0 records" results.
  const getAllPossibleValueRepresentations = (submissionData: any, dim: string): string[] => {
    if (dim === '_default') return ['Total'];
    const val = submissionData[dim];
    const reps = new Set<string>();

    if (val === null || val === undefined || val === '') {
      reps.add('Not Specified');
      reps.add('');
      reps.add('Unknown');
      return Array.from(reps);
    }

    if (Array.isArray(val)) {
      reps.add(JSON.stringify(val));
      reps.add(val.map((v) => (v === null || v === undefined ? '' : String(v))).join(', '));
      reps.add(val.map((v) => (v === null || v === undefined ? '' : String(v))).join(','));
      val.forEach((v) => {
        if (v !== null && v !== undefined) reps.add(String(v));
      });
      return Array.from(reps);
    }

    if (typeof val === 'object') {
      reps.add(JSON.stringify(val));
      if ((val as any).status) reps.add(String((val as any).status));
      if ((val as any).label) reps.add(String((val as any).label));
      if ((val as any).value !== undefined && (val as any).value !== null) {
        reps.add(String((val as any).value));
      }
      if ((val as any).name) reps.add(String((val as any).name));
      return Array.from(reps);
    }

    // Primitive
    reps.add(String(val));
    if (typeof val === 'boolean') {
      reps.add(val ? 'true' : 'false');
      reps.add(val ? 'Yes' : 'No');
    }
    return Array.from(reps);
  };

  const valueMatches = (submissionData: any, dim: string, expected: string): boolean => {
    const normalizedExpected = String(expected).trim();
    const normalizedExpectedLc = normalizedExpected.toLowerCase();
    const reps = getAllPossibleValueRepresentations(submissionData, dim);
    return reps.some((r) => {
      const s = String(r).trim();
      return s === normalizedExpected || s.toLowerCase() === normalizedExpectedLc;
    });
  };

  // Fallback: scan EVERY field on the submission for a match. This rescues
  // cases where the chart reported one field id but the displayed value
  // actually came from a different field (e.g. compare-mode label/value
  // mismatches). Without this, the dialog would show "No records" even
  // though the value clearly exists on the record.
  const anyFieldMatches = (submissionData: any, expected: string): boolean => {
    if (!submissionData || typeof submissionData !== 'object') return false;
    return Object.keys(submissionData).some((key) =>
      valueMatches(submissionData, key, expected)
    );
  };

  const loadSubmissions = async () => {
    setLoading(true);
    try {
      // If we have cross-reference linked IDs, fetch those specific records from the target form
      if (crossRefTargetFormId && crossRefLinkedIds && crossRefLinkedIds.length > 0) {
        const { data, error } = await supabase
          .from('form_submissions')
          .select('id, submission_ref_id, submission_data')
          .eq('form_id', crossRefTargetFormId)
          .in('id', crossRefLinkedIds);

        if (error) throw error;
        setSubmissions((data || []).map(d => ({
          ...d,
          submission_data: (d.submission_data as Record<string, any>) || {}
        })));
        return;
      }

      // If we have a direct submissionId, fetch that specific record
      if (submissionId) {
        const { data, error } = await supabase
          .from('form_submissions')
          .select('id, submission_ref_id, submission_data')
          .eq('id', submissionId)
          .maybeSingle();

        if (error) throw error;
        if (data) {
          setSubmissions([{
            ...data,
            submission_data: (data.submission_data as Record<string, any>) || {}
          }]);
        } else {
          setSubmissions([]);
        }
        return;
      }

      // Fetch all submissions for the form, then filter client-side
      // This is necessary because dimension values may be processed/stringified
      // and the DB contains raw values (numbers, objects, etc.)
      let data: any[] | null;
      if (reportFilterConfig?.filters?.some(isTypedRecordFilter)) {
        await prepareRecordFilters(reportFilterConfig.filters);
        data = [];
        for (let offset = 0; ; offset += 1000) {
          const result = await supabase
            .from('form_submissions')
            .select('id, submission_ref_id, submission_data, submitted_at, submitted_by, approval_status')
            .eq('form_id', formId)
            .order('submitted_at', { ascending: false })
            .order('id')
            .range(offset, offset + 999);
          if (result.error) throw result.error;
          data.push(...(result.data || []));
          if (!result.data || result.data.length < 1000) break;
        }
      } else {
        const result = await supabase
          .from('form_submissions')
          .select('id, submission_ref_id, submission_data')
          .eq('form_id', formId)
          .order('submitted_at', { ascending: false });
        if (result.error) throw result.error;
        data = result.data;
      }
      
      // Filter submissions client-side using the same dimension extraction logic as charts
      let filteredData = data?.map(d => ({
        ...d,
        submission_data: (d.submission_data as Record<string, any>) || {}
      })) || [];

      if (reportFilterConfig?.filters?.some(isTypedRecordFilter)) {
        filteredData = filteredData.filter(submission => evaluateChartFilters(submission, reportFilterConfig, {}));
      }

      console.log('📊 Dialog filtering - Total submissions:', filteredData.length);
      console.log('📊 Dimension filter:', { dimensionField, dimensionValue });
      console.log('📊 Group filter:', { groupField, groupValue });

      // Apply dimension filter - try multiple normalized representations so
      // server-side (`->>`) and client-side (option label/value/status) names
      // both match correctly across chart types.
      if (dimensionField && dimensionValue) {
        const primary = filteredData.filter(submission =>
          valueMatches(submission.submission_data, dimensionField, dimensionValue)
        );
        if (primary.length > 0) {
          filteredData = primary;
        } else {
          // No exact match on the named field — scan all fields so chart/field
          // labelling mismatches still surface the right records.
          filteredData = filteredData.filter(submission =>
            anyFieldMatches(submission.submission_data, dimensionValue)
          );
          console.log('📊 Dimension fallback (any-field) matched:', filteredData.length);
        }
        console.log('📊 After dimension filter:', filteredData.length);
      }

      // Apply group filter if exists (for heatmap column dimension)
      if (groupField && groupValue) {
        const beforeGroup = filteredData;
        filteredData = filteredData.filter(submission =>
          valueMatches(submission.submission_data, groupField, groupValue)
        );
        if (filteredData.length === 0) {
          filteredData = beforeGroup.filter(submission =>
            anyFieldMatches(submission.submission_data, groupValue)
          );
        }
        console.log('📊 After group filter:', filteredData.length);
      }

      // Apply any additional drill-down filters captured from the chart state
      // so the dialog records reflect every active filter, not just the
      // dimension of the bar that was clicked.
      if (additionalFilters && additionalFilters.length > 0) {
        additionalFilters.forEach(({ field, value }) => {
          if (!field || value === undefined || value === null || value === '') return;
          const before = filteredData;
          filteredData = filteredData.filter(submission =>
            valueMatches(submission.submission_data, field, String(value))
          );
          if (filteredData.length === 0) {
            filteredData = before.filter(submission =>
              anyFieldMatches(submission.submission_data, String(value))
            );
          }
        });
        console.log('📊 After additional drill filters:', filteredData.length);
      }

      setSubmissions(filteredData);
    } catch (error) {
      console.error('Error loading submissions:', error);
      setSubmissions([]);
    } finally {
      setLoading(false);
    }
  };


  const toggleExpanded = (submissionId: string) => {
    setExpandedSubmissions(prev => {
      const next = new Set(prev);
      if (next.has(submissionId)) {
        next.delete(submissionId);
      } else {
        next.add(submissionId);
      }
      return next;
    });
  };

  const formatFieldValue = (value: any): string => {
    if (value === null || value === undefined) return '-';
    if (typeof value === 'object') {
      if (Array.isArray(value)) return value.join(', ');
      return JSON.stringify(value);
    }
    return String(value);
  };

  // Get sortable fields (submission ref + display fields)
  const sortableFields = useMemo(() => {
    const fields: { value: string; label: string }[] = [
      { value: '_submission_ref', label: 'Submission ID' }
    ];
    
    displayFields.forEach(fieldId => {
      fields.push({
        value: fieldId,
        label: fieldLabels[fieldId] || fieldId
      });
    });
    
    return fields;
  }, [displayFields, fieldLabels]);

  // Filter and sort submissions
  const filteredAndSortedSubmissions = useMemo(() => {
    let result = [...submissions];
    
    // Apply search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(submission => {
        if (submission.submission_ref_id?.toLowerCase().includes(query)) return true;
        return Object.values(submission.submission_data).some(value => {
          // Use extractComparableValue for proper handling of currency, rating, slider, etc.
          const stringValue = extractComparableValue(value).toLowerCase();
          return stringValue.includes(query);
        });
      });
    }
    
    // Apply sorting
    result.sort((a, b) => {
      let aValue: any;
      let bValue: any;
      
      if (sortField === '_submission_ref') {
        aValue = a.submission_ref_id || '';
        bValue = b.submission_ref_id || '';
        // String comparison for submission ref
        const comparison = (aValue as string).localeCompare(bValue as string, undefined, { numeric: true, sensitivity: 'base' });
        return sortDirection === 'asc' ? comparison : -comparison;
      }
      
      aValue = a.submission_data[sortField];
      bValue = b.submission_data[sortField];
      
      // Handle null/undefined
      if (aValue == null && bValue == null) return 0;
      if (aValue == null) return sortDirection === 'asc' ? 1 : -1;
      if (bValue == null) return sortDirection === 'asc' ? -1 : 1;
      
      // Get field type for proper comparison
      const fieldType = fieldTypeMap[sortField] || '';
      
      // Numeric field types - use extractNumericValue for proper handling of currency, slider, rating
      const numericTypes = ['number', 'currency', 'slider', 'rating', 'calculation'];
      if (numericTypes.includes(fieldType)) {
        const aNum = extractNumericValue(aValue) ?? 0;
        const bNum = extractNumericValue(bValue) ?? 0;
        return sortDirection === 'asc' ? aNum - bNum : bNum - aNum;
      }
      
      // Date field types
      const dateTypes = ['date', 'datetime', 'datetime-local', 'time'];
      if (dateTypes.includes(fieldType)) {
        const aDate = new Date(aValue).getTime();
        const bDate = new Date(bValue).getTime();
        if (!isNaN(aDate) && !isNaN(bDate)) {
          return sortDirection === 'asc' ? aDate - bDate : bDate - aDate;
        }
      }
      
      // For address and other complex types, use extractComparableValue
      const aStr = extractComparableValue(aValue, fieldType).toLowerCase();
      const bStr = extractComparableValue(bValue, fieldType).toLowerCase();
      
      const comparison = aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: 'base' });
      return sortDirection === 'asc' ? comparison : -comparison;
    });
    
    return result;
  }, [submissions, searchQuery, sortField, sortDirection, fieldTypeMap]);

  const toggleSortDirection = () => {
    setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
  };

  const handleExport = (format: ExportFormat) => {
    if (filteredAndSortedSubmissions.length === 0) {
      toast({
        title: "No data to export",
        description: "There are no submissions to export.",
        variant: "destructive"
      });
      return;
    }

    try {
      // Prepare export data with flattened submission_data
      const exportRows = filteredAndSortedSubmissions.map(submission => {
        const row: Record<string, any> = {
          'Submission ID': submission.submission_ref_id || submission.id
        };
        
        // Add display fields if specified, otherwise add all submission_data fields
        if (displayFields.length > 0) {
          displayFields.forEach(fieldId => {
            const label = fieldLabels[fieldId] || fieldId;
            row[label] = formatFieldValue(submission.submission_data[fieldId]);
          });
        } else {
          Object.entries(submission.submission_data).forEach(([key, value]) => {
            row[key] = formatFieldValue(value);
          });
        }
        
        return row;
      });

      const filename = `submissions_${dimensionValue || 'all'}_${new Date().toISOString().split('T')[0]}`;
      exportData(exportRows, format, filename);
      
      toast({
        title: "Export successful",
        description: `Exported ${exportRows.length} submissions to ${format.toUpperCase()}`
      });
    } catch (error) {
      toast({
        title: "Export failed",
        description: "An error occurred while exporting data.",
        variant: "destructive"
      });
    }
  };

  const getDialogTitle = () => {
    let title = `Submissions`;
    if (dimensionLabel && dimensionValue) {
      title += ` - ${dimensionLabel}: ${dimensionValue}`;
    }
    if (groupLabel && groupValue) {
      title += ` - ${groupLabel}: ${groupValue}`;
    }
    return `${title} (${filteredAndSortedSubmissions.length}${searchQuery ? ` of ${submissions.length}` : ''})`;
  };

  const hasDisplayFields = displayFields.length > 0;

  // Render the horizontal table for display fields
  const renderFieldsTable = (submission: SubmissionRecord) => {
    if (!hasDisplayFields) return null;
    
    return (
      <div className="overflow-x-auto">
        <Table className="text-sm">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {displayFields.map((fieldId) => (
                <TableHead key={fieldId} className="h-8 px-3 text-xs font-medium whitespace-nowrap">
                  {fieldLabels[fieldId] || fieldId}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow className="hover:bg-transparent">
              {displayFields.map((fieldId) => {
                const value = submission.submission_data[fieldId];
                const formField = formFields.find(f => f.id === fieldId);
                const fieldType = fieldTypeMap[fieldId] || '';
                
                return (
                  <TableCell 
                    key={fieldId} 
                    className="px-3 py-2 max-w-[250px]"
                  >
                    {formField ? (
                      <FormDataCell 
                        value={value} 
                        fieldType={fieldType} 
                        field={formField}
                      />
                    ) : (
                      <span title={formatFieldValue(value)}>
                        {formatFieldValue(value)}
                      </span>
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          </TableBody>
        </Table>
      </div>
    );
  };

  const dialogContentClass = isFullScreen 
    ? "max-w-[95vw] w-[95vw] max-h-[95vh] h-[95vh]"
    : "max-w-3xl max-h-[80vh]";

  const scrollAreaClass = isFullScreen ? "h-[calc(95vh-220px)]" : "max-h-[50vh]";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={dialogContentClass}>
        <DialogHeader className="flex flex-row items-center justify-between pr-8">
          <DialogTitle className="flex-1">{getDialogTitle()}</DialogTitle>
          <Button
            variant="ghost"
            size="sm"
            className="size-8 p-0"
            onClick={() => setIsFullScreen(!isFullScreen)}
            title={isFullScreen ? "Exit full screen" : "Expand to full screen"}
          >
            {isFullScreen ? (
              <Minimize2 className="icon-md" />
            ) : (
              <Maximize2 className="icon-md" />
            )}
          </Button>
        </DialogHeader>
        
        {/* Search and Sort Controls */}
        <div className="flex gap-2 items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search across all fields..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>
          
          {/* Sort Controls */}
          <div className="flex items-center gap-1">
            <Select value={sortField} onValueChange={setSortField}>
              <SelectTrigger className="w-[160px] h-10">
                <div className="flex items-center gap-2">
                  <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
                  <SelectValue placeholder="Sort by..." />
                </div>
              </SelectTrigger>
              <SelectContent>
                {sortableFields.map(field => (
                  <SelectItem key={field.value} value={field.value}>
                    {field.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            
            <Button
              variant="outline"
              size="icon"
              onClick={toggleSortDirection}
              title={sortDirection === 'asc' ? 'Ascending' : 'Descending'}
              className="h-10 w-10"
            >
              {sortDirection === 'asc' ? (
                <ArrowUp className="icon-md" />
              ) : (
                <ArrowDown className="icon-md" />
              )}
            </Button>
          </div>

          {/* Export Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-10 px-3">
                <Download className="icon-md mr-2 text-module-knowledge" />
                Export
                <ChevronDown className="icon-md ml-1" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleExport('csv')}>
                <FileText className="icon-md mr-2" />
                Export to CSV
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleExport('excel')}>
                <FileSpreadsheet className="icon-md mr-2 text-module-reports" />
                Export to Excel
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <ScrollArea className={scrollAreaClass}>
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="icon-xl animate-spin text-muted-foreground" />
              <span className="ml-2 text-muted-foreground">Loading submissions...</span>
            </div>
          ) : filteredAndSortedSubmissions.length > 0 ? (
            <div className="space-y-2 p-1">
              {filteredAndSortedSubmissions.map((submission) => {
                const isExpanded = expandedSubmissions.has(submission.id);
                return (
                  <div
                    key={submission.id}
                    className="border border-border rounded-md overflow-hidden"
                  >
                    <div className="flex items-center justify-between p-3 hover:bg-muted/30">
                      <div className="flex items-center gap-2">
                        {hasDisplayFields && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="icon-xl p-0"
                            onClick={() => toggleExpanded(submission.id)}
                          >
                            {isExpanded ? (
                              <ChevronDown className="icon-md" />
                            ) : (
                              <ChevronRight className="icon-md" />
                            )}
                          </Button>
                        )}
                        <OpenLink to={`/submission/${submission.id}`} className="font-mono">
                          <SubmissionRefDisplay
                            submissionRefId={submission.submission_ref_id}
                            submissionId={submission.id}
                            variant="compact"
                            showFormPrefix={false}
                          />
                        </OpenLink>
                      </div>
                    </div>
                    
                    {hasDisplayFields && isExpanded && (
                      <div className="px-2 pb-3 pt-1 bg-muted/20 border-t border-border">
                        {renderFieldsTable(submission)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              {searchQuery ? 'No submissions match your search' : 'No submissions found for this criteria'}
            </div>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
