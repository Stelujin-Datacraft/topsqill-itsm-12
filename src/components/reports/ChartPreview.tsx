import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Edit, ArrowLeft, ChevronRight, Filter, RotateCcw, Layers, Eye } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, PieChart as RechartsPieChart, Pie, Cell, LineChart as RechartsLineChart, Line, AreaChart as RechartsAreaChart, Area, ScatterChart as RechartsScatterChart, Scatter, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, FunnelChart, Funnel, Treemap, ResponsiveContainer, Tooltip } from 'recharts';
import { useNavigate } from 'react-router-dom';
import { useReports } from '@/hooks/useReports';
import { useRecordsVersion } from '@/hooks/useRecordChanges';
import { useFormsData } from '@/hooks/useFormsData';
import { ChartConfig } from '@/types/reports';
import { colorSchemes } from './ChartColorThemes';
import { TableCellSubmissionsDialog } from './TableCellSubmissionsDialog';
import { HeatmapCell } from './HeatmapCell';
import { evaluateFilterCondition, evaluateSubmissionFilters } from '@/utils/filterUtils';
import { evaluateRecordFilter, isTypedRecordFilter, prepareRecordFilters, rememberSubmission } from '@/lib/record-filters';
import { useRecordFilterIdentity } from '@/lib/record-filter-identity';
import { filterNeedsIdentity } from '@/lib/typed-filters';
import { aggregateFilteredDrilldown, evaluateChartFilters } from '@/lib/record-filter-charts';
import { ChartExportButton } from './ChartExportButton';
import { ChartFit } from './ChartFit';
import { cartesianMargin, categoryAxisHeight, chartLegend, numericYAxisWidth, pieChartLayout, textYAxisWidth, xAxisTitle, yAxisTitle } from './chartAxis';
import { DRILLDOWN_BACK_ACTION } from './utils/drilldownState';
interface ChartPreviewProps {
  config: ChartConfig;
  onEdit?: () => void;
  hideControls?: boolean;
  onDrilldown?: (drilldownLevel: string, drilldownValue: string) => void;
  drilldownState?: {
    path: string[];
    values: string[];
  };
}
export function ChartPreview({
  config,
  onEdit,
  hideControls = false,
  onDrilldown,
  drilldownState
}: ChartPreviewProps) {
  const navigate = useNavigate();
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const filterIdentityVersion = useRecordFilterIdentity();
  const hasFixedData = Boolean((config as any).data);
  const recordsVersion = useRecordsVersion(
    hasFixedData ? null : config.formId,
    hasFixedData || !config.crossRefConfig?.enabled ? null : config.crossRefConfig.targetFormId,
  );
  const loadedRecordsVersionRef = useRef(recordsVersion);
  const chartUsesIdentityFilters = Boolean(config.filters?.some(f => filterNeedsIdentity(f.operator)));
  const [chartData, setChartData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [showFormFields, setShowFormFields] = useState(false);
  
  const [showDrilldownPanel, setShowDrilldownPanel] = useState(false);
  
  // Drilldown mode toggle: when ON, clicking chart performs drilldown; when OFF, shows records
  const [isDrilldownModeActive, setIsDrilldownModeActive] = useState(true);
  
  const [cellSubmissionsDialog, setCellSubmissionsDialog] = useState<{
    open: boolean;
    dimensionField: string;
    dimensionValue: string;
    groupField?: string;
    groupValue?: string;
    dimensionLabel?: string;
    groupLabel?: string;
    submissionId?: string;
    // Cross-reference drilldown support
    crossRefTargetFormId?: string;
    crossRefDisplayFields?: string[];
    crossRefLinkedIds?: string[];
    additionalFilters?: Array<{ field: string; value: string }>;
  }>({
    open: false,
    dimensionField: '',
    dimensionValue: '',
  });
  const {
    getFormSubmissionData,
    getChartData,
    getFormFields
  } = useReports();
  const {
    forms
  } = useFormsData();

  // State to hold directly fetched fields as fallback
  const [directlyFetchedFields, setDirectlyFetchedFields] = useState<any[]>([]);

  // Get current form and its fields from useFormsData for better reliability
  const currentForm = useMemo(() => {
    return forms.find(f => f.id === config.formId);
  }, [forms, config.formId]);
  
  // Use directly fetched fields as fallback when currentForm.fields is not available
  const formFields = useMemo(() => {
    const fieldsFromForm = currentForm?.fields || [];
    return fieldsFromForm.length > 0 ? fieldsFromForm : directlyFetchedFields;
  }, [currentForm, directlyFetchedFields]);

  // Stable key for currentForm fields to prevent unnecessary re-fetches
  const hasFormFields = currentForm?.fields && currentForm.fields.length > 0;
  
  // Fetch fields directly when config.formId changes and formFields is empty
  useEffect(() => {
    const fetchFieldsDirectly = async () => {
      if (config.formId && !hasFormFields) {
        try {
          const fields = await getFormFields(config.formId);
          if (fields && fields.length > 0) {
            setDirectlyFetchedFields(fields);
          }
        } catch (error) {
          // Error fetching fields directly - silent fail
        }
      }
    };
    fetchFieldsDirectly();
  }, [config.formId, hasFormFields, getFormFields]);

  // Use refs to avoid re-computing caches on every forms change
  const formsRef = useRef(forms);
  formsRef.current = forms;
  
  // Stable form IDs key to only recompute when forms list actually changes
  const formsKey = useMemo(() => forms.map(f => f.id).join(','), [forms]);
  
  // Memoized lookup maps for form and field names (performance optimization)
  const formNameCache = useMemo(() => {
    const cache = new Map<string, string>();
    formsRef.current.forEach(f => cache.set(f.id, f.name));
    return cache;
  }, [formsKey]);

  const fieldNameCache = useMemo(() => {
    const cache = new Map<string, string>();
    // Add fields from current form first (priority)
    formFields.forEach(f => cache.set(f.id, f.label || f.id));
    // Add fields from all forms (only if not already cached)
    formsRef.current.forEach(form => {
      form.fields?.forEach((f: any) => {
        if (!cache.has(f.id)) {
          cache.set(f.id, f.label || f.id);
        }
      });
    });
    return cache;
  }, [formFields, formsKey]);

  // Helper functions to get form and field names with caching
  const getFormName = (formId: string): string => {
    return formNameCache.get(formId) || formId;
  };

  const getFormFieldName = (fieldId: string | undefined | null): string => {
    // Guard against undefined/null fieldId
    if (!fieldId) return 'Unknown Field';
    
    // Handle prefixed field IDs from joined forms (e.g., "[FormName].fieldId")
    const prefixMatch = fieldId.match(/^\[(.+?)\]\.(.+)$/);
    if (prefixMatch) {
      const [, formName, originalFieldId] = prefixMatch;
      const fieldLabel = fieldNameCache.get(originalFieldId) || originalFieldId;
      return `${formName}: ${fieldLabel}`;
    }
    
    return fieldNameCache.get(fieldId) || fieldId;
  };

  const getFieldName = (fieldId: string): string => {
    return getFormFieldName(fieldId);
  };

  const getNormalizedDrilldownLevels = (): string[] => {
    // Grouping mode owns the hierarchy — levels come from Data → Grouping fields
    if (config.groupingMode && config.dimensions && config.dimensions.length > 0) {
      return config.dimensions.filter(Boolean);
    }
    return (config.drilldownConfig?.drilldownLevels?.length > 0 ? config.drilldownConfig.drilldownLevels : null) ||
      (config.drilldownConfig?.levels?.length > 0 ? config.drilldownConfig.levels : null) ||
      [];
  };

  const isHierarchyDrilldownEnabled = (): boolean => {
    if (config.groupingMode && (config.dimensions?.length || 0) > 0) return true;
    return !!config.drilldownConfig?.enabled;
  };

  /** Grouping always drills on click; otherwise honor the Drilldown Mode toggle. */
  const isDrilldownClickActive = (): boolean => {
    if (config.groupingMode) return true;
    return isDrilldownModeActive;
  };


  // Process cross-reference data for charts
  const processCrossReferenceData = async (
    submissions: any[],
    crossRefConfig: {
      enabled: boolean;
      crossRefFieldId: string;
      targetFormId: string;
      mode: 'count' | 'aggregate' | 'compare';
      targetMetricFieldId?: string;
      targetAggregation?: 'sum' | 'avg' | 'min' | 'max' | 'count';
      targetDimensionFieldId?: string;
      sourceLabelFieldId?: string;
      compareXFieldId?: string; // X-axis field for compare mode
      compareYFieldId?: string; // Y-axis field for compare mode
      sourceGroupByFieldId?: string;
      drilldownEnabled?: boolean;
      drilldownLevels?: string[];
      drilldownDisplayFields?: string[];
      _drilldownState?: {
        currentLevel: number;
        values: string[];
        currentDimensionField?: string;
      };
    }
  ): Promise<any[]> => {
    if (!crossRefConfig.crossRefFieldId || !crossRefConfig.targetFormId) {
      return [];
    }

    try {
      // Fetch all submissions from the target form
      const targetSubmissions = await getFormSubmissionData(crossRefConfig.targetFormId);
      
      // Also fetch target form fields for proper label resolution and option colors
      const targetFormFields = await getFormFields(crossRefConfig.targetFormId);
      const targetFieldLookup = new Map<string, string>();
      const targetFieldOptionsLookup = new Map<string, Map<string, { label: string; color?: string; image?: string }>>();
      
      targetFormFields?.forEach((field: any) => {
        targetFieldLookup.set(field.id, field.label || field.id);
        
        // Build options lookup for fields with options (select, radio, multi-select, etc.)
        if (field.options && Array.isArray(field.options)) {
          const optionsMap = new Map<string, { label: string; color?: string; image?: string }>();
          field.options.forEach((opt: any) => {
            const optValue = opt.value || opt.label || '';
            optionsMap.set(optValue, {
              label: opt.label || opt.value || optValue,
              color: opt.color,
              image: opt.image
            });
          });
          targetFieldOptionsLookup.set(field.id, optionsMap);
        }
      });

      if (!targetSubmissions || targetSubmissions.length === 0) {
        return [];
      }

      // Get drilldown state if available
      const drilldownState = crossRefConfig._drilldownState;
      const drilldownLevels = crossRefConfig.drilldownLevels || [];
      const drilldownValues = drilldownState?.values || [];
      
      // ORIGINAL BEHAVIOR: drilldownValues[0] = parentRefId, then field values
      // drilldownValues[0] = parentRefId (clicked parent's ID)
      // drilldownValues[1] = drilldownLevels[0] field value
      // drilldownValues[2] = drilldownLevels[1] field value
      // currentFieldLevel is offset by 1 to account for parentRefId at position 0
      const currentFieldLevel = drilldownValues.length > 0 ? drilldownValues.length - 1 : -1;
      // When currentFieldLevel = -1 (no drilling), show parent-level data (normal cross-ref result)
      // When currentFieldLevel = 0, show data grouped by drilldownLevels[0]
      // When currentFieldLevel = 1, show data grouped by drilldownLevels[1]
      const currentDimensionField = currentFieldLevel >= 0 ? drilldownLevels[currentFieldLevel] : undefined;
      
      // Determine if drilldown is actively being used (has levels and at least started drilling)
      const isDrilldownActive = crossRefConfig.drilldownEnabled && drilldownLevels.length > 0;

      // Build a lookup map: submission_ref_id -> target submissions
      const targetByRefId = new Map<string, any[]>();
      targetSubmissions.forEach((sub: any) => {
        const refId = sub.submission_ref_id;
        if (refId) {
          if (!targetByRefId.has(refId)) {
            targetByRefId.set(refId, []);
          }
          targetByRefId.get(refId)!.push(sub);
        }
      });

      // Process each parent submission
      const result: any[] = [];
      
      // Collect ALL linked submissions across all parents for drilldown grouping
      let allLinkedSubmissions: any[] = [];

      // For source grouping: group parents by sourceGroupByFieldId
      const sourceGroupByField = crossRefConfig.sourceGroupByFieldId;
      const groupedBySource: Map<string, {
        groupValue: string;
        linkedSubmissions: any[];
        parentIds: string[];
        parentRefIds: string[];
      }> = new Map();

      submissions.forEach(parentSub => {
        const crossRefValue = parentSub.submission_data?.[crossRefConfig.crossRefFieldId];
        
        // Normalize cross-reference value to array of ref IDs
        let linkedRefIds: string[] = [];
        if (typeof crossRefValue === 'string') {
          linkedRefIds = crossRefValue.split(',').map(s => s.trim()).filter(Boolean);
        } else if (Array.isArray(crossRefValue)) {
          linkedRefIds = crossRefValue.flatMap(v => {
            if (typeof v === 'string') return v.split(',').map(s => s.trim());
            if (v?.submission_ref_id) return [v.submission_ref_id];
            return [];
          }).filter(Boolean);
        } else if (crossRefValue?.submission_ref_id) {
          linkedRefIds = [crossRefValue.submission_ref_id];
        }

        // Get all linked target submissions (deduplicated by ID)
        const linkedSubmissionMap = new Map<string, any>();
        linkedRefIds.forEach(refId => {
          const matches = targetByRefId.get(refId) || [];
          matches.forEach(sub => {
            if (!linkedSubmissionMap.has(sub.id)) {
              linkedSubmissionMap.set(sub.id, sub);
            }
          });
        });
        const linkedSubmissions = Array.from(linkedSubmissionMap.values());
        
        // NOTE: Drilldown filtering is NOT done here at the per-parent level
        // The drilldown filtering is handled AFTER allLinkedSubmissions is populated,
        // because the first drilldown click filters by parent (parentRefId), 
        // and subsequent clicks filter by field values across ALL linked submissions
        
        // Add to all linked submissions for drilldown grouping
        allLinkedSubmissions.push(...linkedSubmissions.map(sub => ({
          ...sub,
          _parentId: parentSub.id,
          _parentRefId: parentSub.submission_ref_id
        })));

        // If source grouping is enabled, collect by group
        if (sourceGroupByField && crossRefConfig.mode !== 'compare') {
          const groupVal = parentSub.submission_data?.[sourceGroupByField];
          const groupKey = typeof groupVal === 'object' 
            ? JSON.stringify(groupVal) 
            : String(groupVal || 'Unknown');
          
          if (!groupedBySource.has(groupKey)) {
            groupedBySource.set(groupKey, {
              groupValue: groupKey,
              linkedSubmissions: [],
              parentIds: [],
              parentRefIds: []
            });
          }
          
          const group = groupedBySource.get(groupKey)!;
          group.linkedSubmissions.push(...linkedSubmissions);
          group.parentIds.push(parentSub.id);
          if (parentSub.submission_ref_id) {
            group.parentRefIds.push(parentSub.submission_ref_id);
          }
          return; // Don't process individually when grouping
        }

        if (crossRefConfig.mode === 'count') {
          // Count mode: count linked records
          const dimensionValue = crossRefConfig.targetDimensionFieldId
            ? linkedSubmissions.reduce((acc, sub) => {
                const dimVal = sub.submission_data?.[crossRefConfig.targetDimensionFieldId!] || 'Unknown';
                const key = typeof dimVal === 'object' ? JSON.stringify(dimVal) : String(dimVal);
                acc[key] = (acc[key] || 0) + 1;
                return acc;
              }, {} as Record<string, number>)
            : { count: linkedSubmissions.length };

          if (crossRefConfig.targetDimensionFieldId) {
            // Multiple data points per parent (grouped by dimension)
            // Get options lookup for the dimension field
            const dimFieldOptions = targetFieldOptionsLookup.get(crossRefConfig.targetDimensionFieldId);
            
            Object.entries(dimensionValue).forEach(([dimVal, count]) => {
              // Look up option color if available
              const optionInfo = dimFieldOptions?.get(dimVal);
              
              result.push({
                name: optionInfo?.label || dimVal,
                value: count,
                count: count,
                parentId: parentSub.id,
                parentRefId: parentSub.submission_ref_id,
                _linkedSubmissionIds: linkedSubmissions.map(s => s.id),
                _optionColor: optionInfo?.color,
                _optionImage: optionInfo?.image
              });
            });
          } else {
            // Single data point per parent - use sourceLabelFieldId if available
            const labelValue = crossRefConfig.sourceLabelFieldId 
              ? parentSub.submission_data?.[crossRefConfig.sourceLabelFieldId]
              : null;
            const displayName = labelValue 
              ? (typeof labelValue === 'object' ? JSON.stringify(labelValue) : String(labelValue))
              : (parentSub.submission_ref_id || parentSub.id.slice(0, 8));
            
            result.push({
              name: displayName,
              value: linkedSubmissions.length,
              count: linkedSubmissions.length,
              parentId: parentSub.id,
              parentRefId: parentSub.submission_ref_id,
              _linkedSubmissionIds: linkedSubmissions.map(s => s.id)
            });
          }
        } else if (crossRefConfig.mode === 'compare') {
          // Compare mode: X/Y axis style comparison like normal compare mode
          if (!crossRefConfig.compareXFieldId || !crossRefConfig.compareYFieldId) {
            return;
          }

          // Get field labels from target form lookup
          const xFieldLabel = targetFieldLookup.get(crossRefConfig.compareXFieldId) || crossRefConfig.compareXFieldId;
          const yFieldLabel = targetFieldLookup.get(crossRefConfig.compareYFieldId) || crossRefConfig.compareYFieldId;

          // Use sourceLabelFieldId if available for better labels
          const labelValue = crossRefConfig.sourceLabelFieldId 
            ? parentSub.submission_data?.[crossRefConfig.sourceLabelFieldId]
            : null;
          const displayName = labelValue 
            ? (typeof labelValue === 'object' ? JSON.stringify(labelValue) : String(labelValue))
            : (parentSub.submission_ref_id || parentSub.id.slice(0, 8));

          // Process each linked submission as a separate data point for text compare
          linkedSubmissions.forEach((sub) => {
            const xVal = sub.submission_data?.[crossRefConfig.compareXFieldId!];
            const yVal = sub.submission_data?.[crossRefConfig.compareYFieldId!];
            
            // Check if X and Y are text types
            const isXText = typeof xVal === 'string' && isNaN(Number(xVal));
            const isYText = typeof yVal === 'string' && isNaN(Number(yVal));
            
            // Get display values (text or number)
            const xDisplay = isXText ? String(xVal || 'Unknown') : 
              (typeof xVal === 'number' ? xVal : 
                (typeof xVal === 'object' && xVal?.amount ? Number(xVal.amount) : Number(xVal) || 0));
            
            const yDisplay = isYText ? String(yVal || 'Unknown') : 
              (typeof yVal === 'number' ? yVal : 
                (typeof yVal === 'object' && yVal?.amount ? Number(yVal.amount) : Number(yVal) || 0));
            
            // Get option colors for X and Y values if they're from option fields
            const xFieldOptions = targetFieldOptionsLookup.get(crossRefConfig.compareXFieldId!);
            const yFieldOptions = targetFieldOptionsLookup.get(crossRefConfig.compareYFieldId!);
            const xOptionInfo = xFieldOptions?.get(String(xVal));
            const yOptionInfo = yFieldOptions?.get(String(yVal));
            
            // When showRecordsSeparately is enabled, prefix the name with parent display name
            // This allows bars to be grouped by parent record in the chart
            const showSeparately = (crossRefConfig as any).showRecordsSeparately || false;
            const baseName = xOptionInfo?.label || String(xDisplay);
            const chartName = showSeparately ? `${displayName}|${baseName}` : baseName;
            
            result.push({
              name: chartName,
              // For xRaw/yRaw: preserve numeric values as numbers, only convert text to strings
              xRaw: isXText ? (xOptionInfo?.label || String(xDisplay)) : xDisplay,
              yRaw: isYText ? (yOptionInfo?.label || String(yDisplay)) : yDisplay,
              x: isXText ? 0 : Number(xDisplay) || 0,
              y: isYText ? 0 : Number(yDisplay) || 0,
              value: isYText ? 1 : (Number(yDisplay) || 0), // For text Y, use count of 1
              xFieldId: crossRefConfig.compareXFieldId,
              yFieldId: crossRefConfig.compareYFieldId,
              xFieldLabel: xFieldLabel, // Include resolved field labels
              yFieldLabel: yFieldLabel,
              parentId: String(parentSub.id),
              parentRefId: String(parentSub.submission_ref_id || ''),
              parentDisplayName: displayName, // Store parent name for reference
              linkedSubmissionId: sub.id,
              _isCrossRefCompare: true,
              _hasTextX: isXText,
              _hasTextY: isYText,
              _linkedSubmissionIds: [sub.id],
              _xOptionColor: xOptionInfo?.color,
              _yOptionColor: yOptionInfo?.color,
              _xOptionImage: xOptionInfo?.image,
              _yOptionImage: yOptionInfo?.image,
              _showRecordsSeparately: showSeparately
            });
          });
        } else {
          // Aggregate mode
          if (!crossRefConfig.targetMetricFieldId) {
            return;
          }

          const aggregation = crossRefConfig.targetAggregation || 'sum';
          
          // Extract numeric values from linked submissions
          const values = linkedSubmissions
            .map(sub => {
              const val = sub.submission_data?.[crossRefConfig.targetMetricFieldId!];
              if (typeof val === 'number') return val;
              if (typeof val === 'object' && val?.amount) return Number(val.amount) || 0;
              return Number(val) || 0;
            })
            .filter(v => !isNaN(v));

          let aggregatedValue = 0;
          if (values.length > 0) {
            switch (aggregation) {
              case 'sum':
                aggregatedValue = values.reduce((a, b) => a + b, 0);
                break;
              case 'avg':
                aggregatedValue = values.reduce((a, b) => a + b, 0) / values.length;
                break;
              case 'min':
                aggregatedValue = Math.min(...values);
                break;
              case 'max':
                aggregatedValue = Math.max(...values);
                break;
              case 'count':
                aggregatedValue = values.length;
                break;
            }
          }

          if (crossRefConfig.targetDimensionFieldId) {
            // Group by dimension in target form
            const groupedValues: Record<string, number[]> = {};
            linkedSubmissions.forEach(sub => {
              const dimVal = sub.submission_data?.[crossRefConfig.targetDimensionFieldId!] || 'Unknown';
              const key = typeof dimVal === 'object' ? JSON.stringify(dimVal) : String(dimVal);
              const val = sub.submission_data?.[crossRefConfig.targetMetricFieldId!];
              const numVal = typeof val === 'number' ? val : (typeof val === 'object' && val?.amount ? Number(val.amount) : Number(val)) || 0;
              
              if (!groupedValues[key]) groupedValues[key] = [];
              groupedValues[key].push(numVal);
            });

            Object.entries(groupedValues).forEach(([dimVal, vals]) => {
              let aggVal = 0;
              if (vals.length > 0) {
                switch (aggregation) {
                  case 'sum':
                    aggVal = vals.reduce((a, b) => a + b, 0);
                    break;
                  case 'avg':
                    aggVal = vals.reduce((a, b) => a + b, 0) / vals.length;
                    break;
                  case 'min':
                    aggVal = Math.min(...vals);
                    break;
                  case 'max':
                    aggVal = Math.max(...vals);
                    break;
                  case 'count':
                    aggVal = vals.length;
                    break;
                }
              }
              result.push({
                name: dimVal,
                value: aggVal,
                [crossRefConfig.targetMetricFieldId!]: aggVal,
                parentId: parentSub.id,
                parentRefId: parentSub.submission_ref_id,
                _linkedSubmissionIds: linkedSubmissions.map(s => s.id)
              });
            });
          } else {
            // Use sourceLabelFieldId if available for better labels
            const labelValue = crossRefConfig.sourceLabelFieldId 
              ? parentSub.submission_data?.[crossRefConfig.sourceLabelFieldId]
              : null;
            const displayName = labelValue 
              ? (typeof labelValue === 'object' ? JSON.stringify(labelValue) : String(labelValue))
              : (parentSub.submission_ref_id || parentSub.id.slice(0, 8));
            
            result.push({
              name: displayName,
              value: aggregatedValue,
              [crossRefConfig.targetMetricFieldId!]: aggregatedValue,
              parentId: parentSub.id,
              parentRefId: parentSub.submission_ref_id,
              _linkedSubmissionIds: linkedSubmissions.map(s => s.id)
            });
          }
        }
      });

      // Process source-grouped data if sourceGroupByField is set
      if (sourceGroupByField && crossRefConfig.mode !== 'compare' && groupedBySource.size > 0) {
        groupedBySource.forEach((group, groupKey) => {
          const linkedSubmissions = group.linkedSubmissions;
          
          if (crossRefConfig.mode === 'count') {
            // Count mode: count total linked records for this group
            if (crossRefConfig.targetDimensionFieldId) {
              // Group by dimension within this source group
              const dimensionCounts: Record<string, number> = {};
              linkedSubmissions.forEach(sub => {
                const dimVal = sub.submission_data?.[crossRefConfig.targetDimensionFieldId!] || 'Unknown';
                const key = typeof dimVal === 'object' ? JSON.stringify(dimVal) : String(dimVal);
                dimensionCounts[key] = (dimensionCounts[key] || 0) + 1;
              });
              
              Object.entries(dimensionCounts).forEach(([dimVal, count]) => {
                const dimFieldOptions = targetFieldOptionsLookup.get(crossRefConfig.targetDimensionFieldId!);
                const optionInfo = dimFieldOptions?.get(dimVal);
                result.push({
                  name: `${groupKey} - ${optionInfo?.label || dimVal}`,
                  value: count,
                  count: count,
                  sourceGroup: groupKey,
                  parentId: group.parentIds[0] || '',
                  parentRefId: group.parentRefIds[0] || '',
                  _linkedSubmissionIds: linkedSubmissions.map(s => s.id),
                  _allParentIds: group.parentIds,
                  _allParentRefIds: group.parentRefIds,
                  _optionColor: optionInfo?.color,
                  _optionImage: optionInfo?.image
                });
              });
            } else {
              result.push({
                name: groupKey,
                value: linkedSubmissions.length,
                count: linkedSubmissions.length,
                sourceGroup: groupKey,
                parentId: group.parentIds[0] || '',
                parentRefId: group.parentRefIds[0] || '',
                _linkedSubmissionIds: linkedSubmissions.map(s => s.id),
                _allParentIds: group.parentIds,
                _allParentRefIds: group.parentRefIds
              });
            }
          } else if (crossRefConfig.mode === 'aggregate' && crossRefConfig.targetMetricFieldId) {
            // Aggregate mode: aggregate metric values
            const aggregation = crossRefConfig.targetAggregation || 'sum';
            const values = linkedSubmissions
              .map(sub => {
                const val = sub.submission_data?.[crossRefConfig.targetMetricFieldId!];
                if (typeof val === 'number') return val;
                if (typeof val === 'object' && val?.amount) return Number(val.amount) || 0;
                return Number(val) || 0;
              })
              .filter(v => !isNaN(v));

            let aggregatedValue = 0;
            if (values.length > 0) {
              switch (aggregation) {
                case 'sum':
                  aggregatedValue = values.reduce((a, b) => a + b, 0);
                  break;
                case 'avg':
                  aggregatedValue = values.reduce((a, b) => a + b, 0) / values.length;
                  break;
                case 'min':
                  aggregatedValue = Math.min(...values);
                  break;
                case 'max':
                  aggregatedValue = Math.max(...values);
                  break;
                case 'count':
                  aggregatedValue = values.length;
                  break;
              }
            }

            if (crossRefConfig.targetDimensionFieldId) {
              // Group by dimension within this source group
              const groupedValues: Record<string, number[]> = {};
              linkedSubmissions.forEach(sub => {
                const dimVal = sub.submission_data?.[crossRefConfig.targetDimensionFieldId!] || 'Unknown';
                const key = typeof dimVal === 'object' ? JSON.stringify(dimVal) : String(dimVal);
                const val = sub.submission_data?.[crossRefConfig.targetMetricFieldId!];
                const numVal = typeof val === 'number' ? val : (typeof val === 'object' && val?.amount ? Number(val.amount) : Number(val)) || 0;
                if (!groupedValues[key]) groupedValues[key] = [];
                groupedValues[key].push(numVal);
              });

              Object.entries(groupedValues).forEach(([dimVal, vals]) => {
                let aggVal = 0;
                if (vals.length > 0) {
                  switch (aggregation) {
                    case 'sum': aggVal = vals.reduce((a, b) => a + b, 0); break;
                    case 'avg': aggVal = vals.reduce((a, b) => a + b, 0) / vals.length; break;
                    case 'min': aggVal = Math.min(...vals); break;
                    case 'max': aggVal = Math.max(...vals); break;
                    case 'count': aggVal = vals.length; break;
                  }
                }
                const dimFieldOptions = targetFieldOptionsLookup.get(crossRefConfig.targetDimensionFieldId!);
                const optionInfo = dimFieldOptions?.get(dimVal);
                result.push({
                  name: `${groupKey} - ${optionInfo?.label || dimVal}`,
                  value: aggVal,
                  [crossRefConfig.targetMetricFieldId!]: aggVal,
                  sourceGroup: groupKey,
                  parentId: group.parentIds[0] || '',
                  parentRefId: group.parentRefIds[0] || '',
                  _linkedSubmissionIds: linkedSubmissions.map(s => s.id),
                  _allParentIds: group.parentIds,
                  _allParentRefIds: group.parentRefIds,
                  _optionColor: optionInfo?.color,
                  _optionImage: optionInfo?.image
                });
              });
            } else {
              result.push({
                name: groupKey,
                value: aggregatedValue,
                [crossRefConfig.targetMetricFieldId!]: aggregatedValue,
                sourceGroup: groupKey,
                parentId: group.parentIds[0] || '',
                parentRefId: group.parentRefIds[0] || '',
                _linkedSubmissionIds: linkedSubmissions.map(s => s.id),
                _allParentIds: group.parentIds,
                _allParentRefIds: group.parentRefIds
              });
            }
          }
        });
      }

      // DRILLDOWN GROUPING: Only group by drilldown field AFTER user has clicked on a parent
      // hasStartedDrilling means drilldownValues has at least the parentRefId
      const hasStartedDrilling = drilldownValues.length > 0;
      
      // Apply drilldown filtering to allLinkedSubmissions
      let filteredLinkedSubmissions = [...allLinkedSubmissions];
      if (hasStartedDrilling && drilldownValues.length > 0) {
        // First drilldown value is ALWAYS the parentRefId (clicked bar's parent)
        const selectedParentRefId = drilldownValues[0];
        filteredLinkedSubmissions = filteredLinkedSubmissions.filter(sub => 
          sub._parentRefId === selectedParentRefId
        );
        
        // Subsequent drilldown values filter by actual field values
        // drilldownValues[1] corresponds to drilldownLevels[0], drilldownValues[2] to drilldownLevels[1], etc.
        for (let i = 1; i < drilldownValues.length; i++) {
          const levelFieldId = drilldownLevels[i - 1]; // Offset by 1 because drilldownValues[0] is parentRefId
          const expectedValue = drilldownValues[i];
          // Check for null/undefined explicitly - don't use !expectedValue which treats 0 and "" as falsy
          if (!levelFieldId || expectedValue === null || expectedValue === undefined) continue;
          
          // Normalize expectedValue to string for consistent comparison
          const normalizedExpectedValue = typeof expectedValue === 'object' 
            ? JSON.stringify(expectedValue) 
            : String(expectedValue);
          
          filteredLinkedSubmissions = filteredLinkedSubmissions.filter(sub => {
            const fieldValue = sub.submission_data?.[levelFieldId];
            // Handle array fields - check if expectedValue is in the array
            if (Array.isArray(fieldValue)) {
              return fieldValue.some(v => {
                // Properly handle numeric values including 0 in arrays
                const strVal = typeof v === 'object' ? JSON.stringify(v) : (v === null || v === undefined ? '' : String(v));
                return strVal === normalizedExpectedValue;
              });
            }
            // Properly handle numeric values including 0 - don't use || which treats 0 as falsy
            const normalizedFieldValue = typeof fieldValue === 'object' 
              ? JSON.stringify(fieldValue) 
              : (fieldValue === null || fieldValue === undefined ? '' : String(fieldValue));
            return normalizedFieldValue === normalizedExpectedValue;
          });
        }
        
        // Deduplicate by submission ID
        const seenIds = new Set<string>();
        filteredLinkedSubmissions = filteredLinkedSubmissions.filter(sub => {
          if (seenIds.has(sub.id)) return false;
          seenIds.add(sub.id);
          return true;
        });
      }
      
      // Show drilldown-grouped data only AFTER user has clicked on a parent (hasStartedDrilling)
      // AND when there's a valid dimension field to group by (currentFieldLevel within bounds)
      if (isDrilldownActive && currentDimensionField && hasStartedDrilling && currentFieldLevel < drilldownLevels.length) {
        // Get field options for the current drilldown field
        const dimFieldOptions = targetFieldOptionsLookup.get(currentDimensionField);
        
        // Group FILTERED linked submissions by the current drilldown field
        const groupedByDrilldownField: Record<string, { 
          count: number;
          value: number;
          linkedSubmissionIds: string[];
          parentIds: string[];
          parentRefIds: string[];
        }> = {};
        // Use allLinkedSubmissions for initial view (no filtering), filteredLinkedSubmissions after drilling starts
        const submissionsToGroup = hasStartedDrilling ? filteredLinkedSubmissions : allLinkedSubmissions;
        
        submissionsToGroup.forEach(sub => {
          let fieldVal = sub.submission_data?.[currentDimensionField];
          
          // Handle array/multi-select fields - each value gets its own group
          const valuesToProcess: string[] = [];
          if (Array.isArray(fieldVal)) {
            fieldVal.forEach(v => {
              // Properly handle numeric values including 0 in arrays
              const strVal = typeof v === 'object' ? JSON.stringify(v) : (v === null || v === undefined ? 'Unknown' : String(v));
              valuesToProcess.push(strVal);
            });
          } else {
            // Properly handle numeric values including 0 - check explicitly for null/undefined
            const strVal = fieldVal === null || fieldVal === undefined 
              ? 'Unknown' 
              : (typeof fieldVal === 'object' ? JSON.stringify(fieldVal) : String(fieldVal));
            valuesToProcess.push(strVal);
          }
          
          // Process each value (usually just one, unless multi-select)
          valuesToProcess.forEach(key => {
            if (!groupedByDrilldownField[key]) {
              groupedByDrilldownField[key] = {
                count: 0,
                value: 0,
                linkedSubmissionIds: [],
                parentIds: [],
                parentRefIds: []
              };
            }
            
            groupedByDrilldownField[key].count += 1;
            // Avoid duplicate submission IDs in the same group
            if (!groupedByDrilldownField[key].linkedSubmissionIds.includes(sub.id)) {
              groupedByDrilldownField[key].linkedSubmissionIds.push(sub.id);
            }
            if (sub._parentId && !groupedByDrilldownField[key].parentIds.includes(String(sub._parentId))) {
              groupedByDrilldownField[key].parentIds.push(String(sub._parentId));
            }
            if (sub._parentRefId && !groupedByDrilldownField[key].parentRefIds.includes(String(sub._parentRefId))) {
              groupedByDrilldownField[key].parentRefIds.push(String(sub._parentRefId));
            }
            
            // For aggregate mode, also accumulate metric values
            if (crossRefConfig.mode === 'aggregate' && crossRefConfig.targetMetricFieldId) {
              const metricVal = sub.submission_data?.[crossRefConfig.targetMetricFieldId];
              const numVal = typeof metricVal === 'number' ? metricVal : 
                (typeof metricVal === 'object' && metricVal?.amount ? Number(metricVal.amount) : Number(metricVal)) || 0;
              groupedByDrilldownField[key].value += numVal;
            } else {
              // For count mode, value equals count
              groupedByDrilldownField[key].value = groupedByDrilldownField[key].count;
            }
          });
        });
        
        // Convert to result array
        const drilldownResult = Object.entries(groupedByDrilldownField).map(([name, data]) => {
          const optionInfo = dimFieldOptions?.get(name);
          return {
            name: optionInfo?.label || name,
            value: data.value,
            count: data.count,
            parentId: data.parentIds[0] || '',
            parentRefId: data.parentRefIds[0] || '',
            _linkedSubmissionIds: [...new Set(data.linkedSubmissionIds)],
            _allParentIds: data.parentIds,
            _allParentRefIds: data.parentRefIds,
            _optionColor: optionInfo?.color,
            _optionImage: optionInfo?.image,
            _drilldownField: currentDimensionField,
            _drilldownValue: name // Store the raw value for filtering on next click
          };
        });
        
        console.log('📊 Cross-ref drilldown result:', {
          currentFieldLevel,
          currentDimensionField,
          filteredCount: filteredLinkedSubmissions.length,
          groupedCount: Object.keys(groupedByDrilldownField).length,
          resultCount: drilldownResult.length
        });
        
        return drilldownResult;
      }

      // If grouped by dimension, aggregate across all parents - preserve IDs for drilldown
      if (crossRefConfig.targetDimensionFieldId && result.length > 0) {
        const aggregatedByDimension: Record<string, { 
          value: number; 
          count: number; 
          parentIds: string[];
          parentRefIds: string[];
          linkedSubmissionIds: string[];
        }> = {};
        result.forEach(item => {
          if (!aggregatedByDimension[item.name]) {
            aggregatedByDimension[item.name] = { 
              value: 0, 
              count: 0,
              parentIds: [],
              parentRefIds: [],
              linkedSubmissionIds: []
            };
          }
          aggregatedByDimension[item.name].value += item.value;
          aggregatedByDimension[item.name].count += 1;
          // Collect all parent and linked IDs for drilldown
          if (item.parentId) aggregatedByDimension[item.name].parentIds.push(String(item.parentId));
          if (item.parentRefId) aggregatedByDimension[item.name].parentRefIds.push(String(item.parentRefId));
          if (item._linkedSubmissionIds) {
            aggregatedByDimension[item.name].linkedSubmissionIds.push(...item._linkedSubmissionIds);
          }
        });

        return Object.entries(aggregatedByDimension).map(([name, data]) => ({
          name,
          value: data.value,
          count: data.count,
          // Use first parentId for drilldown reference, store all for potential future use
          parentId: data.parentIds[0] || '',
          parentRefId: data.parentRefIds[0] || '',
          _linkedSubmissionIds: [...new Set(data.linkedSubmissionIds)], // Deduplicate
          _allParentIds: data.parentIds,
          _allParentRefIds: data.parentRefIds
        }));
      }

      return result;
    } catch (error) {
      return [];
    }
  };

  // Transform cross-reference data to match the expected format for each chart type
  const transformCrossRefDataForChartType = (crossRefData: any[], chartType: string): any[] => {
    if (!crossRefData || crossRefData.length === 0) return [];
    
    // Check if this is cross-ref compare mode with text fields - apply encoded legend transformation
    const hasTextCompare = crossRefData.some(item => item._isCrossRefCompare && (item._hasTextX || item._hasTextY));
    
    if (hasTextCompare) {
      // Get X/Y field names from pre-resolved labels in data
      const xFieldName = crossRefData[0]?.xFieldLabel || 'X Field';
      const yFieldName = crossRefData[0]?.yFieldLabel || 'Y Field';
      
      // Build unique legend mapping for Y text values with option colors
      const yColorLookup = new Map<string, string | undefined>();
      crossRefData.forEach(item => {
        if (item.yRaw && item._yOptionColor) {
          yColorLookup.set(String(item.yRaw), item._yOptionColor);
        }
      });
      
      const uniqueYValues = new Set<string>();
      crossRefData.forEach(item => {
        if (item.yRaw) uniqueYValues.add(String(item.yRaw));
      });
      const legendMapping = Array.from(uniqueYValues).map((label, index) => ({
        number: index + 1,
        label: label,
        color: yColorLookup.get(label) // Include option color if available
      }));
      
      // Create legend lookup for encoding
      const legendLookup = new Map<string, number>();
      legendMapping.forEach(({ number, label }) => {
        legendLookup.set(label, number);
      });
      
      // Transform data to encoded format
      return crossRefData.map(item => ({
        name: item.name || item.xRaw || 'Unknown',
        xRaw: item.xRaw,
        yRaw: item.yRaw,
        rawYValue: item.yRaw,
        rawSecondaryValue: item.yRaw,
        encodedValue: legendLookup.get(String(item.yRaw)) || 0,
        value: legendLookup.get(String(item.yRaw)) || 0,
        xFieldName: xFieldName,
        yFieldName: yFieldName,
        parentId: item.parentId,
        parentRefId: item.parentRefId,
        _linkedSubmissionIds: item._linkedSubmissionIds,
        _legendMapping: legendMapping,
        _isCompareEncoded: true,
        _isCrossRefCompare: true,
        _yOptionColor: item._yOptionColor,
        _xOptionColor: item._xOptionColor
      }));
    }
    
    // For scatter/bubble/heatmap, always ensure x, y properties exist
    if (chartType === 'scatter' || chartType === 'bubble') {
      // Scatter/Bubble charts need { x, y, name } format
      return crossRefData.map((item, index) => ({
        ...item,
        x: item.x !== undefined ? item.x : index + 1, // Use sequential index as X coordinate if not present
        y: item.y !== undefined ? item.y : (item.value || 0),
        xRaw: item.xRaw || item.name || `Record ${index + 1}`,
        yRaw: item.yRaw || String(item.value || 0),
        name: item.name || `Point ${index + 1}`,
        xFieldName: item.xFieldName || 'Record',
        yFieldName: item.yFieldName || 'Value'
      }));
    }
    
    if (chartType === 'heatmap') {
      // Heatmap in compare mode expects { x, y, value } format
      // Transform to use x (category), y (fixed column), and value
      return crossRefData.map((item, index) => ({
        ...item,
        x: item.x !== undefined ? item.x : index + 1,
        y: item.y !== undefined ? item.y : (item.value || 0),
        xRaw: item.xRaw || item.name || `Record ${index + 1}`,
        yRaw: item.yRaw || String(item.value || 0),
        value: item.value || item.y || 0,
        name: item.name || `Point ${index + 1}`,
        xFieldName: item.xFieldName || 'Record',
        yFieldName: item.yFieldName || 'Value'
      }));
    }
    
    switch (chartType) {
      case 'bar':
      case 'column':
      case 'pie':
      case 'donut':
        // These chart types work with { name, value } format - no transformation needed
        return crossRefData;
      
      case 'line':
      case 'area':
        // Line/Area charts use the same { name, value } format for single series
        // The data is already in the correct format
        return crossRefData;
      
      default:
        return crossRefData;
    }
  };

  // Create stable string representation of drilldown values to prevent unnecessary re-renders
  const drilldownValuesKey = useMemo(() => 
    JSON.stringify(drilldownState?.values || []), 
    [drilldownState?.values]
  );

  // Create stable string representations of array/object dependencies to prevent unnecessary re-renders
  useEffect(() => {
    const seconds = Number((config as any).refreshInterval) || 0;
    if (seconds <= 0) return;
    const timer = window.setInterval(() => setRefreshTick((tick) => tick + 1), seconds * 1000);
    return () => window.clearInterval(timer);
  }, [(config as any).refreshInterval]);

  const configDependencyKey = useMemo(() => {
    return JSON.stringify({
      refreshTick,
      formId: config.formId,
      dimensions: config.dimensions,
      metrics: config.metrics,
      filters: config.filters,
      xAxis: config.xAxis,
      yAxis: config.yAxis,
      aggregation: config.aggregation,
      aggregationType: config.aggregationType,
      groupByField: config.groupByField,
      compareMode: config.compareMode,
      groupingMode: config.groupingMode,
      aggregationEnabled: config.aggregationEnabled,
      drilldownEnabled: config.drilldownConfig?.enabled,
      drilldownLevels: config.drilldownConfig?.drilldownLevels || config.drilldownConfig?.levels,
      drilldownValuesKey, // Use stable string key instead of array reference
      sampleData: (config as any).data,
      crossRefEnabled: config.crossRefConfig?.enabled,
      crossRefFieldId: config.crossRefConfig?.crossRefFieldId,
      crossRefMode: config.crossRefConfig?.mode,
      crossRefMetricFieldId: config.crossRefConfig?.targetMetricFieldId,
      crossRefDimensionFieldId: config.crossRefConfig?.targetDimensionFieldId,
      crossRefDrilldownEnabled: config.crossRefConfig?.drilldownEnabled,
      crossRefDrilldownLevels: config.crossRefConfig?.drilldownLevels,
      chartType: config.chartType || config.type,
    });
  }, [
    config.formId,
    config.dimensions,
    config.metrics,
    config.filters,
    config.xAxis,
    config.yAxis,
    config.aggregation,
    config.aggregationType,
    config.groupByField,
    config.compareMode,
    config.groupingMode,
    config.aggregationEnabled,
    config.drilldownConfig?.enabled,
    config.drilldownConfig?.drilldownLevels,
    config.drilldownConfig?.levels,
    config.crossRefConfig?.enabled,
    config.crossRefConfig?.crossRefFieldId,
    config.crossRefConfig?.mode,
    config.crossRefConfig?.targetMetricFieldId,
    config.crossRefConfig?.targetDimensionFieldId,
    config.crossRefConfig?.drilldownEnabled,
    config.crossRefConfig?.drilldownLevels,
    config.chartType,
    config.type,
    drilldownValuesKey // Use stable string key
  ]);

  // Track the current load request to prevent race conditions
  const loadRequestRef = useRef(0);
  const isInitialLoadRef = useRef(true);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // Clear any pending debounce timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    
    const currentLoadRequest = ++loadRequestRef.current;
    const isLiveUpdate = loadedRecordsVersionRef.current !== recordsVersion;
    loadedRecordsVersionRef.current = recordsVersion;
    
    const loadChartData = async () => {
      // Use sample data if provided, otherwise fetch from form
      if ((config as any).data) {
        if (currentLoadRequest === loadRequestRef.current) {
          setChartData((config as any).data);
          setLoading(false);
        }
        return;
      }

      // Check if we have minimum required configuration
      if (!config.formId) {
        if (currentLoadRequest === loadRequestRef.current) {
          setChartData([]);
          setLoading(false);
        }
        return;
      }
      
      // Only show loading on initial load, not on config changes (prevents flickering)
      if (isInitialLoadRef.current) {
        setLoading(true);
      }
      
      try {
        await prepareRecordFilters(config.filters || []);

        // Get drilldown levels - support both property names for compatibility
        const drilldownLevels = getNormalizedDrilldownLevels();

        // Use server-side RPC function for drilldown-enabled charts
        // IMPORTANT: Skip this path if cross-reference mode is enabled - cross-ref has its own drilldown handling
        // IMPORTANT: Skip this path if compare mode is enabled - compare mode needs raw submissions
        const isCrossRefMode = config.crossRefConfig?.enabled && config.crossRefConfig?.crossRefFieldId;
        const isCompareMode = config.compareMode && config.metrics && config.metrics.length === 2;
        // Grouping mode uses the same level-by-level drilldown path (auto-configured)
        if (isHierarchyDrilldownEnabled() && drilldownLevels.length > 0 && !isCrossRefMode && !isCompareMode) {
          // Determine the current dimension based on drilldown state
          const currentDrilldownLevel = drilldownState?.values?.length || 0;
          const currentDimension = drilldownLevels[currentDrilldownLevel] || drilldownLevels[0];

          // Use the current dimension for the chart - show the NEXT level after current drilldown
          const chartDimensions = [currentDimension];
          // Get aggregation from metricAggregations if available, otherwise use config.aggregation
          const effectiveAggregation = config.metricAggregations?.[0]?.aggregation || config.aggregation || 'count';
          let serverData: any[];
          if (config.filters?.some(isTypedRecordFilter)) {
            // The existing database aggregation only supports the original operators.
            const rawSubmissions = await getFormSubmissionData(config.formId);
            const types: Record<string, string> = {};
            formFields.forEach((field: any) => {
              const type = field.field_type || field.type;
              if (field.id && type) types[field.id] = type;
            });
            serverData = aggregateFilteredDrilldown(
              rawSubmissions || [], config, types, drilldownLevels, drilldownState?.values || [],
            );
          } else {
            serverData = await getChartData(config.formId, chartDimensions, config.metrics || [], effectiveAggregation, config.filters || [], drilldownLevels, drilldownState?.values || [], config.metricAggregations || [], config.groupByField);
          }

          // Check if request is still current after async operation
          if (currentLoadRequest !== loadRequestRef.current) return;

          // Transform server data to chart format
          let chartData: any[];
          
          // Check if server returned grouped structure or if we need to do client-side grouping
          if (config.groupByField && serverData.length > 0) {
            // Check if server returned pre-grouped data with 'groups' or 'group_*' fields
            const firstItem: any = serverData[0];
            const hasGroupsField = 'groups' in firstItem;
            const hasGroupKeys = Object.keys(firstItem).some(key => key !== 'name' && key !== 'value' && key !== 'additional_data' && typeof firstItem[key] === 'number');
            
            if (hasGroupsField) {
              // Server returned data with nested groups: { name: "dim", groups: { "g1": v1, "g2": v2 } }
              console.log('📊 Using server-provided groups structure');
              chartData = serverData.map((item: any) => {
                const dataPoint: any = { name: item.name || 'Unknown' };
                
                if (item.groups) {
                  Object.entries(item.groups).forEach(([groupKey, groupValue]) => {
                    const numVal = Number(groupValue);
                    dataPoint[groupKey] = isNaN(numVal) ? 0 : numVal;
                  });
                }
                
                return dataPoint;
              });
            } else if (hasGroupKeys) {
              // Server already returned flattened grouped data: { name: "dim", "group1": v1, "group2": v2 }
              console.log('📊 Using server-provided flattened groups');
              chartData = serverData.map((item: any) => {
                const dataPoint: any = {};
                Object.entries(item).forEach(([key, value]) => {
                  if (key === 'name') {
                    dataPoint.name = value;
                  } else if (key !== 'additional_data' && typeof value === 'number') {
                    const numVal = Number(value);
                    dataPoint[key] = isNaN(numVal) ? 0 : numVal;
                  }
                });
                return dataPoint;
              });
            } else {
              // Server returned simple structure, needs client-side grouping via RPC with groupBy
              // This means the server-side RPC should have handled it but didn't
              console.log('📊 Server did not group data, falling back to simple structure');
              chartData = serverData.map((item: any) => {
                const numValue = Number(item.value);
                const safeValue = isNaN(numValue) ? 0 : numValue;
                return {
                  name: item.name || 'Unknown',
                  value: safeValue,
                  count: safeValue,
                  [config.metrics?.[0] || 'count']: safeValue,
                  _drilldownData: item.additional_data
                };
              });
            }
            
            console.log('📊 Transformed grouped chart data:', chartData);
          } else {
            // Non-grouped data structure: { name: "dimension_value", value: number }
            chartData = serverData.map((item: any) => {
              const numValue = Number(item.value);
              const safeValue = isNaN(numValue) ? 0 : numValue;
              return {
                name: item.name || 'Unknown',
                value: safeValue,
                count: safeValue,
                [config.metrics?.[0] || 'count']: safeValue,
                _drilldownData: item.additional_data
              };
            });
          }
          console.log('✅ Processed drilldown chart data:', {
            totalItems: chartData.length,
            sampleData: chartData[0],
            currentLevel: currentDrilldownLevel,
            nextDimension: drilldownLevels[currentDrilldownLevel + 1] || 'none',
            allData: chartData
          });
          // Only update state if this is still the current request
          if (currentLoadRequest === loadRequestRef.current) {
            setChartData(chartData);
          }
        } else {
          // Fallback to client-side processing for non-drilldown charts
          let submissions = await getFormSubmissionData(config.formId);
          submissions?.forEach(rememberSubmission);
          
          // Check if request is still current after async operation
          if (currentLoadRequest !== loadRequestRef.current) return;
          
          console.log('Received submissions:', submissions?.length || 0);
          
          // Apply cross-reference data processing if configured
          if (config.crossRefConfig?.enabled && config.crossRefConfig?.crossRefFieldId) {
            console.log('📊 Processing cross-reference data');
            
            if (config.filters?.some(isTypedRecordFilter)) {
              const types: Record<string, string> = {};
              formFields.forEach((field: any) => {
                const type = field.field_type || field.type;
                if (field.id && type) types[field.id] = type;
              });
              submissions = (submissions || []).filter(submission => evaluateChartFilters(submission, config, types));
            }

            // Get cross-ref drilldown configuration
            const crossRefDrilldownLevels = config.crossRefConfig.drilldownLevels || [];
            const crossRefDrilldownEnabled = config.crossRefConfig.drilldownEnabled && crossRefDrilldownLevels.length > 0;
            const currentDrilldownLevel = drilldownState?.values?.length || 0;
            
            console.log('📊 Cross-ref drilldown config:', {
              enabled: crossRefDrilldownEnabled,
              levels: crossRefDrilldownLevels,
              currentLevel: currentDrilldownLevel,
              drilldownValues: drilldownState?.values
            });
            
            // Pass drilldown state to processCrossReferenceData
            const crossRefData = await processCrossReferenceData(submissions, {
              ...config.crossRefConfig,
              _drilldownState: crossRefDrilldownEnabled ? {
                currentLevel: currentDrilldownLevel,
                values: drilldownState?.values || [],
                currentDimensionField: crossRefDrilldownLevels[currentDrilldownLevel]
              } : undefined
            });
            
            // Check if request is still current after async operation
            if (currentLoadRequest !== loadRequestRef.current) return;
            
            console.log('📊 Cross-reference data processed:', crossRefData?.length || 0);
            
            // Transform cross-reference data based on chart type
            const currentChartType = config.type || config.chartType || 'bar';
            const transformedData = transformCrossRefDataForChartType(crossRefData, currentChartType);
            console.log('📊 Cross-reference data transformed for', currentChartType, ':', transformedData?.length || 0);
            
            if (currentLoadRequest === loadRequestRef.current) {
              setChartData(transformedData);
              setLoading(false);
              isInitialLoadRef.current = false;
            }
            return;
          }
          
          
          if (!submissions || submissions.length === 0) {
            console.log('No submissions found');
            if (currentLoadRequest === loadRequestRef.current) {
              setChartData([]);
              setLoading(false);
              isInitialLoadRef.current = false;
            }
            return;
          }
          const processedData = processSubmissionData(submissions);
          console.log('Processed chart data:', processedData);
          if (currentLoadRequest === loadRequestRef.current) {
            setChartData(processedData);
          }
        }
      } catch (error) {
        console.error('Error loading chart data:', error);
        // Keep the chart on screen if only a background update failed.
        if (currentLoadRequest === loadRequestRef.current && !isLiveUpdate) {
          setChartData([]);
        }
      } finally {
        if (currentLoadRequest === loadRequestRef.current) {
          setLoading(false);
          isInitialLoadRef.current = false;
        }
      }
    };
    
    // Debounce data loading to prevent rapid re-fetches (100ms delay for non-initial loads)
    if (isInitialLoadRef.current) {
      loadChartData();
    } else {
      debounceTimerRef.current = setTimeout(loadChartData, 100);
    }
    
    // Cleanup on unmount or before next effect
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  // Use stable configDependencyKey instead of individual array/object dependencies
  }, [configDependencyKey, refreshTick, getFormSubmissionData, getChartData, chartUsesIdentityFilters ? filterIdentityVersion : 0, recordsVersion]);
  const processSubmissionData = (submissions: any[]) => {
    if (!submissions.length) {
      return [];
    }
    
    // Determine the effective group by field - prioritize dimensions[0] over groupByField
    const effectiveGroupByField = config.dimensions?.[0] || config.groupByField;

    // Get dimension fields - support both drilldownLevels and levels for compatibility
    const drilldownLevelsLocal = getNormalizedDrilldownLevels();
    let dimensionFields: string[] = [];
    if (isHierarchyDrilldownEnabled() && drilldownLevelsLocal.length > 0) {
      const currentDrilldownLevel = drilldownState?.values?.length || 0;
      // Past the last level: no further chart dimension — records dialog handles the leaf
      if (currentDrilldownLevel >= drilldownLevelsLocal.length) {
        dimensionFields = ['_default'];
      } else {
        const currentDimension = drilldownLevelsLocal[currentDrilldownLevel];
        dimensionFields = currentDimension ? [currentDimension] : ['_default'];
      }
    } else {
      dimensionFields = config.dimensions && config.dimensions.length > 0 ? config.dimensions : config.xAxis ? [config.xAxis] : [];
    }
    if (dimensionFields.length === 0) {
      dimensionFields = ['_default'];
    }

    // Get metric fields — grouping mode always counts records
    const metricFields = config.groupingMode
      ? ['count']
      : config.metrics && config.metrics.length > 0
      ? config.metrics
      : config.aggregation === 'count' || config.aggregationType === 'count'
        ? ['count']
        : config.yAxis
          ? [config.yAxis]
          : ['count'];

    // Get the current chart type
    const currentChartType = config.type || config.chartType || 'bar';

    // Heatmap: special processing for 2 dimensions + intensity
    // Use config.dimensions directly since dimensionFields may only have first dimension
    const heatmapDimensions = config.dimensions || [];
    if (currentChartType === 'heatmap' && heatmapDimensions.length >= 2) {
      return processHeatmapData(submissions, heatmapDimensions[0], heatmapDimensions[1], config.heatmapIntensityField || metricFields[0]);
    }

    // Scatter/Bubble charts: use compare mode processing with x/y coordinates
    if ((currentChartType === 'scatter' || currentChartType === 'bubble') && config.metrics && config.metrics.length >= 2) {
      return processCompareData(submissions, dimensionFields, config.metrics);
    }

    // Compare mode: require exactly two metrics and ignore aggregation/count semantics
    if (config.compareMode) {
      if (!config.metrics || config.metrics.length !== 2) {
        return [];
      }
      
      // Check if Y-axis field (second metric) is a text type - auto enable encoded legend
      const yAxisFieldId = config.metrics[1];
      const yAxisField = formFields.find(f => f.id === yAxisFieldId);
      const yAxisFieldType = (yAxisField as any)?.field_type || (yAxisField as any)?.type || '';
      const textFieldTypes = ['text', 'short-text', 'long-text', 'textarea', 'select', 'radio', 'dropdown', 'status', 'country', 'email', 'tags', 'address', 'multi-select', 'checkbox'];
      let isYAxisTextType = textFieldTypes.includes(yAxisFieldType);
      
      // Fallback: if field not found in formFields, detect from actual data values
      if (!yAxisField && submissions.length > 0) {
        const sampleValue = submissions[0]?.submission_data?.[yAxisFieldId];
        // If the sample value is a string and not a pure number, treat as text
        if (typeof sampleValue === 'string' && isNaN(Number(sampleValue))) {
          isYAxisTextType = true;
        }
      }
      
      if (isYAxisTextType) {
        return processCompareEncodedData(submissions, dimensionFields, config.metrics[0], config.metrics[1]);
      }
      
      return processCompareData(submissions, dimensionFields, config.metrics);
    }

    // If groupByField is specified, use grouped processing
    // (groupingMode uses the hierarchy drilldown path above instead of stacked series)
    if (config.groupByField && !config.groupingMode) {
      return processGroupedData(submissions, dimensionFields, metricFields, config.groupByField);
    }
    
    // For Count mode with 2 dimensions: first is X-axis, second is Stack/Color
    // Auto-detect if secondary field is text type and use encoded legend mode
    if (dimensionFields.length > 1 && !config.aggregationEnabled && !config.compareMode) {
      // Check if secondary field is a text type - auto enable encoded legend mode
      const secondaryFieldId = dimensionFields[1];
      const secondaryField = formFields.find(f => f.id === secondaryFieldId);
      const secondaryFieldType = (secondaryField as any)?.field_type || (secondaryField as any)?.type || '';
      const textFieldTypes = ['text', 'short-text', 'long-text', 'textarea', 'select', 'radio', 'dropdown', 'status', 'country', 'email', 'tags', 'address', 'multi-select', 'checkbox'];
      const isTextType = textFieldTypes.includes(secondaryFieldType);
      
      // Use encoded legend mode for text fields OR if explicitly enabled
      if (isTextType || config.encodedLegendMode) {
        return processEncodedLegendData(submissions, dimensionFields[0], dimensionFields[1]);
      }
      
      return processGroupedData(submissions, [dimensionFields[0]], metricFields, dimensionFields[1]);
    }
    
    // For multiple dimensions in other modes, we need to create a cross-product structure
    if (dimensionFields.length > 1) {
      return processMultiDimensionalData(submissions, dimensionFields, metricFields);
    } else {
      return processSingleDimensionalData(submissions, dimensionFields, metricFields);
    }
  };

  // Process compare mode - X/Y scatter format (Field 1 on X, Field 2 on Y)
  // Get raw display value from submission data (for table display, not numeric conversion)
  const getRawDisplayValue = (submissionData: any, fieldId: string): string => {
    const value = submissionData[fieldId];
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') {
      // Handle label property (common for selection fields like dropdown, radio, etc.)
      if (value.label) return String(value.label);
      // Handle currency objects
      if (value.amount !== undefined && value.code) {
        return `${value.code} ${value.amount}`;
      }
      // Handle status objects
      if (value.status) return value.status;
      // Handle arrays (multi-select, tags)
      if (Array.isArray(value)) {
        // Check if array items have labels
        const labels = value.map(item => {
          if (typeof item === 'object' && item?.label) return item.label;
          return String(item);
        });
        return labels.join(', ');
      }
      // Fallback for other objects - try to get meaningful display
      return JSON.stringify(value);
    }
    return String(value);
  };

  const processCompareData = (submissions: any[], dimensionFields: string[], metricFields: string[]) => {
    const [metricField1, metricField2] = metricFields;
    const field1Name = getFormFieldName(metricField1);
    const field2Name = getFormFieldName(metricField2);
    
    // Get size field for bubble charts
    const sizeField = config.sizeField;

    const hasDimension = dimensionFields.length > 0 && dimensionFields[0] !== '_default';

    // If dimension is selected, group data by dimension and sum values
    if (hasDimension) {
      // Group submissions by dimension value and sum both metrics
      const groupedData: { [key: string]: { x: number; y: number; count: number; sizeSum: number } } = {};
      
      submissions
        .filter(submission => passesFilters(submission.submission_data))
        .forEach(submission => {
          const submissionData = submission.submission_data;
          const dimensionKey = getDimensionKey(submissionData, dimensionFields);
          const xValue = getRawMetricValue(submissionData, metricField1);
          const yValue = getRawMetricValue(submissionData, metricField2);
          const sizeValue = sizeField ? getRawMetricValue(submissionData, sizeField) : 1;
          
          if (!groupedData[dimensionKey]) {
            groupedData[dimensionKey] = { x: 0, y: 0, count: 0, sizeSum: 0 };
          }
          
          groupedData[dimensionKey].x += xValue;
          groupedData[dimensionKey].y += yValue;
          groupedData[dimensionKey].sizeSum += sizeValue;
          groupedData[dimensionKey].count += 1;
        });
      
      // Convert to array format - include size field value
      const points = Object.entries(groupedData).map(([name, values]) => {
        const point: any = {
          name,
          x: values.x,
          y: values.y,
          xFieldName: field1Name,
          yFieldName: field2Name,
        };
        if (sizeField) {
          point[sizeField] = values.sizeSum;
        }
        return point;
      });
      
      return points;
    }

    // No dimension - each submission becomes a point with raw values for table display
    // Determine if X/Y fields are text types - use text values directly for category axes
    const textFieldTypes = ['text', 'short-text', 'long-text', 'textarea', 'select', 'radio', 'dropdown', 'status', 'country', 'email', 'tags', 'address', 'multi-select', 'checkbox'];
    const xField = formFields.find(f => f.id === metricField1);
    const yField = formFields.find(f => f.id === metricField2);
    const xFieldType = (xField as any)?.field_type || (xField as any)?.type || '';
    const yFieldType = (yField as any)?.field_type || (yField as any)?.type || '';
    const xIsTextTypeFromField = textFieldTypes.includes(xFieldType);
    const yIsTextTypeFromField = textFieldTypes.includes(yFieldType);
    
    // First pass: collect all raw values to check if they are text
    const filteredSubmissions = submissions.filter(submission => passesFilters(submission.submission_data));
    
    // Check if ANY value in the dataset is non-numeric (text)
    let hasTextX = xIsTextTypeFromField;
    let hasTextY = yIsTextTypeFromField;
    
    filteredSubmissions.forEach(submission => {
      const submissionData = submission.submission_data;
      const xRawValue = getRawDisplayValue(submissionData, metricField1);
      const yRawValue = getRawDisplayValue(submissionData, metricField2);
      
      if (xRawValue && isNaN(Number(xRawValue))) hasTextX = true;
      if (yRawValue && isNaN(Number(yRawValue))) hasTextY = true;
    });
    
    // For text axes, create encoding maps like encoded legend mode
    const xEncodingMap: { [value: string]: number } = {};
    const yEncodingMap: { [value: string]: number } = {};
    const xLegendMapping: { number: number; label: string }[] = [];
    const yLegendMapping: { number: number; label: string }[] = [];
    
    if (hasTextX) {
      const uniqueXValues = new Set<string>();
      filteredSubmissions.forEach(submission => {
        const xRawValue = getRawDisplayValue(submission.submission_data, metricField1);
        if (xRawValue) uniqueXValues.add(String(xRawValue));
      });
      let xNum = 1;
      Array.from(uniqueXValues).sort().forEach(value => {
        xEncodingMap[value] = xNum;
        xLegendMapping.push({ number: xNum, label: value });
        xNum++;
      });
    }
    
    if (hasTextY) {
      const uniqueYValues = new Set<string>();
      filteredSubmissions.forEach(submission => {
        const yRawValue = getRawDisplayValue(submission.submission_data, metricField2);
        if (yRawValue) uniqueYValues.add(String(yRawValue));
      });
      let yNum = 1;
      Array.from(uniqueYValues).sort().forEach(value => {
        yEncodingMap[value] = yNum;
        yLegendMapping.push({ number: yNum, label: value });
        yNum++;
      });
    }
    
    const points = filteredSubmissions.map((submission, index) => {
        const submissionData = submission.submission_data;
        
        // Get raw display values
        const xRawValue = getRawDisplayValue(submissionData, metricField1);
        const yRawValue = getRawDisplayValue(submissionData, metricField2);
        
        // For text fields, use encoded numeric values (1, 2, 3...) for proper scatter plotting
        // For numeric fields, use getRawMetricValue for proper number handling
        const xValue = hasTextX 
          ? (xEncodingMap[String(xRawValue)] || index + 1)
          : getRawMetricValue(submissionData, metricField1);
        const yValue = hasTextY 
          ? (yEncodingMap[String(yRawValue)] || index + 1)
          : getRawMetricValue(submissionData, metricField2);
        
        // Get size value for bubble charts
        const sizeValue = sizeField ? getRawMetricValue(submissionData, sizeField) : 1;

        const point: any = {
          x: xValue,
          y: yValue,
          xRaw: xRawValue,
          yRaw: yRawValue,
          // Use Field 1's text value as the X-axis label (name), fallback to Record N if empty
          name: xRawValue || `Record ${index + 1}`,
          submissionId: submission.id, // Store submission ID for direct navigation
          // Store field names for tooltip
          xFieldName: field1Name,
          yFieldName: field2Name,
          // Flag text types for rendering - now based on actual value detection
          _xIsText: hasTextX,
          _yIsText: hasTextY,
          // Store legend mappings for axis tick formatting
          _xLegendMapping: hasTextX ? xLegendMapping : undefined,
          _yLegendMapping: hasTextY ? yLegendMapping : undefined,
        };
        
        // Include size field value for bubble charts
        if (sizeField) {
          point[sizeField] = sizeValue;
        }
        
        return point;
      });

    return points;
  };

  // Process encoded legend mode - X-axis shows primary field values, Y-axis shows encoded numeric values for secondary field
  // Returns chart data plus a legend mapping object
  const processEncodedLegendData = (submissions: any[], primaryField: string, secondaryField: string) => {
    // First, collect all unique values of the secondary field to create the encoding
    const uniqueSecondaryValues = new Set<string>();
    submissions
      .filter(submission => passesFilters(submission.submission_data))
      .forEach(submission => {
        const value = getDimensionValue(submission.submission_data, secondaryField);
        if (value && value !== 'Unknown') {
          uniqueSecondaryValues.add(value);
        }
      });
    
    // Create encoding map: value -> number (1, 2, 3, ...)
    const encodingMap: { [value: string]: number } = {};
    const legendMapping: { number: number; label: string }[] = [];
    let encodingNumber = 1;
    
    Array.from(uniqueSecondaryValues).sort().forEach(value => {
      encodingMap[value] = encodingNumber;
      legendMapping.push({ number: encodingNumber, label: value });
      encodingNumber++;
    });
    
    // Now create chart data with primary field as X-axis and encoded value as Y-axis
    const chartData = submissions
      .filter(submission => passesFilters(submission.submission_data))
      .map((submission, index) => {
        const submissionData = submission.submission_data;
        const primaryValue = getDimensionValue(submissionData, primaryField);
        const secondaryValue = getDimensionValue(submissionData, secondaryField);
        const encodedValue = encodingMap[secondaryValue] || 0;
        
        return {
          name: primaryValue || `Record ${index + 1}`,
          value: encodedValue,
          encodedValue,
          rawSecondaryValue: secondaryValue,
          submissionId: submission.id,
          _legendMapping: legendMapping, // Store legend for rendering
        };
      });
    
    return chartData;
  };

  // Process compare mode with encoded legend - X-axis shows first field values, Y-axis shows encoded numeric values for second field
  // Now also supports grouping by dimension field
  const processCompareEncodedData = (
    submissions: any[],
    dimensionFields: string[],
    xAxisField: string,
    yAxisField: string,
  ) => {
    // Use the active dimension passed in by processSubmissionData so compare-mode
    // drilldown stays aligned with the currently displayed hierarchy level.
    const hasDimension = dimensionFields.length > 0 && dimensionFields[0] !== '_default';
    
    const xFieldName = getFormFieldName(xAxisField);
    const yFieldName = getFormFieldName(yAxisField);
    
    // Collect all unique Y-axis values to create encoding - use getRawDisplayValue for better label resolution
    const uniqueYValues = new Set<string>();
    submissions
      .filter(submission => passesFilters(submission.submission_data))
      .forEach(submission => {
        const value = getRawDisplayValue(submission.submission_data, yAxisField);
        if (value && value !== 'Unknown' && value !== '') {
          uniqueYValues.add(value);
        }
      });
    
    // Create encoding map: value -> number (1, 2, 3, ...)
    const encodingMap: { [value: string]: number } = {};
    const legendMapping: { number: number; label: string }[] = [];
    let encodingNumber = 1;
    
    Array.from(uniqueYValues).sort().forEach(value => {
      encodingMap[value] = encodingNumber;
      legendMapping.push({ number: encodingNumber, label: value });
      encodingNumber++;
    });
    
    // If dimension is selected, group by dimension and show aggregated data
    if (hasDimension) {
      const dimensionField = dimensionFields[0];
      const groupedData: { [key: string]: { yValues: string[]; count: number } } = {};
      
      submissions
        .filter(submission => passesFilters(submission.submission_data))
        .forEach(submission => {
          const submissionData = submission.submission_data;
          const dimensionValue = getRawDisplayValue(submissionData, dimensionField);
          const yValue = getRawDisplayValue(submissionData, yAxisField);
          
          const displayDimension = dimensionValue || 'Not Specified';
          if (!groupedData[displayDimension]) {
            groupedData[displayDimension] = { yValues: [], count: 0 };
          }
          
          groupedData[displayDimension].yValues.push(yValue);
          groupedData[displayDimension].count += 1;
        });
      
      // Convert to chart data - use most frequent Y value for each group
      const chartData = Object.entries(groupedData).map(([dimensionValue, data]) => {
        // Find most frequent Y value in this group
        const valueCounts: { [key: string]: number } = {};
        data.yValues.forEach(v => {
          valueCounts[v] = (valueCounts[v] || 0) + 1;
        });
        const mostFrequentY = Object.entries(valueCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
        const encodedValue = encodingMap[mostFrequentY] || 0;
        
        return {
          name: dimensionValue,
          value: encodedValue,
          encodedValue,
          xRaw: dimensionValue, // Add xRaw for tooltip display
          rawYValue: mostFrequentY,
          xFieldName: getFormFieldName(dimensionField),
          yFieldName,
          count: data.count,
          _legendMapping: legendMapping,
          _isCompareEncoded: true,
        };
      });
      
      console.log('📊 Compare encoded grouped chart data:', chartData);
      return chartData;
    }
    
    // No dimension - create chart data with X field as labels and encoded Y values
    const chartData = submissions
      .filter(submission => passesFilters(submission.submission_data))
      .map((submission, index) => {
        const submissionData = submission.submission_data;
        // Use getRawDisplayValue for better label resolution (handles objects with .label)
        const xRawValue = getRawDisplayValue(submissionData, xAxisField);
        const yRawValue = getRawDisplayValue(submissionData, yAxisField);
        const encodedValue = encodingMap[yRawValue] || 0;
        
        return {
          name: xRawValue || `Record ${index + 1}`,
          value: encodedValue,
          encodedValue,
          xRaw: xRawValue, // Add xRaw for tooltip display
          rawYValue: yRawValue,
          xFieldName,
          yFieldName,
          submissionId: submission.id,
          _legendMapping: legendMapping,
          _isCompareEncoded: true, // Flag to identify this mode
        };
      });
    
    console.log('📊 Compare encoded chart data:', chartData);
    return chartData;
  };
  
  const processGroupedData = (submissions: any[], dimensionFields: string[], metricFields: string[], groupByField: string) => {
    console.log('🔍 Processing grouped data with groupBy:', groupByField);
    console.log('🔍 Dimension fields:', dimensionFields);
    console.log('🔍 Metric fields:', metricFields);
    
    // Get effective aggregation from metricAggregations or config
    const effectiveAggregation = config.metricAggregations?.[0]?.aggregation || config.aggregation || 'count';
    const isCountMode = metricFields.length === 0 || effectiveAggregation === 'count';
    
    console.log('🔍 Is Count mode:', isCountMode, 'Aggregation:', effectiveAggregation);
    
    // Structure: { dimensionValue: { groupValue: number[] } } - collect raw values first
    const rawGroupedData: { [dimensionKey: string]: { [groupKey: string]: number[] } } = {};
    const allGroupValues = new Set<string>();
    
    submissions.forEach(submission => {
      const submissionData = submission.submission_data;
      
      // Apply filters
      if (!passesFilters(submissionData)) return;
      
      // Get dimension and group values
      const dimensionKey = getDimensionKey(submissionData, dimensionFields);
      const groupValue = getDimensionValue(submissionData, groupByField);
      
      allGroupValues.add(groupValue);
      
      // Initialize structures
      if (!rawGroupedData[dimensionKey]) {
        rawGroupedData[dimensionKey] = {};
      }
      if (!rawGroupedData[dimensionKey][groupValue]) {
        rawGroupedData[dimensionKey][groupValue] = [];
      }
      
      // In Count mode (no metrics), push 1 for each record to count
      if (isCountMode) {
        rawGroupedData[dimensionKey][groupValue].push(1);
      } else {
        // Collect raw metric values
        metricFields.forEach(metric => {
          const metricValue = getRawMetricValue(submissionData, metric);
          rawGroupedData[dimensionKey][groupValue].push(metricValue);
        });
      }
    });
    
    // Apply aggregation and convert to chart-friendly format
    const result: any[] = [];
    Object.entries(rawGroupedData).forEach(([dimensionValue, groups]) => {
      const dataPoint: any = { name: dimensionValue };
      
      // Add each group value as a separate property with aggregated value
      allGroupValues.forEach(groupValue => {
        const values = groups[groupValue] || [];
        // In count mode, just count the records (array length)
        dataPoint[groupValue] = isCountMode ? values.length : applyAggregation(values, effectiveAggregation);
      });
      
      result.push(dataPoint);
    });
    
    console.log('🔍 Grouped data result:', result);
    console.log('🔍 All group values:', Array.from(allGroupValues));
    console.log('🔍 Applied aggregation:', effectiveAggregation);
    
    return result;
  };
  const processSingleDimensionalData = (submissions: any[], dimensionFields: string[], metricFields: string[]) => {
    // Get effective aggregation from metricAggregations or config
    const effectiveAggregation = config.metricAggregations?.[0]?.aggregation || config.aggregation || 'count';
    
    // First pass: collect all raw values per dimension key
    const rawData: {
      [key: string]: {
        name: string;
        values: number[];
        metricValues: { [metric: string]: number[] };
      };
    } = {};
    
    submissions.forEach(submission => {
      const submissionData = submission.submission_data;

      // Apply filters
      if (!passesFilters(submissionData)) return;
      const dimensionKey = getDimensionKey(submissionData, dimensionFields);
      if (!rawData[dimensionKey]) {
        rawData[dimensionKey] = {
          name: dimensionKey,
          values: [],
          metricValues: {}
        };
        metricFields.forEach(metric => {
          rawData[dimensionKey].metricValues[metric] = [];
        });
      }

      // Collect raw metric values
      metricFields.forEach(metric => {
        const metricValue = getRawMetricValue(submissionData, metric);
        rawData[dimensionKey].metricValues[metric].push(metricValue);
        rawData[dimensionKey].values.push(metricValue);
      });
    });
    
    // Second pass: apply aggregation function to collected values
    const processedData = Object.values(rawData).map(item => {
      const result: any = { name: item.name };
      
      // Apply aggregation to each metric
      Object.entries(item.metricValues).forEach(([metric, values]) => {
        result[metric] = applyAggregation(values, effectiveAggregation);
      });
      
      // Apply aggregation to combined values for 'value' field
      result.value = applyAggregation(item.values, effectiveAggregation);
      
      return result;
    });
    
    return processedData;
  };
  
  // Get raw numeric value from submission data (without aggregation logic)
  const getRawMetricValue = (submissionData: any, metric: string): number => {
    if (metric === 'count') {
      return 1;
    }
    const value = submissionData[metric] || submissionData[config.yAxis];
    if (typeof value === 'object' && value !== null) {
      if (value.status) {
        return value.status === 'approved' ? 1 : 0;
      }
      if (value.amount !== undefined) {
        const numValue = Number(value.amount);
        return isNaN(numValue) ? 0 : numValue;
      }
      return 1;
    } else if (typeof value === 'number') {
      return isNaN(value) ? 0 : value;
    } else if (value) {
      const numValue = Number(value);
      return isNaN(numValue) ? 1 : numValue;
    }
    return 0;
  };
  
  // Apply aggregation function to an array of values
  const applyAggregation = (values: number[], aggregationType: string): number => {
    if (values.length === 0) return 0;
    
    switch (aggregationType) {
      case 'count':
        return values.length;
      case 'sum':
        return values.reduce((acc, val) => acc + val, 0);
      case 'avg':
        return values.reduce((acc, val) => acc + val, 0) / values.length;
      case 'min':
        return Math.min(...values);
      case 'max':
        return Math.max(...values);
      case 'median': {
        const sorted = [...values].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      }
      default:
        return values.reduce((acc, val) => acc + val, 0);
    }
  };
  const processMultiDimensionalData = (submissions: any[], dimensionFields: string[], metricFields: string[]) => {
    // For multiple dimensions, create a matrix where each row represents unique combinations
    const groupedData: {
      [key: string]: {
        [seriesKey: string]: number;
      };
    } = {};
    const allSeries = new Set<string>();

    // Process each submission
    submissions.forEach(submission => {
      const submissionData = submission.submission_data;
      if (!passesFilters(submissionData)) return;

      // Create combinations for each dimension
      dimensionFields.forEach((dim, dimIndex) => {
        const value = getDimensionValue(submissionData, dim);
        const fieldName = getFormFieldName(dim);
        const seriesKey = `${fieldName}: ${value}`;
        allSeries.add(seriesKey);

        // Group by dimension field for proper separation
        const groupKey = fieldName;
        if (!groupedData[groupKey]) {
          groupedData[groupKey] = {};
        }
        if (!groupedData[groupKey][seriesKey]) {
          groupedData[groupKey][seriesKey] = 0;
        }
        metricFields.forEach(metric => {
          const metricValue = getMetricValue(submissionData, metric);
          groupedData[groupKey][seriesKey] += metricValue;
        });
      });
    });

    // Convert to chart-friendly format - create separate data points for each dimension group
    const result: any[] = [];
    Object.entries(groupedData).forEach(([groupName, series]) => {
      const dataPoint: any = {
        name: groupName
      };

      // Add all series as separate properties
      Object.entries(series).forEach(([seriesKey, value]) => {
        dataPoint[seriesKey] = value;
      });

      // Fill missing series with 0
      allSeries.forEach(seriesKey => {
        if (!(seriesKey in dataPoint)) {
          dataPoint[seriesKey] = 0;
        }
      });
      result.push(dataPoint);
    });

    // If no groups were created, create a single "All Data" group
    if (result.length === 0) {
      const dataPoint: any = {
        name: "All Data"
      };
      allSeries.forEach(seriesKey => {
        dataPoint[seriesKey] = 0;
      });
      result.push(dataPoint);
    }
    return result;
  };

  // Process heatmap data with row/column dimensions and intensity value
  const processHeatmapData = (submissions: any[], rowField: string, colField: string, intensityField?: string) => {
    const effectiveAggregation = config.metricAggregations?.[0]?.aggregation || config.aggregation || 'count';
    
    // Structure: collect raw values per row-col combination
    const rawData: { [key: string]: { row: string; col: string; values: number[] } } = {};
    
    submissions.forEach(submission => {
      const submissionData = submission.submission_data;
      
      // Apply filters
      if (!passesFilters(submissionData)) return;
      
      const rowValue = getDimensionValue(submissionData, rowField);
      const colValue = getDimensionValue(submissionData, colField);
      const key = `${rowValue}||${colValue}`;
      
      if (!rawData[key]) {
        rawData[key] = { row: rowValue, col: colValue, values: [] };
      }
      
      // Get intensity value (or count)
      if (intensityField && intensityField !== 'count') {
        const metricValue = getRawMetricValue(submissionData, intensityField);
        rawData[key].values.push(metricValue);
      } else {
        rawData[key].values.push(1); // Count
      }
    });
    
    // Apply aggregation and convert to chart format
    const result = Object.values(rawData).map(item => {
      const aggregatedValue = applyAggregation(item.values, effectiveAggregation);
      return {
        name: item.row,
        rowValue: item.row,
        colValue: item.col,
        value: aggregatedValue,
        [intensityField || 'count']: aggregatedValue
      };
    });
    
    return result;
  };

  // Build field types map for proper filter evaluation
  const fieldTypesMap = useMemo(() => {
    const map: Record<string, string> = {};
    formFields.forEach((field: any) => {
      const fieldId = field.id;
      const fieldType = field.field_type || field.type || '';
      if (fieldId && fieldType) {
        map[fieldId] = fieldType;
      }
    });
    return map;
  }, [formFields]);

  const passesFilters = (submissionData: any): boolean => {
    const drilldownFilters: any[] = [];
    if (isHierarchyDrilldownEnabled() && drilldownState?.values?.length > 0) {
      const drilldownLevels = getNormalizedDrilldownLevels();
      drilldownState.values.forEach((value, index) => {
        const field = drilldownLevels[index];
        if (field) {
          drilldownFilters.push({
            field,
            operator: 'equals',
            value
          });
        }
      });
    }
    const allFilters = [...(config.filters || []), ...drilldownFilters];
    
    // Use expression-based evaluation if manual logic is enabled
    if (config.useManualFilterLogic && config.filterLogicExpression && (config.filters?.length || 0) > 1) {
      // Only apply expression to config filters, drilldown filters always use AND
      const configResult = evaluateSubmissionFilters(
        submissionData,
        config.filters || [],
        true,
        config.filterLogicExpression,
        fieldTypesMap
      );
      // Drilldown filters must all pass (AND)
      const drilldownResult = drilldownFilters.length === 0 || drilldownFilters.every(filter => {
        const value = submissionData[filter.field];
        const fieldType = fieldTypesMap[filter.field] || '';
        return evaluateFilterCondition(value, filter.operator, filter.value, fieldType);
      });
      return configResult && drilldownResult;
    }
    
    // Default: AND logic for all filters with field type support
    return allFilters?.every(filter => {
      const fieldType = fieldTypesMap[filter.field] || '';
      if (isTypedRecordFilter(filter)) {
        return evaluateRecordFilter(submissionData, filter, { fieldType: fieldType || undefined });
      }
      const value = submissionData[filter.field];
      return evaluateFilterCondition(value, filter.operator, filter.value, fieldType);
    }) ?? true;
  };
  const getDimensionKey = (submissionData: any, dimensionFields: string[]): string => {
    return dimensionFields.map(dim => getDimensionValue(submissionData, dim)).join(' - ') || 'Not Specified';
  };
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
  const getMetricValue = (submissionData: any, metric: string): number => {
    if (metric === 'count' || config.aggregation === 'count' || config.aggregationType === 'count') {
      return 1;
    }
    const value = submissionData[metric] || submissionData[config.yAxis];
    if (typeof value === 'object' && value !== null) {
      if (value.status) {
        return value.status === 'approved' ? 1 : 0;
      }
      // Handle currency objects
      if (value.amount !== undefined) {
        const numValue = Number(value.amount);
        return isNaN(numValue) ? 0 : numValue;
      }
      return 1;
    } else if (typeof value === 'number') {
      return isNaN(value) ? 0 : value;
    } else if (value) {
      // Try to parse as number for string values
      const numValue = Number(value);
      return isNaN(numValue) ? 1 : numValue;
    }
    return 0;
  };
  const colors = colorSchemes[config.colorTheme || 'default'];

  // Helper to get drilldown levels (supports both property names for compatibility)
  const getDrilldownLevels = (): string[] => {
    return getNormalizedDrilldownLevels();
  };

  const getActiveDimensionField = (): string => {
    const drilldownLevels = getDrilldownLevels();
    if (isHierarchyDrilldownEnabled() && drilldownLevels.length > 0) {
      const currentLevel = drilldownState?.values?.length || 0;
      const activeIndex = Math.min(currentLevel, drilldownLevels.length - 1);
      return drilldownLevels[activeIndex] || drilldownLevels[0] || '';
    }

    return config.dimensions?.[0] || config.xAxis || '';
  };

  const getActiveDrilldownFieldForCurrentData = (): string => {
    const drilldownLevels = getDrilldownLevels();
    if (!isHierarchyDrilldownEnabled() || drilldownLevels.length === 0) {
      return getActiveDimensionField();
    }

    const currentLevel = drilldownState?.values?.length || 0;
    const activeIndex = Math.min(currentLevel, drilldownLevels.length - 1);
    return drilldownLevels[activeIndex] || getActiveDimensionField();
  };

  const getPayloadDimensionValue = (payload: any): string => {
    if (!payload) return '';

    const rawValue = payload?._drilldownValue ?? payload?.rawValue ?? payload?.xOriginal ?? payload?.xRaw ?? payload?.name;
    if (rawValue === null || rawValue === undefined || rawValue === '') {
      return '';
    }

    return String(rawValue);
  };

  // Get available values for the current drilldown level
  const getAvailableValuesForLevel = (levelIndex: number) => {
    const drilldownLevels = getDrilldownLevels();
    if (!isHierarchyDrilldownEnabled() || drilldownLevels.length === 0 || !chartData.length) {
      return [];
    }
    const currentDimension = drilldownLevels[levelIndex];
    if (!currentDimension) return [];

    // Extract unique values from chart data
    const values = chartData.map(item => item?.name).filter(name => name && name !== 'Not Specified').filter((value, index, array) => array.indexOf(value) === index).sort();
    return values;
  };
  const handleDrilldownSelect = (value: string) => {
    const drilldownLevels = getDrilldownLevels();
    if (!isHierarchyDrilldownEnabled() || drilldownLevels.length === 0 || !onDrilldown) {
      return;
    }
    const currentLevel = drilldownState?.values?.length || 0;
    const nextLevel = drilldownLevels[currentLevel];
    if (nextLevel && value) {
      onDrilldown(nextLevel, value);
    }
  };
  const resetDrilldown = () => {
    if (onDrilldown) {
      // Reset to initial state by calling drilldown with empty values
      onDrilldown('', '');
    }
  };

  // Get the current level info for the drilldown selector
  const getCurrentLevelInfo = () => {
    const drilldownLevels = getDrilldownLevels();
    if (!isHierarchyDrilldownEnabled() || drilldownLevels.length === 0) {
      return null;
    }
    const currentLevel = drilldownState?.values?.length || 0;
    const nextDimension = drilldownLevels[currentLevel];
    if (!nextDimension) return null;
    return {
      levelIndex: currentLevel,
      fieldId: nextDimension,
      fieldName: getFormFieldName(nextDimension),
      availableValues: getAvailableValuesForLevel(currentLevel),
      canDrillFurther: currentLevel < drilldownLevels.length
    };
  };
  const currentLevelInfo = getCurrentLevelInfo();
  const handlePieClick = (data: any, index?: number, event?: any) => {
    if (event) {
      event.stopPropagation();
    }
    
    const clickedValue = getPayloadDimensionValue(data);
    if (!clickedValue || clickedValue === 'Not Specified') return;
    
    // Check if this is a cross-reference chart - use parentId for direct record lookup
    // Check for parentId OR _linkedSubmissionIds to identify cross-ref data
    if (config.crossRefConfig?.enabled && (data?.parentId || data?._linkedSubmissionIds)) {
      const crossRefConfig = config.crossRefConfig;
      
      // Compare mode doesn't support drilldown - always show records directly
      // Also show records directly if drilldown mode is OFF or not enabled
      if (crossRefConfig.mode === 'compare' || !isDrilldownModeActive || !crossRefConfig.drilldownEnabled) {
        setCellSubmissionsDialog({
          open: true,
          dimensionField: '',
          dimensionValue: clickedValue,
          dimensionLabel: 'Record',
          submissionId: String(data.parentId),
          crossRefTargetFormId: crossRefConfig.targetFormId,
          crossRefDisplayFields: crossRefConfig.drilldownDisplayFields,
          crossRefLinkedIds: data._linkedSubmissionIds,
        });
        return;
      }
      
      // Drilldown mode is ON - handle hierarchical drilldown
      if (crossRefConfig.drilldownLevels && crossRefConfig.drilldownLevels.length > 0) {
        const drilldownLevels = crossRefConfig.drilldownLevels;
        const currentLevel = drilldownState?.values?.length || 0;
        
        if (currentLevel >= drilldownLevels.length) {
          setCellSubmissionsDialog({
            open: true,
            dimensionField: '',
            dimensionValue: clickedValue,
            dimensionLabel: 'Record',
            submissionId: String(data.parentId),
            crossRefTargetFormId: crossRefConfig.targetFormId,
            crossRefDisplayFields: crossRefConfig.drilldownDisplayFields,
            crossRefLinkedIds: data._linkedSubmissionIds,
          });
          return;
        }
        
        // Drill into the next level - use _drilldownValue if available (raw value for filtering)
        // For initial click (currentLevel=0), we pass parentRefId; otherwise pass the field value
        const nextLevel = drilldownLevels[currentLevel];
        const valueToPass = currentLevel === 0 
          ? (data?.parentRefId || clickedValue) // First click passes parentRefId
          : (data?._drilldownValue || clickedValue); // Subsequent clicks pass field value
        
        if (nextLevel && onDrilldown) {
          console.log('📊 Cross-ref pie drilldown: Drilling into level', currentLevel, 'with value', valueToPass);
          onDrilldown(nextLevel, valueToPass);
          return;
        }
      }
      
      // Fallback - show records
      setCellSubmissionsDialog({
        open: true,
        dimensionField: '',
        dimensionValue: clickedValue,
        dimensionLabel: 'Record',
        submissionId: String(data.parentId),
        crossRefTargetFormId: crossRefConfig.targetFormId,
        crossRefDisplayFields: crossRefConfig.drilldownDisplayFields,
        crossRefLinkedIds: data._linkedSubmissionIds,
      });
      return;
    }
    
    // Get dimension field for the pie chart
    const dimensionField = getActiveDrilldownFieldForCurrentData();
    const dimensionLabel = dimensionField ? getFormFieldName(dimensionField) : 'Category';
    
    // Check if drilldown is enabled and drilldown mode toggle is ON
    const drilldownLevels = getDrilldownLevels();
    const priorDrillFiltersPie: Array<{ field: string; value: string }> = (drilldownState?.values || []).map((v, i) => ({
      field: drilldownLevels[i] || '',
      value: v,
    })).filter(f => f.field && f.value !== undefined && f.value !== null && f.value !== '');

    if (isHierarchyDrilldownEnabled() && onDrilldown && drilldownLevels.length > 0 && isDrilldownClickActive()) {
      const currentLevel = drilldownState?.values?.length || 0;
      // On the last hierarchy level, open the records table for the clicked value
      const isAtLastLevel = currentLevel >= drilldownLevels.length - 1;
      if (isAtLastLevel) {
        const lastLevelField = drilldownLevels[Math.min(currentLevel, drilldownLevels.length - 1)] || dimensionField;
        setCellSubmissionsDialog({
          open: true,
          dimensionField: lastLevelField,
          dimensionValue: clickedValue,
          dimensionLabel: getFormFieldName(lastLevelField) || dimensionLabel,
          additionalFilters: priorDrillFiltersPie,
        });
        return;
      }

      const nextLevel = drilldownLevels[currentLevel];
      if (nextLevel) {
        onDrilldown(nextLevel, clickedValue);
        return;
      }
    }

    // Drilldown mode is OFF or not enabled - open submissions dialog
    setCellSubmissionsDialog({
      open: true,
      dimensionField,
      dimensionValue: clickedValue,
      dimensionLabel,
      additionalFilters: priorDrillFiltersPie,
    });
  };
  const handleBarClick = (data: any, index: number, event?: any) => {
    if (event?.stopPropagation) {
      event.stopPropagation();
    }
    // recharts passes the data point in data.payload or data directly
    const payload = data?.payload || data;
    const dimensionValue = getPayloadDimensionValue(payload);
    
    if (!dimensionValue) return;
    
    // Check if this is a cross-reference chart - handle drilldown to linked records
    // Check for parentId OR _linkedSubmissionIds OR _drilldownValue to identify cross-ref data
    // _drilldownValue is set during drilldown grouping to pass the field value for next level
    const isCrossRefData = config.crossRefConfig?.enabled && 
      (payload?.parentId || payload?._linkedSubmissionIds?.length > 0 || payload?._drilldownValue !== undefined);
    if (isCrossRefData) {
      const crossRefConfig = config.crossRefConfig;
      
      // Compare mode doesn't support drilldown - always show records directly
      // Also show records directly if drilldown mode is OFF or not enabled
      if (crossRefConfig.mode === 'compare' || !isDrilldownModeActive || !crossRefConfig.drilldownEnabled) {
        setCellSubmissionsDialog({
          open: true,
          dimensionField: '',
          dimensionValue: dimensionValue,
          dimensionLabel: 'Linked Records',
          submissionId: String(payload.parentId),
          crossRefTargetFormId: crossRefConfig.targetFormId,
          crossRefDisplayFields: crossRefConfig.drilldownDisplayFields,
          crossRefLinkedIds: payload._linkedSubmissionIds,
        });
        return;
      }
      
      // Drilldown mode is ON and drilldown is enabled with levels
      if (crossRefConfig.drilldownLevels && crossRefConfig.drilldownLevels.length > 0) {
        const drilldownLevels = crossRefConfig.drilldownLevels;
        const valuesCount = drilldownState?.values?.length || 0;
        
        // ORIGINAL BEHAVIOR: drilldownValues[0] = parentRefId, then field values
        // valuesCount = 0: will add parentRefId, then show drilldownLevels[0] data
        // valuesCount = 1: parentRefId exists, showing level[0], click will add level[0] value, then show level[1]
        // valuesCount = N (where N >= 1): showing level[N-1], click adds level[N-1] value, shows level[N]
        // 
        // With 4 levels [0,1,2,3]:
        // valuesCount=1 → showing level[0] → click → valuesCount=2 → show level[1]
        // valuesCount=2 → showing level[1] → click → valuesCount=3 → show level[2]
        // valuesCount=3 → showing level[2] → click → valuesCount=4 → show level[3]
        // valuesCount=4 → showing level[3] (LAST) → click → should show DIALOG
        //
        // Current fieldLevel being displayed = valuesCount - 1 (when valuesCount >= 1)
        // We're at the LAST level when valuesCount - 1 = drilldownLevels.length - 1
        // i.e., valuesCount = drilldownLevels.length
        // On click at last level, we should show dialog
        const currentDisplayLevel = valuesCount > 0 ? valuesCount - 1 : -1;
        const isAtLastLevel = currentDisplayLevel >= drilldownLevels.length - 1;
        
        // Check if we're at or past the last level - show dialog
        if (valuesCount > 0 && isAtLastLevel) {
          // At last level - show submissions dialog with the filtered linked records
          setCellSubmissionsDialog({
            open: true,
            dimensionField: '',
            dimensionValue: dimensionValue,
            dimensionLabel: 'Linked Records',
            submissionId: String(payload.parentId),
            crossRefTargetFormId: crossRefConfig.targetFormId,
            crossRefDisplayFields: crossRefConfig.drilldownDisplayFields,
            crossRefLinkedIds: payload._linkedSubmissionIds,
          });
          return;
        }
        
        // Drill into the next level
        // For valuesCount=0: pass parentRefId (first click selects the parent)
        // For valuesCount>0: pass the field value for the next level
        // fieldLevelsUsed = valuesCount - 1 (or -1 if valuesCount=0)
        // After adding current value, the NEXT level to display will be:
        // - If valuesCount=0: we're adding parentRefId, next will show drilldownLevels[0]
        // - If valuesCount=1: parentRefId exists, we're adding level[0] value, next will show drilldownLevels[1]
        // So nextLevel = drilldownLevels[valuesCount] (after the current value is added)
        const nextLevel = valuesCount === 0 
          ? drilldownLevels[0] || '' // After adding parentRefId, show level[0]
          : drilldownLevels[valuesCount] || ''; // After adding value, show next level
        
        const rawValue = valuesCount === 0 
          ? (payload?.parentRefId || dimensionValue) // First click passes parentRefId
          : (payload?._drilldownValue || dimensionValue); // Subsequent clicks pass field value
        
        // Always stringify the value to ensure consistent comparison in filtering
        const valueToPass = rawValue === null || rawValue === undefined ? '' : String(rawValue);
        
        if (onDrilldown) {
          onDrilldown(nextLevel, valueToPass);
          return;
        }
      }
      
      // No levels configured - show linked records directly
      setCellSubmissionsDialog({
        open: true,
        dimensionField: '',
        dimensionValue: dimensionValue,
        dimensionLabel: 'Linked Records',
        submissionId: String(payload.parentId),
        crossRefTargetFormId: crossRefConfig.targetFormId,
        crossRefDisplayFields: crossRefConfig.drilldownDisplayFields,
        crossRefLinkedIds: payload._linkedSubmissionIds,
      });
      return;
    }
    
    // Get dimensionField from the data payload (xFieldName) or fallback to config
    const dimensionField = payload?._drilldownField || payload?.xFieldName || getActiveDrilldownFieldForCurrentData();
    const dimensionLabel = dimensionField ? getFormFieldName(dimensionField) : 'Field';
    
    // Check if drilldown is enabled and drilldown mode toggle is ON
    const drilldownLevels = getDrilldownLevels();
    // Build the list of drill filters already applied so the records dialog
    // can honor them whenever it is opened from a drilled-in chart.
    const priorDrillFilters: Array<{ field: string; value: string }> = (drilldownState?.values || []).map((v, i) => ({
      field: drilldownLevels[i] || '',
      value: v,
    })).filter(f => f.field && f.value !== undefined && f.value !== null && f.value !== '');

    if (isHierarchyDrilldownEnabled() && onDrilldown && drilldownLevels.length > 0 && isDrilldownClickActive()) {
      if (event) {
        event.stopPropagation();
      }
      const currentLevel = drilldownState?.values?.length || 0;
      // On the last hierarchy level, open the records table for the clicked value
      // (plus every prior drill filter). Intermediate levels advance drilldown.
      const isAtLastLevel = currentLevel >= drilldownLevels.length - 1;
      if (isAtLastLevel) {
        const lastLevelField = drilldownLevels[Math.min(currentLevel, drilldownLevels.length - 1)] || dimensionField;
        setCellSubmissionsDialog({
          open: true,
          dimensionField: lastLevelField,
          dimensionValue,
          dimensionLabel: getFormFieldName(lastLevelField) || dimensionLabel,
          additionalFilters: priorDrillFilters,
        });
        return;
      }

      const nextLevel = drilldownLevels[currentLevel];
      if (nextLevel && dimensionValue !== 'Not Specified') {
        onDrilldown(nextLevel, dimensionValue);
        return;
      }
    }
    
    // Drilldown mode is OFF or not enabled - open submissions dialog with the
    // currently displayed dimension plus any previously applied drill filters
    // so the listed records actually match what the user is looking at.
    setCellSubmissionsDialog({
      open: true,
      dimensionField,
      dimensionValue,
      dimensionLabel,
      additionalFilters: priorDrillFilters,
    });
  };
  const handleChartClick = (data: any, event?: any) => {
    // This will be handled by the drilldown controls instead of direct click
  };
  
  // Handle heatmap cell click - shows submissions for the row/column intersection
  const handleHeatmapCellClick = (rowValue: string, colValue: string, rowField?: string, colField?: string) => {
    const dimensionField = rowField || config.dimensions?.[0] || '';
    const dimensionLabel = dimensionField ? getFormFieldName(dimensionField) : 'Row';
    
    // Only set group field if we have an actual second dimension (not for 1D heatmaps)
    const hasSecondDimension = !!(colField || config.dimensions?.[1]);
    const groupFieldId = hasSecondDimension ? (colField || config.dimensions?.[1] || '') : '';
    const groupLabel = groupFieldId ? getFormFieldName(groupFieldId) : 'Column';
    
    // For 1D heatmaps (colValue is "Default"), don't pass groupValue to avoid filtering issues
    const effectiveGroupValue = hasSecondDimension && colValue !== 'Default' ? colValue : undefined;
    
    // For heatmap, we want to filter by both row and column values
    // We'll use the row as the primary dimension and add column info to the dialog
    setCellSubmissionsDialog({
      open: true,
      dimensionField,
      dimensionValue: rowValue,
      dimensionLabel,
      groupField: groupFieldId,
      groupValue: effectiveGroupValue,
      groupLabel,
    });
  };
  // Generate chart info summary for context
  const getChartInfoSummary = (): { 
    title: string; 
    formName: string;
    dimensionName: string | null;
    metricName: string;
    aggregation: string;
    groupByName: string | null;
    chartType: string;
  } => {
    const formName = config.formId ? getFormName(config.formId) : 'Form';
    const dimensionField = config.dimensions?.[0] || config.xAxis;
    const dimensionName = dimensionField ? getFormFieldName(dimensionField) : null;

    const metricField = config.metrics?.[0];
    const metricName = metricField ? getFormFieldName(metricField) : 'Records';

    // In compare mode, show "Compare" as aggregation type instead of count
    // Also handle cross-reference mode
    let aggregation: string;
    if (config.crossRefConfig?.enabled) {
      aggregation = config.crossRefConfig.mode || 'count';
    } else {
      const isCompareMode = config.compareMode && config.metrics && config.metrics.length === 2;
      aggregation = isCompareMode ? 'compare' : (config.metricAggregations?.[0]?.aggregation || config.aggregation || 'count');
    }
    const groupByName = config.groupByField && !config.groupingMode
      ? getFormFieldName(config.groupByField)
      : null;
    const chartType = config.type || config.chartType || 'bar';
    
    let title = '';

    if (config.compareMode && config.metrics && config.metrics.length === 2) {
      const compareField1 = getFormFieldName(config.metrics[0]);
      const compareField2 = getFormFieldName(config.metrics[1]);
      title = dimensionName
        ? `Compare ${compareField1} vs ${compareField2} by ${dimensionName}`
        : `Compare ${compareField1} vs ${compareField2}`;
    } else if (config.groupingMode && config.dimensions && config.dimensions.length > 0) {
      const hierarchy = config.dimensions.map(id => getFormFieldName(id)).join(' → ');
      title = `Count of Records · Drill ${hierarchy}`;
    } else if (aggregation === 'count') {
      title = dimensionName ? `Count of Records by ${dimensionName}` : 'Count of Records';
    } else {
      const aggLabel = aggregation.charAt(0).toUpperCase() + aggregation.slice(1);
      title = dimensionName 
        ? `${aggLabel} of ${metricName} by ${dimensionName}` 
        : `${aggLabel} of ${metricName}`;
    }
    
    return { title, formName, dimensionName, metricName, aggregation, groupByName, chartType };
  };

  // Generate cross-reference specific tooltip content
  const getCrossRefTooltipContent = (payload: any, label: string): React.ReactNode => {
    if (!payload || payload.length === 0) return null;
    
    const crossRefConfig = config.crossRefConfig;
    const mode = crossRefConfig?.mode;
    const isCountMode = mode === 'count';
    const isCompareMode = mode === 'compare';
    
    // Get source and target form names
    const sourceFormName = config.formId ? getFormName(config.formId) : 'Source Form';
    const targetFormName = crossRefConfig?.targetFormId ? getFormName(crossRefConfig.targetFormId) : 'Referenced Form';
    
    // Get field names for better labels
    const sourceLabelFieldName = crossRefConfig?.sourceLabelFieldId 
      ? getFormFieldName(crossRefConfig.sourceLabelFieldId) 
      : 'Record';
    const targetMetricFieldName = crossRefConfig?.targetMetricFieldId 
      ? getFormFieldName(crossRefConfig.targetMetricFieldId) 
      : 'Value';
    
    const aggregation = crossRefConfig?.targetAggregation || 'sum';
    const aggLabel = aggregation.charAt(0).toUpperCase() + aggregation.slice(1);
    
    const data = payload[0]?.payload;
    const value = payload[0]?.value;
    
    return (
      <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[220px]">
        {/* Header - Source record */}
        <div className="font-medium text-sm mb-2 pb-2 border-b border-border">
          {label}
        </div>
        
        {/* Value display based on mode */}
        <div className="space-y-2">
          {isCountMode ? (
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Linked Records:</span>
              <span className="font-semibold text-lg">{value?.toLocaleString()}</span>
            </div>
          ) : isCompareMode ? (
            <div className="space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">{data?.xFieldLabel || 'X-Axis'}:</span>
                <span className="font-semibold">{data?.xRaw || data?.name}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">{data?.yFieldLabel || 'Y-Axis'}:</span>
                <span className="font-semibold">{data?.yRaw || data?.rawYValue || value}</span>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">{aggLabel} of {targetMetricFieldName}:</span>
                <span className="font-semibold text-lg">{typeof value === 'number' ? value.toLocaleString() : value}</span>
              </div>
            </div>
          )}
        </div>
        
        {/* Context info */}
        <div className="text-xs text-muted-foreground mt-3 pt-2 border-t border-border space-y-1">
          <div>From: <span className="text-foreground">{sourceFormName}</span></div>
          <div>Linked to: <span className="text-foreground">{targetFormName}</span></div>
        </div>
        
        <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
          Click to view linked records
        </div>
      </div>
    );
  };

  // Generate enhanced tooltip content
  const getEnhancedTooltipContent = (payload: any, label: string): React.ReactNode => {
    if (!payload || payload.length === 0) return null;
    
    // Use cross-reference tooltip if in cross-ref mode
    if (config.crossRefConfig?.enabled) {
      return getCrossRefTooltipContent(payload, label);
    }
    
    const formName = config.formId ? getFormName(config.formId) : 'Form';
    const dimensionField = config.dimensions?.[0] || config.xAxis;
    const dimensionName = dimensionField ? getFormFieldName(dimensionField) : (config.metrics?.[0] ? getFormFieldName(config.metrics[0]) : 'Field');

    // In compare mode, we treat values as raw field values (no aggregation)
    const aggregation = config.compareMode
      ? 'value'
      : config.metricAggregations?.[0]?.aggregation || config.aggregation || 'count';

    const aggLabel = aggregation === 'count'
      ? 'Count'
      : aggregation === 'value'
        ? 'Value'
        : aggregation.charAt(0).toUpperCase() + aggregation.slice(1);
    
    return (
      <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[200px]">
        <div className="text-xs text-muted-foreground mb-2">
          {formName}
        </div>
        <div className="space-y-2">
          {payload.map((entry: any, idx: number) => {
            const metricName = entry.name || entry.dataKey;

            // Always resolve field IDs to readable names
            // For compare mode, the series name IS the display name already
            // For normal mode, resolve the field ID to a field name
            const fieldDisplayName = config.compareMode
              ? metricName
              : (typeof metricName === 'string' && metricName !== 'value' 
                  ? getFormFieldName(metricName) || metricName
                  : dimensionName);

            return (
              <div key={idx} className="space-y-1">
                <div className="flex items-center gap-2">
                  <div 
                    className="icon-xs rounded-sm" 
                    style={{ backgroundColor: entry.color || entry.fill }} 
                  />
                  <span className="text-sm text-muted-foreground">Field: <span className="text-foreground">{fieldDisplayName}</span></span>
                </div>
                <div className="pl-5 text-sm">
                  {aggLabel}: <span className="font-semibold">{entry.value}</span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="text-xs text-muted-foreground mt-2">
          {dimensionName}: {label}
        </div>
        <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
          Click bar to view records
        </div>
      </div>
    );
  };

  const renderChart = () => {
    if (loading) {
      return <div className="flex items-center justify-center h-64">
          <div className="text-muted-foreground">Loading chart data...</div>
        </div>;
    }
    if (!chartData.length) {
      return <div className="flex items-center justify-center h-64">
          <div className="text-center">
            <div className="text-muted-foreground mb-2">No data available</div>
            <div className="text-sm text-muted-foreground">Configure the chart settings to display data</div>
          </div>
        </div>;
    }

    // Sanitize chart data - ensure all numeric values are valid numbers (not NaN/undefined)
    // Preserve string values for display fields (xRaw, yRaw, field names, IDs, cross-ref parent IDs)
    const preserveAsStringKeys = ['name', '_drilldownData', 'xRaw', 'yRaw', 'xOriginal', 'yOriginal', 'xFieldName', 'yFieldName', 'xFieldLabel', 'yFieldLabel', 'submissionId', '_legendMapping', '_xLegendMapping', '_yLegendMapping', 'rawSecondaryValue', 'rawYValue', '_isCompareEncoded', '_isCrossRefCompare', '_hasTextX', '_hasTextY', '_xIsText', '_yIsText', 'parentId', 'parentRefId', 'linkedSubmissionId', '_linkedSubmissionIds', '_allParentIds', '_allParentRefIds', '_optionColor', '_optionImage', '_xOptionColor', '_yOptionColor', '_xOptionImage', '_yOptionImage', '_drilldownField', '_drilldownValue', 'rawValue'];
    let sanitizedChartData = chartData.map(item => {
      const sanitized: any = { name: item.name || 'Unknown' };
      Object.keys(item).forEach(key => {
        if (preserveAsStringKeys.includes(key)) {
          sanitized[key] = item[key];
        } else {
          const val = Number(item[key]);
          sanitized[key] = isNaN(val) || !isFinite(val) ? 0 : val;
        }
      });
      return sanitized;
    });

    // Apply maxDataPoints limit if configured
    if (config.maxDataPoints && config.maxDataPoints > 0) {
      sanitizedChartData = sanitizedChartData.slice(0, config.maxDataPoints);
    }

    // Calculate safe domain for Y axis to prevent NaN errors - use 0.5 increments
    const getYAxisDomain = (data: any[], metricKey: string): [number, number] => {
      if (!data || data.length === 0) return [0, 5]; // Safe default with nice 0.5 range
      const values = data.map(item => {
        const val = Number(item[metricKey]);
        return isNaN(val) || !isFinite(val) ? 0 : val;
      }).filter(v => isFinite(v));
      if (values.length === 0) return [0, 5]; // Safe default
      const maxVal = Math.max(...values, 0);
      const minVal = Math.min(...values, 0);
      // Return safe default if all values are 0 or invalid
      if (!isFinite(maxVal) || (maxVal === 0 && minVal === 0)) return [0, 5];
      // Round max up to next 0.5 increment for clean ticks
      const safeMax = Math.ceil((maxVal * 1.1) * 2) / 2;
      const safeMin = Math.floor(Math.min(0, minVal) * 2) / 2;
      return [safeMin, Math.max(safeMax, 0.5)];
    };
    
    // Calculate Y-axis ticks with 0.5 increments
    const getYAxisTicks = (data: any[], metricKey: string): number[] => {
      const [min, max] = getYAxisDomain(data, metricKey);
      const ticks: number[] = [];
      for (let i = min; i <= max; i += 0.5) {
        ticks.push(Math.round(i * 10) / 10); // Avoid floating point precision issues
      }
      return ticks;
    };

    // Determine the primary metric to display
    let primaryMetric = 'value'; // Default fallback
    
    // For cross-reference charts, prioritize 'value' or 'count' since processed data uses these standard keys
    const isCrossRefMetricMode = config.crossRefConfig?.enabled && config.crossRefConfig?.crossRefFieldId;
    
    if (isCrossRefMetricMode || config.groupingMode) {
      // Grouping / cross-ref data uses standard 'value' or 'count' keys
      if (sanitizedChartData.length > 0) {
        if (sanitizedChartData[0].hasOwnProperty('value') && sanitizedChartData[0].value !== undefined) {
          primaryMetric = 'value';
        } else if (sanitizedChartData[0].hasOwnProperty('count')) {
          primaryMetric = 'count';
        }
      }
    } else if (config.metrics && config.metrics.length > 0) {
      primaryMetric = config.metrics[0];
    } else if (config.yAxis) {
      primaryMetric = config.yAxis;
    } else if (config.aggregationType === 'count' || config.aggregation === 'count') {
      primaryMetric = 'count';
    }

    // Ensure the primary metric exists in the data
    if (sanitizedChartData.length > 0 && !sanitizedChartData[0].hasOwnProperty(primaryMetric)) {
      // Fallback to available keys - prioritize 'value' and 'count' first for cross-ref compatibility
      const preferredKeys = ['value', 'count'];
      const preferredMatch = preferredKeys.find(key => sanitizedChartData[0].hasOwnProperty(key) && typeof sanitizedChartData[0][key] === 'number');
      
      if (preferredMatch) {
        primaryMetric = preferredMatch;
      } else {
        const availableKeys = Object.keys(sanitizedChartData[0]).filter(key => key !== 'name' && key !== '_drilldownData' && typeof sanitizedChartData[0][key] === 'number');
        if (availableKeys.length > 0) {
          primaryMetric = availableKeys[0];
        } else {
          // No valid numeric keys found - show no data message
          return <div className="flex items-center justify-center h-64">
            <div className="text-center">
              <div className="text-muted-foreground mb-2">No numeric data available</div>
              <div className="text-sm text-muted-foreground">Configure the chart with valid numeric metrics</div>
            </div>
          </div>;
        }
      }
    }

    // Final safety check: ensure we actually have some non-zero numeric data for the primary metric
    // Also check for encoded legend data (text compare mode) which has encodedValue field
    const hasEncodedData = sanitizedChartData.some(item => item._legendMapping && item.encodedValue > 0);
    const hasValidNumericData = hasEncodedData || sanitizedChartData.some(item => {
      const val = Number(item[primaryMetric]);
      return !isNaN(val) && isFinite(val) && val !== 0;
    });

    if (!hasValidNumericData) {
      return <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="text-muted-foreground mb-2">No numeric data available</div>
          <div className="text-sm text-muted-foreground">Current configuration does not produce any numeric values to chart.</div>
        </div>
      </div>;
    }

    const chartType = config.type || config.chartType || 'bar';

    const showLegend = config.showLegend !== false;
    const chartMargin = cartesianMargin(showLegend);
    const categoryHeight = categoryAxisHeight(
      sanitizedChartData.map((item) => item.name ?? item.xRaw ?? item.xLabel ?? ''),
      { title: !showLegend },
    );

    // Get ALL dimension-based data keys from ALL data items (for multi-dimensional charts OR grouped charts OR compare mode)
    // Important: Must scan all items because different records may have different keys (e.g., John has Canada, George has Finland)
    const allNumericKeys = new Set<string>();
    // Keys to exclude from dimension detection (internal keys and duplicates)
    const excludedKeys = new Set(['name', '_drilldownData', 'x', 'y', 'xFieldName', 'yFieldName', 'xRaw', 'yRaw', 'submissionId', 'value', 'count', '_isCompareEncoded', 'rawYValue', 'encodedValue', 'parentId', 'parentRefId', '_linkedSubmissionIds', '_allParentIds', '_allParentRefIds', '_optionColor', '_optionImage', '_drilldownField', '_drilldownValue']);
    sanitizedChartData.forEach(item => {
      Object.keys(item).forEach(key => {
        if (!excludedKeys.has(key) && !key.startsWith('_') && typeof item[key] === 'number') {
          allNumericKeys.add(key);
        }
      });
    });
    let dimensionKeys = Array.from(allNumericKeys);
    
    // For cross-reference charts, also treat as compare mode if data has x/y properties
    const isCrossRefChart = config.crossRefConfig?.enabled && sanitizedChartData.length > 0 && 
      sanitizedChartData[0].hasOwnProperty('x') && sanitizedChartData[0].hasOwnProperty('y');
    const isCompareMode = (config.compareMode && config.metrics && config.metrics.length === 2) || isCrossRefChart;
    // Grouping mode is always a single series (count) at the current drill level —
    // config.dimensions.length > 1 must NOT flip into multi-series rendering or
    // bars disappear (dimensionKeys is empty when data only has value/count).
    const isGroupingDrillMode = !!config.groupingMode;
    const isCalculateMode = !config.compareMode && !isGroupingDrillMode && config.metrics?.length === 1 && !config.groupByField;
    // Cross-reference drilldown should always be treated as single-dimensional
    const isCrossRefDrilldown = config.crossRefConfig?.enabled && config.crossRefConfig?.drilldownEnabled && drilldownState?.values?.length > 0;
    const isMultiDimensional = !isCalculateMode && !isCrossRefDrilldown && !isGroupingDrillMode && ((config.dimensions && config.dimensions.length > 1) || (config.groupByField && dimensionKeys.length > 1) || dimensionKeys.length > 1);

    // For multi-dimensional charts, limit the number of series to avoid cluttered display
    if (isMultiDimensional && dimensionKeys.length > 8) {
      // Sort by total value and take top 8 series
      const seriesValues = dimensionKeys.map(key => ({
        key,
        total: sanitizedChartData.reduce((sum, item) => sum + (item[key] || 0), 0)
      }));
      seriesValues.sort((a, b) => b.total - a.total);
      dimensionKeys = seriesValues.slice(0, 8).map(s => s.key);
    }

    // Compare mode: render with X/Y axis format using selected chart type
    // Skip standard compare rendering if using encoded legend mode (data has _legendMapping)
    const hasEncodedLegend = sanitizedChartData.length > 0 && sanitizedChartData[0]._legendMapping;
    if (isCompareMode && !hasEncodedLegend) {
      // For cross-reference charts, use crossRefConfig field IDs; for regular compare mode, use metrics
      const field1Id = config.crossRefConfig?.compareXFieldId || (config.metrics?.[0]);
      const field2Id = config.crossRefConfig?.compareYFieldId || (config.metrics?.[1]);
      const field1Name = field1Id ? getFormFieldName(field1Id) : 'X Axis';
      const field2Name = field2Id ? getFormFieldName(field2Id) : 'Y Axis';

      // Calculate safe domains for X and Y axes
      const xValues = sanitizedChartData.map(d => Number(d.x)).filter(v => isFinite(v));
      const yValues = sanitizedChartData.map(d => Number(d.y)).filter(v => isFinite(v));
      const xMax = xValues.length > 0 ? Math.max(...xValues) : 10;
      const yMax = yValues.length > 0 ? Math.max(...yValues) : 10;
      const xDomain: [number, number] = [0, Math.ceil(xMax * 1.1) || 10];
      const yDomain: [number, number] = [0, Math.ceil(yMax * 1.1) || 10];

      // Sort data by x value for line/area charts
      const sortedData = [...sanitizedChartData].sort((a, b) => (a.x || 0) - (b.x || 0));

      const compareTooltip = (
        <Tooltip 
          content={({ payload }) => {
            if (!payload || payload.length === 0) return null;
            const data = payload[0]?.payload;
            if (!data) return null;
            return (
              <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                <div className="font-medium mb-2">{data.name}</div>
                <div className="space-y-1 text-sm">
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">{data.xFieldName || field1Name}:</span>
                    <span className="font-semibold">{data.x}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">{data.yFieldName || field2Name}:</span>
                    <span className="font-semibold">{data.y}</span>
                  </div>
                </div>
              </div>
            );
          }}
        />
      );

      // Render based on selected chart type
      if (chartType === 'line') {
        return (
          <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsLineChart data={sortedData} margin={chartMargin}>
                  <XAxis 
                    type="number" 
                    dataKey="x" 
                    tick={{ fontSize: 11 }}
                    domain={xDomain}
                    label={xAxisTitle(field1Name, showLegend)}
                  />
                  <YAxis width={numericYAxisWidth} 
                    type="number" 
                    dataKey="y" 
                    tick={{ fontSize: 11 }}
                    domain={yDomain}
                    label={yAxisTitle(field2Name)}
                  />
                  {compareTooltip}
                  <Line type="monotone" dataKey="y" stroke={colors[0]} strokeWidth={2} dot={{ fill: colors[0], r: 4, cursor: 'pointer', onClick: (props: any) => handleBarClick(props, 0) }} activeDot={{ r: 8, stroke: colors[0], strokeWidth: 2, cursor: 'pointer', onClick: (props: any) => handleBarClick(props, 0) }} />
                  {chartLegend(config.showLegend !== false)}
                </RechartsLineChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
      }

      if (chartType === 'area') {
        return (
          <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsAreaChart data={sortedData} margin={chartMargin}>
                  <XAxis 
                    type="number" 
                    dataKey="x" 
                    tick={{ fontSize: 11 }}
                    domain={xDomain}
                    label={xAxisTitle(field1Name, showLegend)}
                  />
                  <YAxis width={numericYAxisWidth} 
                    type="number" 
                    dataKey="y" 
                    tick={{ fontSize: 11 }}
                    domain={yDomain}
                    label={yAxisTitle(field2Name)}
                  />
                  {compareTooltip}
                  <Area type="monotone" dataKey="y" stroke={colors[0]} fill={colors[0]} fillOpacity={0.3} dot={{ r: 4, cursor: 'pointer', onClick: (props: any) => handleBarClick(props, 0) }} activeDot={{ r: 8, stroke: colors[0], strokeWidth: 2, cursor: 'pointer', onClick: (props: any) => handleBarClick(props, 0) }} />
                  {chartLegend(config.showLegend !== false)}
                </RechartsAreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
      }

      if (chartType === 'bar') {
        // Bar chart = vertical bars in compare mode (X-axis field on horizontal, Y-axis field determines height)
        const barData = sortedData.map((item, idx) => ({
          ...item,
          xLabel: item.xRaw || item.name || String(item.x), // Use text value from Field 1 for X-axis label
        }));

        return (
          <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={chartMargin}>
                  <XAxis 
                    dataKey="xLabel" 
                    tick={{ fontSize: 11 }}
                    angle={-45}
                    textAnchor="end"
                    height={categoryHeight}
                    interval={0}
                    label={xAxisTitle(field1Name, showLegend)}
                  />
                  <YAxis width={numericYAxisWidth} 
                    tick={{ fontSize: 11 }}
                    domain={yDomain}
                    label={yAxisTitle(field2Name)}
                  />
                  <Tooltip 
                    content={({ payload }) => {
                      if (!payload || payload.length === 0) return null;
                      const data = payload[0]?.payload;
                      if (!data) return null;
                      return (
                        <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                          <div className="font-medium mb-2">{data.name}</div>
                          <div className="space-y-1 text-sm">
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">{field1Name} (X):</span>
                              <span className="font-semibold">{data.x}</span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">{field2Name} (Y):</span>
                              <span className="font-semibold">{data.y}</span>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />
                  {chartLegend(config.showLegend !== false)}
                  <Bar
                    dataKey="y" 
                    name={field2Name} 
                    style={{ cursor: 'pointer' }}
                    onClick={(data, idx) => handleBarClick({ ...(data?.payload || data), _drilldownField: config.metrics?.[0] || config.dimensions?.[0] || config.xAxis || '' }, idx)}
                    activeBar={{ fillOpacity: 0.8, stroke: 'hsl(var(--foreground))', strokeWidth: 2 }}
                  >
                    {barData.map((entry, index) => (
                      <Cell 
                        key={`cell-${index}`} 
                        fill={colors[index % colors.length]} 
                        style={{ cursor: 'pointer' }}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="text-xs text-muted-foreground text-center mt-2">
              Click a bar to view the record
            </div>
          </div>
        );
      }

      if (chartType === 'column') {
        // Column chart = vertical bars in compare mode
        const barData = sortedData.map((item, idx) => ({
          ...item,
          xLabel: item.xRaw || item.name || String(item.x), // Use text value from Field 1 for X-axis label
        }));

        return (
          <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={chartMargin}>
                  <XAxis 
                    dataKey="xLabel" 
                    tick={{ fontSize: 11 }}
                    angle={-45}
                    textAnchor="end"
                    height={categoryHeight}
                    interval={0}
                    label={xAxisTitle(field1Name, showLegend)}
                  />
                  <YAxis width={numericYAxisWidth} 
                    tick={{ fontSize: 11 }}
                    domain={yDomain}
                    label={yAxisTitle(field2Name)}
                  />
                  <Tooltip 
                    content={({ payload }) => {
                      if (!payload || payload.length === 0) return null;
                      const data = payload[0]?.payload;
                      if (!data) return null;
                      return (
                        <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                          <div className="font-medium mb-2">{data.name}</div>
                          <div className="space-y-1 text-sm">
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">{field1Name} (X):</span>
                              <span className="font-semibold">{data.x}</span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">{field2Name} (Y):</span>
                              <span className="font-semibold">{data.y}</span>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />
                  {chartLegend(config.showLegend !== false)}
                  <Bar
                    dataKey="y" 
                    name={field2Name} 
                    style={{ cursor: 'pointer' }}
                    onClick={(data, idx) => handleBarClick({ ...(data?.payload || data), _drilldownField: config.metrics?.[0] || config.dimensions?.[0] || config.xAxis || '' }, idx)}
                    activeBar={{ fillOpacity: 0.8, stroke: 'hsl(var(--foreground))', strokeWidth: 2 }}
                  >
                    {barData.map((entry, index) => (
                      <Cell 
                        key={`cell-${index}`} 
                        fill={colors[index % colors.length]} 
                        style={{ cursor: 'pointer' }}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="text-xs text-muted-foreground text-center mt-2">
              Click a bar to view the record
            </div>
          </div>
        );
      }

      // Handle scatter chart type explicitly
      if (chartType === 'scatter') {
        // Get legend mappings from the first data point (these indicate text values that were encoded)
        let compareXMapping = sanitizedChartData[0]?._xLegendMapping || [];
        let compareYMapping = sanitizedChartData[0]?._yLegendMapping || [];
        
        // Check if we have actual numeric Y values (not encoded text) - look at the raw y values
        // For numeric fields, yRaw will be a number or a numeric string
        const yRawValues = sanitizedChartData.map(d => d.yRaw !== undefined ? d.yRaw : d.y);
        const yIsNumeric = yRawValues.every(v => v === null || v === undefined || v === '' || !isNaN(Number(v)));
        
        // For X-axis, check if values are text that need encoding
        const xRawValues = sanitizedChartData.map(d => d.xRaw || d.name || d.x);
        const xIsNumeric = xRawValues.every(v => v === null || v === undefined || v === '' || !isNaN(Number(v)));
        
        // Only use mappings if the axis is truly text (not numeric)
        const hasCompareXMapping = !xIsNumeric && (compareXMapping.length > 0 || xRawValues.some(v => typeof v === 'string' && isNaN(Number(v))));
        const hasCompareYMapping = !yIsNumeric && (compareYMapping.length > 0 || yRawValues.some(v => typeof v === 'string' && isNaN(Number(v))));
        
        // Create mappings inline for text X-axis if needed
        if (hasCompareXMapping && compareXMapping.length === 0) {
          const uniqueX = [...new Set(xRawValues.map(v => String(v)))].filter(v => v && v !== 'undefined').sort();
          compareXMapping = uniqueX.map((label, idx) => ({ number: idx + 1, label }));
        }
        
        // Create mappings inline for text Y-axis if needed
        if (hasCompareYMapping && compareYMapping.length === 0) {
          const uniqueY = [...new Set(yRawValues.map(v => String(v)))].filter(v => v && v !== 'undefined').sort();
          compareYMapping = uniqueY.map((label, idx) => ({ number: idx + 1, label }));
        }
        
        // Transform data - encode text values to numbers if mappings exist, preserve numeric values
        const scatterCompareData = sanitizedChartData.map((item, idx) => {
          const xRaw = item.xRaw || item.name || item.x;
          const yRaw = item.yRaw !== undefined ? item.yRaw : item.y;
          
          // For X value: encode if text mapping exists, otherwise use numeric value
          let xEncoded = item.x;
          if (hasCompareXMapping) {
            const xMap = compareXMapping.find((m: any) => m.label === String(xRaw));
            xEncoded = xMap ? xMap.number : (typeof item.x === 'number' ? item.x : idx + 1);
          } else if (!isNaN(Number(xRaw))) {
            xEncoded = Number(xRaw);
          }
          
          // For Y value: preserve numeric values, only encode if truly text
          let yEncoded = item.y;
          if (hasCompareYMapping) {
            const yMap = compareYMapping.find((m: any) => m.label === String(yRaw));
            yEncoded = yMap ? yMap.number : (typeof item.y === 'number' ? item.y : idx + 1);
          } else if (!isNaN(Number(yRaw))) {
            // Y is numeric - use the actual numeric value
            yEncoded = Number(yRaw);
          }
          
          return {
            ...item,
            x: xEncoded,
            y: yEncoded,
            xOriginal: xRaw,
            yOriginal: yRaw,
          };
        });
        
        // Calculate domains based on text or numeric mode
        const compareXDomain = hasCompareXMapping 
          ? [0.5, compareXMapping.length + 0.5] as [number, number]
          : xDomain;
        
        // For Y-axis: if numeric, calculate proper domain from actual values
        let compareYDomain: [number, number];
        if (hasCompareYMapping) {
          compareYDomain = [0.5, compareYMapping.length + 0.5];
        } else {
          // Numeric Y - calculate proper domain with padding
          const numericYValues = scatterCompareData.map(d => Number(d.y)).filter(v => !isNaN(v));
          if (numericYValues.length > 0) {
            const minY = Math.min(...numericYValues);
            const maxY = Math.max(...numericYValues);
            const yPadding = (maxY - minY) * 0.1 || 1;
            compareYDomain = [Math.floor(minY - yPadding), Math.ceil(maxY + yPadding)];
          } else {
            compareYDomain = [0, 100]; // Default fallback
          }
        }
        
        return (
          <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsScatterChart margin={chartMargin}>
                  <XAxis 
                    type="number" 
                    dataKey="x" 
                    name={field1Name}
                    tick={{ fontSize: 11 }}
                    angle={hasCompareXMapping ? -45 : 0}
                    textAnchor={hasCompareXMapping ? "end" : "middle"}
                    height={hasCompareXMapping ? categoryHeight : 36}
                    interval={0}
                    ticks={hasCompareXMapping ? compareXMapping.map((m: any) => m.number) : undefined}
                    tickFormatter={hasCompareXMapping ? (value) => {
                      const mapping = compareXMapping.find((m: any) => m.number === value);
                      return mapping ? mapping.label : String(value);
                    } : undefined}
                    domain={compareXDomain}
                    label={xAxisTitle(field1Name, showLegend)}
                  />
                  <YAxis 
                    type="number" 
                    dataKey="y" 
                    name={field2Name}
                    tick={{ fontSize: 11 }}
                    width={hasCompareYMapping ? 100 : numericYAxisWidth}
                    ticks={hasCompareYMapping ? compareYMapping.map((m: any) => m.number) : undefined}
                    tickFormatter={hasCompareYMapping ? (value) => {
                      const mapping = compareYMapping.find((m: any) => m.number === value);
                      return mapping ? mapping.label : String(value);
                    } : undefined}
                    domain={compareYDomain}
                    label={yAxisTitle(field2Name)}
                  />
                  <Tooltip 
                    cursor={{ strokeDasharray: '3 3' }}
                    content={({ payload }) => {
                      if (!payload || payload.length === 0) return null;
                      const data = payload[0]?.payload;
                      if (!data) return null;
                      return (
                        <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                          <div className="font-medium mb-2">{data.xOriginal || data.xRaw || data.name || 'Data Point'}</div>
                          <div className="space-y-1 text-sm">
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">{data.xFieldLabel || data.xFieldName || field1Name}:</span>
                              <span className="font-semibold">{data.xOriginal || data.xRaw || data.x}</span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">{data.yFieldLabel || data.yFieldName || field2Name}:</span>
                              <span className="font-semibold">{data.yOriginal || data.yRaw || data.y}</span>
                            </div>
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
                            Click point to view record
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Scatter 
                    data={scatterCompareData} 
                    fill={colors[0]}
                    shape="circle"
                    style={{ cursor: 'pointer' }}
                    onClick={(data: any) => handleBarClick(data?.payload || data, 0)}
                  />
                </RechartsScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
      }

      // Handle bubble chart in compare mode - same behavior as scatter chart
      if (chartType === 'bubble') {
        // Get legend mappings from the first data point (these indicate text values that were encoded)
        let bubbleCompareXMapping = sanitizedChartData[0]?._xLegendMapping || [];
        let bubbleCompareYMapping = sanitizedChartData[0]?._yLegendMapping || [];
        
        // Check if we have actual numeric Y values (not encoded text) - look at the raw y values
        const bubbleYRawValues = sanitizedChartData.map(d => d.yRaw !== undefined ? d.yRaw : d.y);
        const bubbleYIsNumeric = bubbleYRawValues.every(v => v === null || v === undefined || v === '' || !isNaN(Number(v)));
        
        // For X-axis, check if values are text that need encoding
        const bubbleXRawValues = sanitizedChartData.map(d => d.xRaw || d.name || d.x);
        const bubbleXIsNumeric = bubbleXRawValues.every(v => v === null || v === undefined || v === '' || !isNaN(Number(v)));
        
        // Only use mappings if the axis is truly text (not numeric)
        const hasBubbleCompareXMapping = !bubbleXIsNumeric && (bubbleCompareXMapping.length > 0 || bubbleXRawValues.some(v => typeof v === 'string' && isNaN(Number(v))));
        const hasBubbleCompareYMapping = !bubbleYIsNumeric && (bubbleCompareYMapping.length > 0 || bubbleYRawValues.some(v => typeof v === 'string' && isNaN(Number(v))));
        
        // Create mappings inline for text X-axis if needed
        if (hasBubbleCompareXMapping && bubbleCompareXMapping.length === 0) {
          const uniqueX = [...new Set(bubbleXRawValues.map(v => String(v)))].filter(v => v && v !== 'undefined').sort();
          bubbleCompareXMapping = uniqueX.map((label, idx) => ({ number: idx + 1, label }));
        }
        
        // Create mappings inline for text Y-axis if needed
        if (hasBubbleCompareYMapping && bubbleCompareYMapping.length === 0) {
          const uniqueY = [...new Set(bubbleYRawValues.map(v => String(v)))].filter(v => v && v !== 'undefined').sort();
          bubbleCompareYMapping = uniqueY.map((label, idx) => ({ number: idx + 1, label }));
        }
        
        // Transform data - encode text values to numbers if mappings exist, preserve numeric values
        const bubbleTransformedData = sanitizedChartData.map((item, idx) => {
          const xRaw = item.xRaw || item.name || item.x;
          const yRaw = item.yRaw !== undefined ? item.yRaw : item.y;
          
          // For X value: encode if text mapping exists, otherwise use numeric value
          let xEncoded = item.x;
          if (hasBubbleCompareXMapping) {
            const xMap = bubbleCompareXMapping.find((m: any) => m.label === String(xRaw));
            xEncoded = xMap ? xMap.number : (typeof item.x === 'number' ? item.x : idx + 1);
          } else if (!isNaN(Number(xRaw))) {
            xEncoded = Number(xRaw);
          }
          
          // For Y value: preserve numeric values, only encode if truly text
          let yEncoded = item.y;
          if (hasBubbleCompareYMapping) {
            const yMap = bubbleCompareYMapping.find((m: any) => m.label === String(yRaw));
            yEncoded = yMap ? yMap.number : (typeof item.y === 'number' ? item.y : idx + 1);
          } else if (!isNaN(Number(yRaw))) {
            // Y is numeric - use the actual numeric value
            yEncoded = Number(yRaw);
          }
          
          return {
            ...item,
            x: xEncoded,
            y: yEncoded,
            xOriginal: xRaw,
            yOriginal: yRaw,
          };
        });
        
        // Calculate domains based on text or numeric mode
        const bubbleCompareXDomain = hasBubbleCompareXMapping 
          ? [0.5, bubbleCompareXMapping.length + 0.5] as [number, number]
          : xDomain;
        
        // For Y-axis: if numeric, calculate proper domain from actual values
        let bubbleCompareYDomain: [number, number];
        if (hasBubbleCompareYMapping) {
          bubbleCompareYDomain = [0.5, bubbleCompareYMapping.length + 0.5];
        } else {
          // Numeric Y - calculate proper domain with padding
          const numericYValues = bubbleTransformedData.map(d => Number(d.y)).filter(v => !isNaN(v));
          if (numericYValues.length > 0) {
            const minY = Math.min(...numericYValues);
            const maxY = Math.max(...numericYValues);
            const yPadding = (maxY - minY) * 0.1 || 1;
            bubbleCompareYDomain = [Math.floor(minY - yPadding), Math.ceil(maxY + yPadding)];
          } else {
            bubbleCompareYDomain = [0, 100]; // Default fallback
          }
        }
        
        // Bubble chart uses transformed data with x, y properties
        // Size is based on y value (or a configured sizeField if available)
        const bubbleData = bubbleTransformedData.map((item, idx) => ({
          ...item,
          size: Math.abs(Number(item.y) || 10),
          xLabel: item.xOriginal || item.xRaw || item.name || String(item.x),
        }));
        
        // Calculate size scale
        const sizeValues = bubbleData.map(d => d.size);
        const maxSize = Math.max(...sizeValues, 1);
        const minSize = Math.min(...sizeValues, 0);
        const sizeScale = (size: number) => {
          const normalized = maxSize === minSize ? 0.5 : (size - minSize) / (maxSize - minSize);
          return 8 + normalized * 25; // Size range from 8 to 33
        };
        
        return (
          <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsScatterChart margin={chartMargin}>
                  <XAxis 
                    type="number" 
                    dataKey="x" 
                    name={field1Name}
                    tick={{ fontSize: 11 }}
                    angle={hasBubbleCompareXMapping ? -45 : 0}
                    textAnchor={hasBubbleCompareXMapping ? "end" : "middle"}
                    height={hasBubbleCompareXMapping ? categoryHeight : 36}
                    interval={0}
                    ticks={hasBubbleCompareXMapping ? bubbleCompareXMapping.map((m: any) => m.number) : undefined}
                    tickFormatter={hasBubbleCompareXMapping ? (value) => {
                      const mapping = bubbleCompareXMapping.find((m: any) => m.number === value);
                      return mapping ? mapping.label : String(value);
                    } : undefined}
                    domain={bubbleCompareXDomain}
                    label={xAxisTitle(field1Name, showLegend)}
                  />
                  <YAxis 
                    type="number" 
                    dataKey="y" 
                    name={field2Name}
                    tick={{ fontSize: 11 }}
                    width={hasBubbleCompareYMapping ? 100 : numericYAxisWidth}
                    ticks={hasBubbleCompareYMapping ? bubbleCompareYMapping.map((m: any) => m.number) : undefined}
                    tickFormatter={hasBubbleCompareYMapping ? (value) => {
                      const mapping = bubbleCompareYMapping.find((m: any) => m.number === value);
                      return mapping ? mapping.label : String(value);
                    } : undefined}
                    domain={bubbleCompareYDomain}
                    label={yAxisTitle(field2Name)}
                  />
                  <Tooltip 
                    cursor={{ strokeDasharray: '3 3' }}
                    content={({ payload }) => {
                      if (!payload || payload.length === 0) return null;
                      const data = payload[0]?.payload;
                      if (!data) return null;
                      return (
                        <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                          <div className="font-medium mb-2">{data.xOriginal || data.xRaw || data.name || 'Data Point'}</div>
                          <div className="space-y-1 text-sm">
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">{data.xFieldLabel || data.xFieldName || field1Name}:</span>
                              <span className="font-semibold">{data.xOriginal || data.xRaw || data.x}</span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">{data.yFieldLabel || data.yFieldName || field2Name}:</span>
                              <span className="font-semibold">{data.yOriginal || data.yRaw || data.y}</span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">Size:</span>
                              <span className="font-semibold">{data.size}</span>
                            </div>
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
                            Click bubble to view records
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Scatter 
                    data={bubbleData} 
                    fill={colors[0]}
                    style={{ cursor: 'pointer' }}
                    onClick={(data: any) => handleBarClick(data?.payload || data, 0)}
                  >
                    {bubbleData.map((entry, index) => (
                      <Cell 
                        key={`bubble-${index}`}
                        fill={colors[index % colors.length]}
                        r={sizeScale(entry.size)}
                        style={{ cursor: 'pointer' }}
                      />
                    ))}
                  </Scatter>
                </RechartsScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
      }

      // Handle pie chart in compare mode
      if (chartType === 'pie') {
        const pieData = sortedData.map((item, idx) => ({
          name: item.xRaw || item.name || String(item.x),
          value: Number(item.y) || 0,
          ...item
        }));
        return (
          <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsPieChart margin={pieChartLayout(showLegend).margin}>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy={pieChartLayout(showLegend).cy}
                    outerRadius={pieChartLayout(showLegend).outerRadius}
                    label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                    labelLine={true}
                    style={{ cursor: 'pointer' }}
                    onClick={(data: any) => handleBarClick(data?.payload || data, 0)}
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={colors[index % colors.length]} />
                    ))}
                  </Pie>
                  <Tooltip content={({ payload }) => {
                    if (!payload || payload.length === 0) return null;
                    const data = payload[0]?.payload;
                    if (!data) return null;
                    return (
                      <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3">
                        <div className="font-medium">{data.name}</div>
                        <div className="text-sm text-muted-foreground">{field2Name}: {data.value}</div>
                      </div>
                    );
                  }} />
                  {chartLegend(config.showLegend !== false)}
                </RechartsPieChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
      }

      // Handle donut chart in compare mode
      if (chartType === 'donut') {
        const pieData = sortedData.map((item, idx) => ({
          name: item.xRaw || item.name || String(item.x),
          value: Number(item.y) || 0,
          ...item
        }));
        return (
          <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsPieChart margin={pieChartLayout(showLegend).margin}>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy={pieChartLayout(showLegend).cy}
                    innerRadius="40%"
                    outerRadius={pieChartLayout(showLegend).outerRadius}
                    label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                    labelLine={true}
                    style={{ cursor: 'pointer' }}
                    onClick={(data: any) => handleBarClick(data?.payload || data, 0)}
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={colors[index % colors.length]} />
                    ))}
                  </Pie>
                  <Tooltip content={({ payload }) => {
                    if (!payload || payload.length === 0) return null;
                    const data = payload[0]?.payload;
                    if (!data) return null;
                    return (
                      <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3">
                        <div className="font-medium">{data.name}</div>
                        <div className="text-sm text-muted-foreground">{field2Name}: {data.value}</div>
                      </div>
                    );
                  }} />
                  {chartLegend(config.showLegend !== false)}
                </RechartsPieChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
      }

      // Handle heatmap in compare mode
      if (chartType === 'heatmap') {
        // For heatmap in compare mode, treat x as row and y as value
        const heatmapData = sortedData.map((item, idx) => ({
          x: item.xRaw || item.name || String(item.x),
          y: field2Name,
          value: Number(item.y) || 0,
          ...item
        }));
        const maxValue = Math.max(...heatmapData.map(d => d.value), 1);
        
        return (
          <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsScatterChart margin={chartMargin}>
                  <XAxis 
                    type="category" 
                    dataKey="x" 
                    tick={{ fontSize: 11 }}
                    angle={-45}
                    textAnchor="end"
                    height={categoryHeight}
                    interval={0}
                    label={xAxisTitle(field1Name, showLegend)}
                  />
                  <YAxis width={textYAxisWidth} 
                    type="category" 
                    dataKey="y" 
                    tick={{ fontSize: 11 }}
                    label={yAxisTitle(field2Name)}
                  />
                  <Tooltip content={({ payload }) => {
                    if (!payload || payload.length === 0) return null;
                    const data = payload[0]?.payload;
                    if (!data) return null;
                    return (
                      <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3">
                        <div className="font-medium">{data.x}</div>
                        <div className="text-sm text-muted-foreground">Value: {data.value}</div>
                      </div>
                    );
                  }} />
                  <Scatter 
                    data={heatmapData}
                    shape={(props: any) => {
                      const { cx, cy, payload } = props;
                      const intensity = payload.value / maxValue;
                      const color = `hsl(${220 - intensity * 180}, 70%, ${70 - intensity * 40}%)`;
                      return (
                        <rect
                          x={cx - 20}
                          y={cy - 15}
                          width={40}
                          height={30}
                          fill={color}
                          rx={4}
                          style={{ cursor: 'pointer' }}
                          onClick={() => handleBarClick(payload, 0)}
                        />
                      );
                    }}
                  />
                </RechartsScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
      }

      // Default to bar chart for unsupported types in compare mode
      const defaultBarData = sortedData.map((item, idx) => ({
        ...item,
        xLabel: item.xRaw || item.name || String(item.x),
      }));

      return (
        <div className="relative w-full h-full min-h-0">
          <div className="absolute inset-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={defaultBarData} margin={chartMargin}>
                <XAxis 
                  dataKey="xLabel" 
                  tick={{ fontSize: 11 }}
                  angle={-45}
                  textAnchor="end"
                  height={categoryHeight}
                  interval={0}
                  label={xAxisTitle(field1Name, showLegend)}
                />
                <YAxis width={numericYAxisWidth} 
                  tick={{ fontSize: 11 }}
                  domain={yDomain}
                  label={yAxisTitle(field2Name)}
                />
                {compareTooltip}
                <Bar
                  dataKey="y" 
                  name={field2Name} 
                  style={{ cursor: 'pointer' }}
                  onClick={(data, idx) => handleBarClick(data?.payload || data, idx)}
                >
                  {defaultBarData.map((entry, index) => (
                    <Cell 
                      key={`cell-${index}`} 
                      fill={colors[index % colors.length]} 
                      style={{ cursor: 'pointer' }}
                    />
                  ))}
                </Bar>
                {chartLegend(config.showLegend !== false)}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      );
    }
    
    // Encoded Legend Mode: special rendering with legend sidebar (for both Count and Compare modes)
    // Auto-detect by checking if data has _legendMapping property
    if (sanitizedChartData.length > 0 && sanitizedChartData[0]._legendMapping) {
      const legendMapping = sanitizedChartData[0]._legendMapping as { number: number; label: string; color?: string }[];
      const maxEncodedValue = Math.max(...sanitizedChartData.map(d => d.encodedValue || 0), 1);
      const isCompareEncoded = sanitizedChartData[0]._isCompareEncoded;
      
      // Get field names for labels - handle both count and compare modes
      // Resolve field names properly - if stored names look like IDs (contain hyphens with UUID pattern), re-resolve them
      const resolveFieldName = (storedName: string, fieldId: string | undefined): string => {
        // Check if stored name looks like a UUID (field ID) - 8-4-4-4-12 hex pattern
        const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
        if (storedName && !uuidPattern.test(storedName)) {
          return storedName; // Already a proper name
        }
        // Try to resolve from fieldId
        if (fieldId) {
          const resolved = getFormFieldName(fieldId);
          if (resolved && !uuidPattern.test(resolved)) {
            return resolved;
          }
        }
        return storedName || 'Unknown';
      };
      
      const xAxisFieldName = isCompareEncoded 
        ? resolveFieldName(sanitizedChartData[0].xFieldName, config.metrics?.[0])
        : (config.dimensions?.[0] ? getFormFieldName(config.dimensions[0]) : (config.metrics?.[0] ? getFormFieldName(config.metrics[0]) : 'Field'));
      const yAxisFieldName = isCompareEncoded
        ? resolveFieldName(sanitizedChartData[0].yFieldName, config.metrics?.[1])
        : (config.dimensions?.[1] ? getFormFieldName(config.dimensions[1]) : 'Value');
      
      // Render encoded legend chart based on chart type
      const renderEncodedChart = () => {
        if (chartType === 'pie' || chartType === 'donut') {
          const pieData = sanitizedChartData.map((item, idx) => ({
            name: item.name,
            value: item.encodedValue || 0,
            rawValue: item.rawSecondaryValue || item.rawYValue || '',
            ...item
          }));
          return (
            <RechartsPieChart margin={pieChartLayout(showLegend).margin}>
              <Pie
                data={pieData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy={pieChartLayout(showLegend).cy}
                innerRadius={chartType === 'donut' ? '40%' : 0}
                outerRadius={pieChartLayout(showLegend).outerRadius}
                label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                labelLine={true}
                style={{ cursor: 'pointer' }}
                onClick={(data: any) => handleBarClick(data?.payload || data, 0)}
              >
                {pieData.map((entry, index) => {
                  const pieColor = entry._yOptionColor || colors[index % colors.length];
                  return <Cell key={`cell-${index}`} fill={pieColor} />;
                })}
              </Pie>
              <Tooltip content={({ payload }) => {
                if (!payload || payload.length === 0) return null;
                const data = payload[0]?.payload;
                if (!data) return null;
                return (
                  <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3">
                    <div className="font-medium">{data.name}</div>
                    <div className="text-sm text-muted-foreground">{yAxisFieldName}: {data.rawValue}</div>
                  </div>
                );
              }} />
              {chartLegend(config.showLegend !== false)}
            </RechartsPieChart>
          );
        }

        if (chartType === 'line') {
          // Get Y-axis ticks and tick formatter from legend mapping
          const lineYAxisTicks = legendMapping.map((m: any) => m.number);
          const lineYAxisTickFormatter = (value: number) => {
            const mapping = legendMapping.find((m: any) => m.number === value);
            return mapping ? mapping.label : String(value);
          };
          
          return (
            <RechartsLineChart data={sanitizedChartData} margin={chartMargin}>
              <XAxis 
                dataKey="name" 
                tick={{ fontSize: 11 }}
                angle={-45}
                textAnchor="end"
                height={categoryHeight}
                interval={0}
                label={xAxisTitle(xAxisFieldName, showLegend)}
              />
              <YAxis width={textYAxisWidth} 
                type="number" 
                tick={{ fontSize: 11 }}
                domain={[0.5, maxEncodedValue + 0.5]}
                ticks={lineYAxisTicks}
                tickFormatter={lineYAxisTickFormatter}
                allowDecimals={false}
                label={yAxisTitle(yAxisFieldName)}
              />
              <Tooltip content={({ payload }) => {
                if (!payload || payload.length === 0) return null;
                const data = payload[0]?.payload;
                if (!data) return null;
                const rawValue = data.rawSecondaryValue || data.rawYValue || '';
                return (
                  <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                    <div className="font-medium mb-2">{data.name}</div>
                    <div className="space-y-1 text-sm">
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{xAxisFieldName}:</span>
                        <span className="font-semibold">{data.name}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{yAxisFieldName}:</span>
                        <span className="font-semibold">{rawValue}</span>
                      </div>
                    </div>
                  </div>
                );
              }} />
              <Line 
                type="monotone" 
                dataKey="encodedValue" 
                stroke={colors[0]} 
                strokeWidth={2} 
                dot={{ fill: colors[0], r: 4, cursor: 'pointer', onClick: (props: any) => handleBarClick(props, 0) }} 
              />
              {chartLegend(config.showLegend !== false)}
            </RechartsLineChart>
          );
        }

        if (chartType === 'area') {
          // Get Y-axis ticks and tick formatter from legend mapping
          const areaYAxisTicks = legendMapping.map((m: any) => m.number);
          const areaYAxisTickFormatter = (value: number) => {
            const mapping = legendMapping.find((m: any) => m.number === value);
            return mapping ? mapping.label : String(value);
          };
          
          return (
            <RechartsAreaChart data={sanitizedChartData} margin={chartMargin}>
              <XAxis 
                dataKey="name" 
                tick={{ fontSize: 11 }}
                angle={-45}
                textAnchor="end"
                height={categoryHeight}
                interval={0}
                label={xAxisTitle(xAxisFieldName, showLegend)}
              />
              <YAxis width={textYAxisWidth} 
                type="number" 
                tick={{ fontSize: 11 }}
                domain={[0.5, maxEncodedValue + 0.5]}
                ticks={areaYAxisTicks}
                tickFormatter={areaYAxisTickFormatter}
                allowDecimals={false}
                label={yAxisTitle(yAxisFieldName)}
              />
              <Tooltip content={({ payload }) => {
                if (!payload || payload.length === 0) return null;
                const data = payload[0]?.payload;
                if (!data) return null;
                const rawValue = data.rawSecondaryValue || data.rawYValue || '';
                return (
                  <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                    <div className="font-medium mb-2">{data.name}</div>
                    <div className="space-y-1 text-sm">
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{xAxisFieldName}:</span>
                        <span className="font-semibold">{data.name}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{yAxisFieldName}:</span>
                        <span className="font-semibold">{rawValue}</span>
                      </div>
                    </div>
                  </div>
                );
              }} />
              <Area 
                type="monotone" 
                dataKey="encodedValue" 
                stroke={colors[0]} 
                fill={colors[0]}
                fillOpacity={0.3}
                dot={{ r: 4, cursor: 'pointer', onClick: (props: any) => handleBarClick(props, 0) }} 
              />
              {chartLegend(config.showLegend !== false)}
            </RechartsAreaChart>
          );
        }

        if (chartType === 'scatter' || chartType === 'bubble') {
          // Both scatter and bubble charts use the same rendering in encoded mode
          const bubbleSizeField = config.sizeField;
          const bubbleSizeLabel = bubbleSizeField ? getFormFieldName(bubbleSizeField) : 'Size';
          
          // For bubble, calculate size scale
          const bubbleData = sanitizedChartData.map((item, idx) => {
            const sizeValue = bubbleSizeField ? (item[bubbleSizeField] || 10) : 10;
            return {
              ...item,
              size: typeof sizeValue === 'number' ? sizeValue : 10,
            };
          });
          const maxSize = Math.max(...bubbleData.map(d => d.size), 1);
          const minSize = Math.min(...bubbleData.map(d => d.size), 0);
          const sizeScale = (size: number) => {
            const normalized = maxSize === minSize ? 0.5 : (size - minSize) / (maxSize - minSize);
            return chartType === 'bubble' ? (5 + normalized * 25) : 5; // Fixed size for scatter, variable for bubble
          };
          
          // Get Y-axis ticks and tick formatter from legend mapping
          const yAxisTicks = legendMapping.map((m: any) => m.number);
          const yAxisTickFormatter = (value: number) => {
            const mapping = legendMapping.find((m: any) => m.number === value);
            return mapping ? mapping.label : String(value);
          };
          
          return (
            <RechartsScatterChart margin={chartMargin}>
              <XAxis 
                dataKey="name" 
                type="category"
                tick={{ fontSize: 11 }}
                angle={-45}
                textAnchor="end"
                height={categoryHeight}
                interval={0}
                label={xAxisTitle(xAxisFieldName, showLegend)}
              />
              <YAxis width={textYAxisWidth} 
                type="number" 
                dataKey="encodedValue"
                tick={{ fontSize: 11 }}
                ticks={yAxisTicks}
                tickFormatter={yAxisTickFormatter}
                domain={[0.5, maxEncodedValue + 0.5]}
                label={yAxisTitle(yAxisFieldName)}
              />
              <Tooltip content={({ payload }) => {
                if (!payload || payload.length === 0) return null;
                const data = payload[0]?.payload;
                if (!data) return null;
                const rawValue = data.rawSecondaryValue || data.rawYValue || '';
                return (
                  <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                    <div className="font-medium mb-2">{data.name}</div>
                    <div className="space-y-1 text-sm">
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{xAxisFieldName}:</span>
                        <span className="font-semibold">{data.name}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{yAxisFieldName}:</span>
                        <span className="font-semibold">{rawValue}</span>
                      </div>
                      {chartType === 'bubble' && bubbleSizeField && (
                        <div className="flex justify-between gap-4">
                          <span className="text-muted-foreground">{bubbleSizeLabel}:</span>
                          <span className="font-semibold">{data.size}</span>
                        </div>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
                      Click to view records
                    </div>
                  </div>
                );
              }} />
              <Scatter 
                data={chartType === 'bubble' ? bubbleData : sanitizedChartData}
                fill={colors[0]}
                style={{ cursor: 'pointer' }}
              >
                {(chartType === 'bubble' ? bubbleData : sanitizedChartData).map((entry, index) => (
                  <Cell 
                    key={`cell-${index}`}
                    fill={entry._yOptionColor || colors[index % colors.length]}
                    onClick={() => handleBarClick(entry, index)}
                    style={{ cursor: 'pointer' }}
                  />
                ))}
              </Scatter>
            </RechartsScatterChart>
          );
        }

        if (chartType === 'heatmap') {
          // Heatmap in encoded mode - use grid layout based on data
          const gridCols = config.gridColumns || Math.ceil(Math.sqrt(sanitizedChartData.length));
          const heatmapData = sanitizedChartData.map((item, index) => {
            const intensity = (item.encodedValue || 0) / maxEncodedValue;
            return {
              ...item,
              x: index % gridCols,
              y: Math.floor(index / gridCols),
              intensity,
            };
          });
          
          const effectiveAgg = config.metricAggregations?.[0]?.aggregation || config.aggregation || 'count';
          
          return (
            <div className="w-full h-full flex flex-col">
              <div className="text-sm text-muted-foreground mb-3">
                <span className="font-medium">{xAxisFieldName}</span>
                <span className="text-xs ml-2">(Value: {yAxisFieldName}, Aggregation: {effectiveAgg})</span>
              </div>
              <div className="flex-1 min-h-0 grid gap-1" style={{
                gridTemplateColumns: `repeat(${gridCols}, 1fr)`,
                gridTemplateRows: `repeat(${Math.ceil(heatmapData.length / gridCols)}, 1fr)`
              }}>
                {heatmapData.map((cell, index) => {
                  const intensity = cell.intensity;
                  const intensityPercent = (intensity * 100).toFixed(1);
                  const colorIndex = Math.floor(intensity * (colors.length - 1));
                  const safeColorIndex = Math.max(0, Math.min(colors.length - 1, isNaN(colorIndex) ? 0 : colorIndex));
                  const rawValue = cell.rawSecondaryValue || cell.rawYValue || '';
                  
                  return (
                    <HeatmapCell
                      key={index}
                      rowLabel={xAxisFieldName}
                      colLabel={yAxisFieldName}
                      rowValue={cell.name}
                      colValue={rawValue}
                      cellValue={cell.encodedValue || 0}
                      cellCount={1}
                      intensityLabel={yAxisFieldName}
                      aggregation={effectiveAgg}
                      intensityPercent={intensityPercent}
                      maxValue={maxEncodedValue}
                      backgroundColor={cell._yOptionColor || colors[safeColorIndex]}
                      textColor={intensity > 0.5 ? 'white' : 'black'}
                      onClick={() => handleBarClick(cell, index)}
                    />
                  );
                })}
              </div>
              {/* Color scale legend */}
              <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                <span>Low</span>
                <div className="flex h-3 rounded overflow-hidden flex-1 max-w-[200px]">
                  {colors.map((color, idx) => (
                    <div key={idx} style={{ backgroundColor: color, flex: 1 }} />
                  ))}
                </div>
                <span>High</span>
                <span className="ml-2 text-muted-foreground/70">(1 - {maxEncodedValue})</span>
              </div>
            </div>
          );
        }

        // Default: Bar chart
        // Get Y-axis ticks and tick formatter from legend mapping
        const barYAxisTicks = legendMapping.map((m: any) => m.number);
        const barYAxisTickFormatter = (value: number) => {
          const mapping = legendMapping.find((m: any) => m.number === value);
          return mapping ? mapping.label : String(value);
        };
        
        return (
          <BarChart 
            data={sanitizedChartData} 
            margin={chartMargin}
          >
            <XAxis 
              dataKey="name" 
              tick={{ fontSize: 11 }}
              angle={-45}
              textAnchor="end"
              height={categoryHeight}
              interval={0}
              label={xAxisTitle(xAxisFieldName, showLegend)} 
            />
            <YAxis width={textYAxisWidth} 
              type="number" 
              tick={{ fontSize: 11 }}
              domain={[0.5, maxEncodedValue + 0.5]}
              ticks={barYAxisTicks}
              tickFormatter={barYAxisTickFormatter}
              allowDecimals={false}
              label={yAxisTitle(yAxisFieldName)}
            />
            <Tooltip 
              content={({ payload }) => {
                if (!payload || payload.length === 0) return null;
                const data = payload[0]?.payload;
                if (!data) return null;
                // Handle both count mode (rawSecondaryValue) and compare mode (rawYValue)
                const rawValue = data.rawSecondaryValue || data.rawYValue || '';
                return (
                  <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                    <div className="font-medium mb-2">{data.name}</div>
                    <div className="space-y-1 text-sm">
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{xAxisFieldName}:</span>
                        <span className="font-semibold">{data.name}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{yAxisFieldName}:</span>
                        <span className="font-semibold">{rawValue}</span>
                      </div>
                    </div>
                  </div>
                );
              }}
            />
            <Bar 
              dataKey="encodedValue" 
              name="Encoded Value"
              style={{ cursor: 'pointer' }}
              onClick={(data, idx) => handleBarClick(data, idx)}
              activeBar={{ fillOpacity: 0.8, stroke: 'hsl(var(--foreground))', strokeWidth: 2 }}
            >
              {sanitizedChartData.map((entry, index) => {
                // Use Y-axis option color if available, otherwise fallback to default colors
                const barColor = entry._yOptionColor || colors[index % colors.length];
                return (
                  <Cell 
                    key={`cell-${index}`} 
                    fill={barColor} 
                    style={{ cursor: 'pointer' }}
                  />
                );
              })}
            </Bar>
            {chartLegend(config.showLegend !== false)}
          </BarChart>
        );
      };

      // Check if legend sidebar should be shown (default: true for text Y-axis)
      const showLegendSidebar = config.crossRefConfig?.showLegendSidebar !== false;
      
      return (
        <div className={`relative w-full h-full min-h-0 ${showLegendSidebar ? 'flex gap-4' : ''}`}>
          {/* Chart Area */}
          <div className={showLegendSidebar ? 'flex-1 relative min-w-0' : 'absolute inset-0'}>
            <ResponsiveContainer width="100%" height="100%">
              {renderEncodedChart()}
            </ResponsiveContainer>
          </div>
          
          {/* Legend Sidebar - only shown when enabled */}
          {showLegendSidebar && (
            <div className="w-40 shrink-0 border-l border-border pl-4">
              <div className="text-sm font-semibold mb-3 text-foreground">{yAxisFieldName} Legend</div>
              <div className="space-y-2 max-h-[250px] overflow-y-auto">
                {legendMapping.map(({ number, label, color }) => (
                  <div key={number} className="flex items-center gap-2 text-sm">
                    {/* Show color dot if option has a color, otherwise show number */}
                    {color ? (
                      <div 
                        className="icon-xl rounded-full flex items-center justify-center shrink-0 border border-border"
                        style={{ backgroundColor: color }}
                        title={`Color: ${color}`}
                      />
                    ) : (
                      <div 
                        className="icon-xl rounded flex items-center justify-center text-xs font-bold bg-muted text-foreground border border-border shrink-0"
                      >
                        {number}
                      </div>
                    )}
                    <span className="text-foreground truncate" title={label}>{label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }
    
    switch (chartType) {
      case 'bar':
        // Bar chart = vertical bars (categories on X-axis, values on Y-axis)
        return <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sanitizedChartData} margin={chartMargin}>
                  <XAxis 
                    dataKey="name" 
                    tick={{ fontSize: 11 }}
                    angle={-45}
                    textAnchor="end"
                    height={categoryHeight}
                    interval={0}
                    label={xAxisTitle(config.xAxisLabel
                        || (config.groupingMode
                          ? getFormFieldName(getActiveDrilldownFieldForCurrentData())
                          : getFormFieldName(primaryMetric)), config.showLegend !== false)} 
                  />
                  <YAxis width={numericYAxisWidth} 
                    type="number" 
                    tick={{ fontSize: 11 }}
                    domain={getYAxisDomain(sanitizedChartData, primaryMetric)} 
                    ticks={getYAxisTicks(sanitizedChartData, primaryMetric)} 
                    allowDataOverflow={false}
                    label={yAxisTitle(config.yAxisLabel || (config.groupingMode ? 'Count' : 'Value'))}
                  />
                   <Tooltip 
                    content={({ payload, label }) => getEnhancedTooltipContent(payload, label)}
                    contentStyle={{
                      backgroundColor: 'transparent',
                      border: 'none',
                      borderRadius: 'var(--radius)',
                      fontSize: '12px',
                      padding: 0,
                    }} 
                  />
                   
                   {isMultiDimensional ?
                // Render separate bars for each dimension value
                dimensionKeys.map((key, index) => {
                  const barColor = colors[index % colors.length];
                  return (
                    <Bar 
                      key={key} 
                      dataKey={key} 
                      fill={barColor} 
                      name={key} 
                      style={{ cursor: 'pointer' }} 
                      onClick={(data, idx) => handleBarClick(data, idx)}
                      activeBar={{ fill: barColor, fillOpacity: 0.8, stroke: 'hsl(var(--foreground))', strokeWidth: 2 }}
                    />
                  );
                }) :
                // Single dimension - render primary metric with multi-colored bars
                <>
                  <Bar 
                    dataKey={primaryMetric} 
                    name={getFormFieldName(primaryMetric)} 
                    style={{ cursor: 'pointer' }} 
                    onClick={(data, idx) => handleBarClick(data, idx)}
                    activeBar={{ fillOpacity: 0.8, stroke: 'hsl(var(--foreground))', strokeWidth: 2 }}
                  >
                    {sanitizedChartData.map((entry, index) => (
                      <Cell 
                        key={`cell-${index}`} 
                        fill={colors[index % colors.length]} 
                        style={{ cursor: 'pointer' }}
                      />
                    ))}
                  </Bar>
                  {config.metrics && config.metrics.length > 1 && config.metrics.slice(1).map((metric, metricIndex) => (
                    <Bar 
                      key={metric} 
                      dataKey={metric} 
                      name={getFormFieldName(metric)} 
                      style={{ cursor: 'pointer' }} 
                      onClick={(data, idx) => handleBarClick(data, idx)}
                      activeBar={{ fillOpacity: 0.8, stroke: 'hsl(var(--foreground))', strokeWidth: 2 }}
                    >
                      {sanitizedChartData.map((entry, index) => (
                        <Cell 
                          key={`cell-${metric}-${index}`} 
                          fill={colors[(index + metricIndex + 1) % colors.length]} 
                          style={{ cursor: 'pointer' }}
                        />
                      ))}
                    </Bar>
                  ))}
                </>}
                {chartLegend(config.showLegend !== false)}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>;
      case 'column':
        return <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sanitizedChartData} margin={chartMargin}>
                  <XAxis dataKey="name" tick={{
                  fontSize: 11
                }} angle={-45} textAnchor="end" height={categoryHeight} interval={0} label={xAxisTitle(config.xAxisLabel
                    || (config.groupingMode
                      ? getFormFieldName(getActiveDrilldownFieldForCurrentData())
                      : getFormFieldName(primaryMetric)), config.showLegend !== false)} />
                  <YAxis width={numericYAxisWidth} tick={{
                  fontSize: 11
                }} label={yAxisTitle(config.yAxisLabel || (config.groupingMode ? 'Count' : 'Value'))} domain={getYAxisDomain(sanitizedChartData, primaryMetric)} ticks={getYAxisTicks(sanitizedChartData, primaryMetric)} allowDataOverflow={false} />
                  <Tooltip 
                    content={({ payload, label }) => getEnhancedTooltipContent(payload, label)}
                    contentStyle={{
                      backgroundColor: 'transparent',
                      border: 'none',
                      borderRadius: 'var(--radius)',
                      fontSize: '12px',
                      padding: 0,
                    }} 
                  />
                   
                   {isMultiDimensional ?
                // Render separate bars for each dimension value
                dimensionKeys.map((key, index) => {
                  const barColor = colors[index % colors.length];
                  return (
                    <Bar 
                      key={key} 
                      dataKey={key} 
                      fill={barColor} 
                      name={key} 
                      style={{ cursor: 'pointer' }} 
                      onClick={(data, idx) => handleBarClick(data, idx)}
                      activeBar={{ fill: barColor, fillOpacity: 0.8, stroke: 'hsl(var(--foreground))', strokeWidth: 2 }}
                    />
                  );
                }) :
                // Single dimension - render primary metric with multi-colored bars
                <>
                  <Bar 
                    dataKey={primaryMetric} 
                    name={getFormFieldName(primaryMetric)} 
                    style={{ cursor: 'pointer' }} 
                    onClick={(data, idx) => handleBarClick(data, idx)}
                    activeBar={{ fillOpacity: 0.8, stroke: 'hsl(var(--foreground))', strokeWidth: 2 }}
                  >
                    {sanitizedChartData.map((entry, index) => (
                      <Cell 
                        key={`cell-${index}`} 
                        fill={colors[index % colors.length]} 
                        style={{ cursor: 'pointer' }}
                      />
                    ))}
                  </Bar>
                  {config.metrics && config.metrics.length > 1 && config.metrics.slice(1).map((metric, metricIndex) => (
                    <Bar 
                      key={metric} 
                      dataKey={metric} 
                      name={getFormFieldName(metric)} 
                      style={{ cursor: 'pointer' }} 
                      onClick={(data, idx) => handleBarClick(data, idx)}
                      activeBar={{ fillOpacity: 0.8, stroke: 'hsl(var(--foreground))', strokeWidth: 2 }}
                    >
                      {sanitizedChartData.map((entry, index) => (
                        <Cell 
                          key={`cell-${metric}-${index}`} 
                          fill={colors[(index + metricIndex + 1) % colors.length]} 
                          style={{ cursor: 'pointer' }}
                        />
                      ))}
                    </Bar>
                  ))}
                </>}
                {chartLegend(config.showLegend !== false)}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>;
      case 'pie':
        return <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsPieChart margin={pieChartLayout(config.showLegend !== false).margin}>
                  <Pie data={sanitizedChartData} nameKey="name" cx="50%" cy={pieChartLayout(config.showLegend !== false).cy} outerRadius={pieChartLayout(config.showLegend !== false).outerRadius} fill="#8884d8" dataKey={primaryMetric} label={({
                  name,
                  value,
                  percent
                }) => `${name}: ${value} (${(percent * 100).toFixed(0)}%)`} style={{
                  cursor: 'pointer'
                }} onClick={(data, idx) => isHierarchyDrilldownEnabled() ? handlePieClick(data) : handleBarClick(data, idx)}>
                    {sanitizedChartData.map((entry, index) => <Cell key={`cell-${index}`} fill={colors[index % colors.length]} style={{
                    cursor: 'pointer'
                  }} />)}
                  </Pie>
                  <Tooltip 
                    content={({ payload }) => {
                      if (!payload || payload.length === 0) return null;
                      const data = payload[0]?.payload;
                      if (!data) return null;
                      const numValue = Number(data[primaryMetric]) || 0;
                      const total = sanitizedChartData.reduce((sum, item) => sum + (Number(item[primaryMetric]) || 0), 0);
                      const percentage = total > 0 ? ((numValue / total) * 100).toFixed(1) : '0';
                      return (
                        <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                          <div className="font-medium mb-2">{data.name || 'Unknown'}</div>
                          <div className="space-y-1 text-sm">
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">Value:</span>
                              <span className="font-semibold">{numValue}</span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">Percentage:</span>
                              <span className="font-semibold">{percentage}%</span>
                            </div>
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
                            {isHierarchyDrilldownEnabled() ? 'Click slice to drill down' : 'Click slice to view records'}
                          </div>
                        </div>
                      );
                    }}
                  />
                  {chartLegend(config.showLegend !== false)}
              </RechartsPieChart>
              </ResponsiveContainer>
            </div>
          </div>;
      case 'donut':
        return <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsPieChart margin={pieChartLayout(config.showLegend !== false).margin}>
                  <Pie data={sanitizedChartData} nameKey="name" cx="50%" cy={pieChartLayout(config.showLegend !== false).cy} innerRadius="42%" outerRadius={pieChartLayout(config.showLegend !== false).outerRadius} fill="#8884d8" dataKey={primaryMetric} label={({
                  name,
                  value,
                  percent
                }) => `${name}: ${value} (${(percent * 100).toFixed(0)}%)`} style={{ cursor: 'pointer' }} onClick={(data, idx) => isHierarchyDrilldownEnabled() ? handlePieClick(data) : handleBarClick(data, idx)}>
                    {sanitizedChartData.map((entry, index) => <Cell key={`cell-${index}`} fill={colors[index % colors.length]} style={{ cursor: 'pointer' }} />)}
                  </Pie>
                   <Tooltip 
                    content={({ payload }) => {
                      if (!payload || payload.length === 0) return null;
                      const data = payload[0]?.payload;
                      if (!data) return null;
                      const numValue = Number(data[primaryMetric]) || 0;
                      const total = sanitizedChartData.reduce((sum, item) => sum + (Number(item[primaryMetric]) || 0), 0);
                      const percentage = total > 0 ? ((numValue / total) * 100).toFixed(1) : '0';
                      return (
                        <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                          <div className="font-medium mb-2">{data.name || 'Unknown'}</div>
                          <div className="space-y-1 text-sm">
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">Value:</span>
                              <span className="font-semibold">{numValue}</span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">Percentage:</span>
                              <span className="font-semibold">{percentage}%</span>
                            </div>
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
                            {isHierarchyDrilldownEnabled() ? 'Click slice to drill down' : 'Click slice to view records'}
                          </div>
                        </div>
                      );
                    }}
                  />
                  {chartLegend(config.showLegend !== false)}
                </RechartsPieChart>
              </ResponsiveContainer>
            </div>
          </div>;
      case 'line':
        return <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsLineChart data={sanitizedChartData} margin={chartMargin}>
                  <XAxis dataKey="name" tick={{
                  fontSize: 11
                }} angle={-45} textAnchor="end" height={categoryHeight} interval={0} label={xAxisTitle(config.xAxisLabel
                    || (config.groupingMode
                      ? getFormFieldName(getActiveDrilldownFieldForCurrentData())
                      : getFormFieldName(primaryMetric)), config.showLegend !== false)} />
                  <YAxis width={numericYAxisWidth} tick={{
                  fontSize: 11
                }} label={yAxisTitle(config.yAxisLabel || (config.groupingMode ? 'Count' : 'Value'))} domain={getYAxisDomain(sanitizedChartData, primaryMetric)} ticks={getYAxisTicks(sanitizedChartData, primaryMetric)} allowDataOverflow={false} />
                  <Tooltip 
                    content={({ payload, label }) => {
                      if (!payload || payload.length === 0) return null;
                      return (
                        <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                          <div className="font-medium mb-2">{label || 'Data Point'}</div>
                          <div className="space-y-1 text-sm">
                            {payload.map((entry: any, idx: number) => {
                              const displayName = isMultiDimensional ? entry.name : getFormFieldName(entry.dataKey || entry.name);
                              return (
                                <div key={idx} className="flex justify-between gap-4">
                                  <span className="text-muted-foreground flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                                    {displayName}:
                                  </span>
                                  <span className="font-semibold">{entry.value}</span>
                                </div>
                              );
                            })}
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
                            Click point to view records
                          </div>
                        </div>
                      );
                    }}
                  />
                   
                   {isMultiDimensional ?
                // Render separate lines for each dimension value
                dimensionKeys.map((key, index) => <Line key={key} type="monotone" dataKey={key} stroke={colors[index % colors.length]} strokeWidth={3} name={key} dot={{
                  fill: colors[index % colors.length],
                  stroke: 'hsl(var(--background))',
                  strokeWidth: 2,
                  r: 5,
                  cursor: 'pointer',
                  onClick: (props: any) => handleBarClick(props, index)
                }} activeDot={(props: any) => (
                  <circle 
                    cx={props.cx} 
                    cy={props.cy} 
                    r={8} 
                    fill={colors[index % colors.length]} 
                    stroke="hsl(var(--background))" 
                    strokeWidth={2} 
                    cursor="pointer"
                    onClick={() => handleBarClick(props, index)}
                  />
                )} />) :
                // Single dimension - render primary metric and additional metrics if any
                <>
                        <Line type="monotone" dataKey={primaryMetric} stroke={colors[0]} strokeWidth={3} name={getFormFieldName(primaryMetric)} dot={{
                    fill: colors[0],
                    stroke: 'hsl(var(--background))',
                    strokeWidth: 2,
                    r: 5,
                    cursor: 'pointer',
                    onClick: (props: any) => handleBarClick(props, 0)
                  }} activeDot={(props: any) => (
                    <circle 
                      cx={props.cx} 
                      cy={props.cy} 
                      r={8} 
                      fill={colors[0]} 
                      stroke="hsl(var(--background))" 
                      strokeWidth={2} 
                      cursor="pointer"
                      onClick={() => handleBarClick(props, 0)}
                    />
                  )} />
                        {config.metrics && config.metrics.length > 1 && config.metrics.slice(1).map((metric, index) => <Line key={metric} type="monotone" dataKey={metric} stroke={colors[(index + 1) % colors.length]} strokeWidth={3} name={getFormFieldName(metric)} dot={{
                    fill: colors[(index + 1) % colors.length],
                    stroke: 'hsl(var(--background))',
                    strokeWidth: 2,
                    r: 5,
                    cursor: 'pointer',
                    onClick: (props: any) => handleBarClick(props, index + 1)
                  }} activeDot={(props: any) => (
                    <circle 
                      cx={props.cx} 
                      cy={props.cy} 
                      r={8} 
                      fill={colors[(index + 1) % colors.length]} 
                      stroke="hsl(var(--background))" 
                      strokeWidth={2} 
                      cursor="pointer"
                      onClick={() => handleBarClick(props, index + 1)}
                    />
                  )} />)}
                     </>}
                {chartLegend(config.showLegend !== false)}
                </RechartsLineChart>
              </ResponsiveContainer>
            </div>
          </div>;
      case 'area':
        return <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsAreaChart data={sanitizedChartData} margin={chartMargin}>
                  <XAxis dataKey="name" tick={{
                  fontSize: 11
                }} angle={-45} textAnchor="end" height={categoryHeight} interval={0} label={xAxisTitle(config.xAxisLabel
                    || (config.groupingMode
                      ? getFormFieldName(getActiveDrilldownFieldForCurrentData())
                      : getFormFieldName(primaryMetric)), config.showLegend !== false)} />
                  <YAxis width={numericYAxisWidth} tick={{
                  fontSize: 11
                }} label={yAxisTitle(config.yAxisLabel || (config.groupingMode ? 'Count' : 'Value'))} domain={getYAxisDomain(sanitizedChartData, primaryMetric)} ticks={getYAxisTicks(sanitizedChartData, primaryMetric)} allowDataOverflow={false} />
                  <Tooltip 
                    content={({ payload, label }) => {
                      if (!payload || payload.length === 0) return null;
                      return (
                        <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                          <div className="font-medium mb-2">{label || 'Data Point'}</div>
                          <div className="space-y-1 text-sm">
                            {payload.map((entry: any, idx: number) => {
                              const displayName = getFormFieldName(entry.dataKey || entry.name);
                              return (
                                <div key={idx} className="flex justify-between gap-4">
                                  <span className="text-muted-foreground flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color || entry.fill }} />
                                    {displayName}:
                                  </span>
                                  <span className="font-semibold">{entry.value}</span>
                                </div>
                              );
                            })}
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
                            Click point to view records
                          </div>
                        </div>
                      );
                    }}
                  />
                   
                   <Area type="monotone" dataKey={primaryMetric} stroke={colors[0]} fill={colors[0]} fillOpacity={0.6} name={getFormFieldName(primaryMetric)} dot={{ r: 5, fill: colors[0], stroke: 'hsl(var(--background))', strokeWidth: 2, cursor: 'pointer', onClick: (props: any) => handleBarClick(props, 0) }} activeDot={(props: any) => (
                    <circle 
                      cx={props.cx} 
                      cy={props.cy} 
                      r={8} 
                      fill={colors[0]} 
                      stroke="hsl(var(--background))" 
                      strokeWidth={2} 
                      cursor="pointer"
                      onClick={() => handleBarClick(props, 0)}
                    />
                  )} />
                   {config.metrics && config.metrics.length > 1 && config.metrics.slice(1).map((metric, index) => <Area key={metric} type="monotone" dataKey={metric} stroke={colors[(index + 1) % colors.length]} fill={colors[(index + 1) % colors.length]} fillOpacity={0.6} name={getFormFieldName(metric)} dot={{ r: 5, fill: colors[(index + 1) % colors.length], stroke: 'hsl(var(--background))', strokeWidth: 2, cursor: 'pointer', onClick: (props: any) => handleBarClick(props, index + 1) }} activeDot={(props: any) => (
                    <circle 
                      cx={props.cx} 
                      cy={props.cy} 
                      r={8} 
                      fill={colors[(index + 1) % colors.length]} 
                      stroke="hsl(var(--background))" 
                      strokeWidth={2} 
                      cursor="pointer"
                      onClick={() => handleBarClick(props, index + 1)}
                    />
                )} />)}
                {chartLegend(config.showLegend !== false)}
                </RechartsAreaChart>
              </ResponsiveContainer>
            </div>
          </div>;
      case 'scatter':
        // Scatter plot - handle both numeric and text field values
        const scatterXLabel = config.xAxisLabel || (config.metrics?.[0] ? getFormFieldName(config.metrics[0]) : 'X-Axis');
        const scatterYLabel = config.yAxisLabel || (config.metrics?.[1] ? getFormFieldName(config.metrics[1]) : 'Y-Axis');
        
        // Get legend mappings from the first data point OR create them if text values detected
        let scatterXMapping = sanitizedChartData[0]?._xLegendMapping || [];
        let scatterYMapping = sanitizedChartData[0]?._yLegendMapping || [];
        
        // Check for explicit text flags from cross-reference processing
        const hasExplicitTextXFlag = sanitizedChartData.some(d => d._hasTextX === true);
        const hasExplicitTextYFlag = sanitizedChartData.some(d => d._hasTextY === true);
        
        // Detect text values - check if x/y are text that need encoding
        const scatterXValues = sanitizedChartData.map(d => d.xRaw !== undefined ? d.xRaw : (d.x || d.name));
        const scatterYValues = sanitizedChartData.map(d => d.yRaw !== undefined ? d.yRaw : (d.y || d.value));
        
        // Use explicit flags if available, otherwise detect from values
        const scatterHasTextX = hasExplicitTextXFlag || (scatterXMapping.length === 0 && scatterXValues.some(v => typeof v === 'string' && isNaN(Number(v))));
        const scatterHasTextY = hasExplicitTextYFlag || (scatterYMapping.length === 0 && scatterYValues.some(v => typeof v === 'string' && isNaN(Number(v))));
        
        // Create mappings inline if text is detected but no mapping exists
        if (scatterHasTextX && scatterXMapping.length === 0) {
          const uniqueX = [...new Set(scatterXValues.map(v => String(v)))].filter(v => v && v !== 'undefined').sort();
          scatterXMapping = uniqueX.map((label, idx) => ({ number: idx + 1, label }));
        }
        if (scatterHasTextY && scatterYMapping.length === 0) {
          const uniqueY = [...new Set(scatterYValues.map(v => String(v)))].filter(v => v && v !== 'undefined').sort();
          scatterYMapping = uniqueY.map((label, idx) => ({ number: idx + 1, label }));
        }
        
        const hasXMapping = scatterXMapping.length > 0;
        const hasYMapping = scatterYMapping.length > 0;
        
        // Transform data - encode text values to numbers if mappings exist
        // Grouping / single-series data often has { name, value } without x/y — map those in.
        const scatterTransformedData = sanitizedChartData.map((item, idx) => {
          const xRaw = item.xRaw !== undefined ? item.xRaw : (item.x !== undefined ? item.x : item.name);
          const yRaw = item.yRaw !== undefined ? item.yRaw : (
            item.y !== undefined ? item.y : (item[primaryMetric] !== undefined ? item[primaryMetric] : item.value)
          );
          
          // Encode x value if we have a mapping
          let xEncoded = typeof item.x === 'number' ? item.x : undefined;
          if (hasXMapping) {
            const xMapping = scatterXMapping.find((m: any) => m.label === String(xRaw));
            xEncoded = xMapping ? xMapping.number : (typeof item.x === 'number' ? item.x : idx + 1);
          } else if (xEncoded === undefined) {
            const n = Number(xRaw);
            xEncoded = isFinite(n) ? n : idx + 1;
          }
          
          // Encode y value if we have a mapping
          let yEncoded = typeof item.y === 'number' ? item.y : undefined;
          if (hasYMapping) {
            const yMapping = scatterYMapping.find((m: any) => m.label === String(yRaw));
            yEncoded = yMapping ? yMapping.number : (typeof item.y === 'number' ? item.y : idx + 1);
          } else if (yEncoded === undefined) {
            const n = Number(yRaw);
            yEncoded = isFinite(n) ? n : 0;
          }
          
          return {
            ...item,
            x: xEncoded,
            y: yEncoded,
            xOriginal: xRaw,
            yOriginal: yRaw,
          };
        });
        
        const scatterAxisXLabel = config.groupingMode
          ? (config.xAxisLabel || getFormFieldName(getActiveDrilldownFieldForCurrentData()) || 'Category')
          : scatterXLabel;
        const scatterAxisYLabel = config.groupingMode
          ? (config.yAxisLabel || 'Count')
          : scatterYLabel;
        return <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsScatterChart margin={chartMargin}>
                  <XAxis 
                    type="number"
                    dataKey="x"
                    tick={{ fontSize: 11 }} 
                    name={scatterAxisXLabel}
                    angle={(scatterHasTextX || hasXMapping) ? -45 : 0}
                    textAnchor={(scatterHasTextX || hasXMapping) ? "end" : "middle"}
                    height={(scatterHasTextX || hasXMapping) ? categoryHeight : 36}
                    interval={0}
                    ticks={hasXMapping ? scatterXMapping.map((m: any) => m.number) : undefined}
                    tickFormatter={hasXMapping ? (value) => {
                      const mapping = scatterXMapping.find((m: any) => m.number === value);
                      return mapping ? mapping.label : String(value);
                    } : undefined}
                    label={config.showLegend !== false ? undefined : {
                      value: scatterAxisXLabel,
                      position: 'insideBottom',
                      offset: (scatterHasTextX || hasXMapping) ? -20 : -5
                    }} 
                    domain={hasXMapping ? [0.5, scatterXMapping.length + 0.5] : ['auto', 'auto']}
                  />
                  <YAxis 
                    type="number"
                    dataKey="y" 
                    tick={{ fontSize: 11 }} 
                    name={scatterAxisYLabel}
                    width={(scatterHasTextY || hasYMapping) ? 100 : numericYAxisWidth}
                    ticks={hasYMapping ? scatterYMapping.map((m: any) => m.number) : undefined}
                    tickFormatter={hasYMapping ? (value) => {
                      const mapping = scatterYMapping.find((m: any) => m.number === value);
                      return mapping ? mapping.label : String(value);
                    } : undefined}
                    label={yAxisTitle(scatterAxisYLabel)}
                    domain={hasYMapping ? [0.5, scatterYMapping.length + 0.5] : ['auto', 'auto']}
                  />
                  <Tooltip 
                    cursor={{ strokeDasharray: '3 3' }}
                    content={({ payload }) => {
                      if (!payload || payload.length === 0) return null;
                      const data = payload[0]?.payload;
                      if (!data) return null;
                      return (
                        <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                          <div className="font-medium mb-2">{data.name || data.xOriginal || data.xRaw || 'Data Point'}</div>
                          <div className="space-y-1 text-sm">
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">{scatterAxisXLabel}:</span>
                              <span className="font-semibold">{data.xOriginal || data.xRaw || data.x}</span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-muted-foreground">{scatterAxisYLabel}:</span>
                              <span className="font-semibold">{data.yOriginal || data.yRaw || data.y}</span>
                            </div>
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
                            Click point to view records
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Scatter 
                    name={scatterAxisYLabel}
                    data={scatterTransformedData} 
                    fill={colors[0]} 
                    style={{ cursor: 'pointer' }} 
                    onClick={(data: any) => handleBarClick(data?.payload || data, 0)}
                  />
                {chartLegend(config.showLegend !== false)}
                </RechartsScatterChart>
              </ResponsiveContainer>
            </div>
          </div>;
      case 'bubble':
        // Bubble chart - handle both numeric and text field values
        // Grouping mode: treat like scatter with name→x and count→y (size from count)
        const bubbleSizeField = config.sizeField;
        const bubbleXLabel = config.groupingMode
          ? (config.xAxisLabel || getFormFieldName(getActiveDrilldownFieldForCurrentData()) || 'Category')
          : (config.xAxisLabel || (config.metrics?.[0] ? getFormFieldName(config.metrics[0]) : 'X-Axis'));
        const bubbleYLabel = config.groupingMode
          ? (config.yAxisLabel || 'Count')
          : (config.yAxisLabel || (config.metrics?.[1] ? getFormFieldName(config.metrics[1]) : 'Y-Axis'));
        const bubbleSizeLabel = config.groupingMode
          ? 'Count'
          : (bubbleSizeField ? getFormFieldName(bubbleSizeField) : 'Size');
        
        // Get legend mappings from the first data point OR create them if text values detected
        let bubbleXMapping = sanitizedChartData[0]?._xLegendMapping || [];
        let bubbleYMapping = sanitizedChartData[0]?._yLegendMapping || [];
        
        // Check for explicit text flags from cross-reference processing
        const hasBubbleExplicitTextXFlag = sanitizedChartData.some(d => d._hasTextX === true);
        const hasBubbleExplicitTextYFlag = sanitizedChartData.some(d => d._hasTextY === true);
        
        // Detect text values - check if x/y are text that need encoding
        const bubbleXValues = sanitizedChartData.map(d => d.xRaw !== undefined ? d.xRaw : (d.x !== undefined ? d.x : d.name));
        const bubbleYValues = sanitizedChartData.map(d => d.yRaw !== undefined ? d.yRaw : (
          d.y !== undefined ? d.y : (d[primaryMetric] !== undefined ? d[primaryMetric] : d.value)
        ));
        
        // Use explicit flags if available, otherwise detect from values
        const bubbleHasTextX = hasBubbleExplicitTextXFlag || (bubbleXMapping.length === 0 && bubbleXValues.some(v => typeof v === 'string' && isNaN(Number(v))));
        const bubbleHasTextY = config.groupingMode
          ? false
          : (hasBubbleExplicitTextYFlag || (bubbleYMapping.length === 0 && bubbleYValues.some(v => typeof v === 'string' && isNaN(Number(v)))));
        
        // Create mappings inline if text is detected but no mapping exists
        if (bubbleHasTextX && bubbleXMapping.length === 0) {
          const uniqueX = [...new Set(bubbleXValues.map(v => String(v)))].filter(v => v && v !== 'undefined').sort();
          bubbleXMapping = uniqueX.map((label, idx) => ({ number: idx + 1, label }));
        }
        if (bubbleHasTextY && bubbleYMapping.length === 0) {
          const uniqueY = [...new Set(bubbleYValues.map(v => String(v)))].filter(v => v && v !== 'undefined').sort();
          bubbleYMapping = uniqueY.map((label, idx) => ({ number: idx + 1, label }));
        }
        
        const hasBubbleXMapping = bubbleXMapping.length > 0;
        const hasBubbleYMapping = bubbleYMapping.length > 0;
        
        // Transform data - encode text values to numbers if mappings exist
        const bubbleData = sanitizedChartData.map((item, idx) => {
          const xRaw = item.xRaw !== undefined ? item.xRaw : (item.x !== undefined ? item.x : item.name);
          const yRaw = item.yRaw !== undefined ? item.yRaw : (
            item.y !== undefined ? item.y : (item[primaryMetric] !== undefined ? item[primaryMetric] : item.value)
          );
          const countVal = Number(item[primaryMetric] ?? item.value ?? item.count ?? 0) || 0;
          const sizeValue = config.groupingMode
            ? Math.max(countVal, 1)
            : (bubbleSizeField ? (item[bubbleSizeField] || 10) : 10);
          
          // Encode x value if we have a mapping
          let xEncoded = typeof item.x === 'number' ? item.x : undefined;
          if (hasBubbleXMapping) {
            const xMapping = bubbleXMapping.find((m: any) => m.label === String(xRaw));
            xEncoded = xMapping ? xMapping.number : (typeof item.x === 'number' ? item.x : idx + 1);
          } else if (xEncoded === undefined) {
            const n = Number(xRaw);
            xEncoded = isFinite(n) ? n : idx + 1;
          }
          
          // Encode y value if we have a mapping
          let yEncoded = typeof item.y === 'number' ? item.y : undefined;
          if (hasBubbleYMapping) {
            const yMapping = bubbleYMapping.find((m: any) => m.label === String(yRaw));
            yEncoded = yMapping ? yMapping.number : (typeof item.y === 'number' ? item.y : idx + 1);
          } else if (yEncoded === undefined) {
            const n = Number(yRaw);
            yEncoded = isFinite(n) ? n : 0;
          }
          
          return {
            ...item,
            x: xEncoded,
            y: yEncoded,
            size: typeof sizeValue === 'number' ? sizeValue : 10,
            xOriginal: xRaw,
            yOriginal: yRaw,
          };
        });
        
        // Calculate size scale
        const maxSize = Math.max(...bubbleData.map(d => d.size), 1);
        const minSize = Math.min(...bubbleData.map(d => d.size), 0);
        const sizeScale = (size: number) => {
          const normalized = maxSize === minSize ? 0.5 : (size - minSize) / (maxSize - minSize);
          return 5 + normalized * 25; // Size range from 5 to 30
        };
        
        return <div className="relative w-full h-full min-h-0">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsScatterChart margin={chartMargin}>
                    <XAxis 
                      type="number"
                      dataKey="x"
                      tick={{ fontSize: 11 }}
                      name={bubbleXLabel}
                      angle={(bubbleHasTextX || hasBubbleXMapping) ? -45 : 0}
                      textAnchor={(bubbleHasTextX || hasBubbleXMapping) ? "end" : "middle"}
                      height={(bubbleHasTextX || hasBubbleXMapping) ? categoryHeight : 36}
                      interval={0}
                      ticks={hasBubbleXMapping ? bubbleXMapping.map((m: any) => m.number) : undefined}
                      tickFormatter={hasBubbleXMapping ? (value) => {
                        const mapping = bubbleXMapping.find((m: any) => m.number === value);
                        return mapping ? mapping.label : String(value);
                      } : undefined}
                      label={config.showLegend !== false ? undefined : { value: bubbleXLabel, position: 'insideBottom', offset: (bubbleHasTextX || hasBubbleXMapping) ? -20 : -5 }}
                      domain={hasBubbleXMapping ? [0.5, bubbleXMapping.length + 0.5] : ['auto', 'auto']}
                    />
                    <YAxis 
                      type="number"
                      dataKey="y"
                      tick={{ fontSize: 11 }}
                      name={bubbleYLabel}
                      width={(bubbleHasTextY || hasBubbleYMapping) ? 100 : numericYAxisWidth}
                      ticks={hasBubbleYMapping ? bubbleYMapping.map((m: any) => m.number) : undefined}
                      tickFormatter={hasBubbleYMapping ? (value) => {
                        const mapping = bubbleYMapping.find((m: any) => m.number === value);
                        return mapping ? mapping.label : String(value);
                      } : undefined}
                      label={yAxisTitle(bubbleYLabel)}
                      domain={hasBubbleYMapping ? [0.5, bubbleYMapping.length + 0.5] : ['auto', 'auto']}
                    />
                    <Tooltip 
                      cursor={{ strokeDasharray: '3 3' }}
                      content={({ payload }) => {
                        if (!payload || payload.length === 0) return null;
                        const data = payload[0]?.payload;
                        if (!data) return null;
                        return (
                          <div className="bg-popover text-foreground border border-border rounded-md shadow-md p-3 min-w-[180px]">
                            <div className="font-medium mb-2">{data.name || data.xOriginal || data.xRaw || 'Data Point'}</div>
                            <div className="space-y-1 text-sm">
                              <div className="flex justify-between gap-4">
                                <span className="text-muted-foreground">{bubbleXLabel}:</span>
                                <span className="font-semibold">{data.xOriginal || data.xRaw || data.x}</span>
                              </div>
                              <div className="flex justify-between gap-4">
                                <span className="text-muted-foreground">{bubbleYLabel}:</span>
                                <span className="font-semibold">{data.yOriginal || data.yRaw || data.y}</span>
                              </div>
                              {bubbleSizeField && (
                                <div className="flex justify-between gap-4">
                                  <span className="text-muted-foreground">{bubbleSizeLabel}:</span>
                                  <span className="font-semibold">{data.size}</span>
                                </div>
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground mt-2 pt-1 border-t border-border">
                              Click bubble to view records
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Scatter 
                      name={bubbleYLabel}
                      data={bubbleData} 
                      fill={colors[0]}
                      style={{ cursor: 'pointer' }}
                    >
                      {bubbleData.map((entry, index) => (
                        <Cell 
                          key={`bubble-${index}`}
                          fill={colors[index % colors.length]}
                          onClick={() => handleBarClick(entry, index)}
                        />
                      ))}
                    </Scatter>
                {chartLegend(config.showLegend !== false)}
                </RechartsScatterChart>
              </ResponsiveContainer>
            </div>
          </div>;
      case 'heatmap':
        // Heatmap uses two dimensions (rows and columns) and an intensity value
        const rowDimension = config.dimensions?.[0];
        const colDimension = config.dimensions?.[1];
        const intensityField = config.heatmapIntensityField || primaryMetric || 'value';
        
        // Get unique row and column values
        const uniqueRows = [...new Set(sanitizedChartData.map(d => d.rowValue || d.name || 'Unknown'))];
        const uniqueCols = [...new Set(sanitizedChartData.map(d => d.colValue || 'Default'))];
        
        // If data doesn't have row/col structure, use simple grid fallback
        const hasProperStructure = sanitizedChartData.length > 0 && (sanitizedChartData[0].rowValue || sanitizedChartData[0].colValue);
        
        if (!hasProperStructure) {
          // Fallback: simple grid based on index
          const gridCols = config.gridColumns || Math.ceil(Math.sqrt(sanitizedChartData.length));
          const heatmapDataSimple = sanitizedChartData.map((item, index) => {
            const rawValue = item[intensityField] || item.value || 0;
            const safeValue = typeof rawValue === 'number' && isFinite(rawValue) ? rawValue : 0;
            return {
              ...item,
              x: index % gridCols,
              y: Math.floor(index / gridCols),
              value: safeValue
            };
          });
          const maxValueSimple = Math.max(...heatmapDataSimple.map(d => d.value), 1);
          const minValueSimple = Math.min(...heatmapDataSimple.map(d => d.value).filter(v => v > 0), 0);
          const dimensionLabel = getFormFieldName(config.dimensions?.[0] || 'Category');
          const intensityLabel = intensityField ? getFormFieldName(intensityField) : 'Value';
          const effectiveAgg = config.metricAggregations?.[0]?.aggregation || config.aggregation || 'count';
          
          return <div className="relative flex h-full w-full flex-col items-stretch justify-center">
              <div className="text-sm text-muted-foreground mb-3">
                <span className="font-medium">{dimensionLabel}</span>
                <span className="text-xs ml-2">(Intensity: {intensityLabel}, Aggregation: {effectiveAgg})</span>
              </div>
              <div className="flex-1 min-h-0 grid gap-1" style={{
                gridTemplateColumns: `repeat(${gridCols}, 1fr)`,
                gridTemplateRows: `repeat(${Math.ceil(heatmapDataSimple.length / gridCols)}, 1fr)`
              }}>
                {heatmapDataSimple.map((cell, index) => {
                  const intensity = cell.value / maxValueSimple;
                  const intensityPercent = (intensity * 100).toFixed(1);
                  const colorIndex = Math.floor(intensity * (colors.length - 1));
                  const safeColorIndex = Math.max(0, Math.min(colors.length - 1, isNaN(colorIndex) ? 0 : colorIndex));
                  
                  return (
                    <HeatmapCell
                      key={index}
                      rowLabel={dimensionLabel}
                      colLabel="Category"
                      rowValue={cell.name}
                      colValue="Default"
                      cellValue={cell.value}
                      cellCount={1}
                      intensityLabel={intensityLabel}
                      aggregation={effectiveAgg}
                      intensityPercent={intensityPercent}
                      maxValue={maxValueSimple}
                      backgroundColor={colors[safeColorIndex]}
                      textColor={intensity > 0.5 ? 'white' : 'black'}
                      onClick={() => handleHeatmapCellClick(cell.name, 'Default', config.dimensions?.[0], config.dimensions?.[1])}
                    />
                  );
                })}
              </div>
              {/* Color scale legend */}
              <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                <span>Low</span>
                <div className="flex h-3 rounded overflow-hidden flex-1 max-w-[200px]">
                  {colors.map((color, idx) => (
                    <div key={idx} style={{ backgroundColor: color, flex: 1 }} />
                  ))}
                </div>
                <span>High</span>
                <span className="ml-2 text-muted-foreground/70">({minValueSimple.toLocaleString()} - {maxValueSimple.toLocaleString()})</span>
              </div>
            </div>;
        }
        
        // Proper heatmap with row/column structure
        const heatmapMatrix: { [key: string]: { [key: string]: { value: number; count: number } } } = {};
        sanitizedChartData.forEach(item => {
          const row = item.rowValue || item.name || 'Unknown';
          const col = item.colValue || 'Default';
          const val = item[intensityField] || item.value || 0;
          if (!heatmapMatrix[row]) heatmapMatrix[row] = {};
          if (!heatmapMatrix[row][col]) {
            heatmapMatrix[row][col] = { value: 0, count: 0 };
          }
          heatmapMatrix[row][col].value += val;
          heatmapMatrix[row][col].count += 1;
        });
        
        const allValues = Object.values(heatmapMatrix).flatMap(row => 
          Object.values(row).map(cell => cell.value)
        );
        const maxValue = Math.max(...allValues, 1);
        const minValue = Math.min(...allValues.filter(v => v > 0), 0);
        const rowLabels = Object.keys(heatmapMatrix);
        const colLabels = [...new Set(sanitizedChartData.map(d => d.colValue || 'Default'))];
        
        const rowLabel = rowDimension ? getFormFieldName(rowDimension) : 'Rows';
        const colLabel = colDimension ? getFormFieldName(colDimension) : 'Columns';
        const intensityLabel = intensityField ? getFormFieldName(intensityField) : 'Value';
        const effectiveAgg = config.metricAggregations?.[0]?.aggregation || config.aggregation || 'count';
        
        // Calculate dynamic cell size to fill container
        const numRows = rowLabels.length;
        const numCols = colLabels.length;
        
        return <div className="relative w-full h-full flex flex-col overflow-auto">
            {/* Header with title and color scale legend */}
            <div className="flex items-center justify-between gap-4 mb-3 flex-wrap">
              <div className="text-sm text-muted-foreground">
                <span className="font-medium">{rowLabel}</span> × <span className="font-medium">{colLabel}</span>
                <span className="text-xs ml-2">(Intensity: {intensityLabel}, Aggregation: {effectiveAgg})</span>
              </div>
              {/* Color scale legend - moved to top */}
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Low</span>
                <div className="flex h-3 rounded overflow-hidden w-[120px]">
                  {colors.map((color, idx) => (
                    <div key={idx} style={{ backgroundColor: color, flex: 1 }} />
                  ))}
                </div>
                <span>High</span>
                <span className="ml-1 text-muted-foreground/70 text-[10px]">({minValue.toLocaleString()}-{maxValue.toLocaleString()})</span>
              </div>
            </div>
            <div className="flex-1 min-h-0">
              <div className="w-full h-full" style={{ display: 'grid', gridTemplateColumns: `minmax(120px, max-content) repeat(${numCols}, 1fr)`, gridTemplateRows: `auto repeat(${numRows}, 1fr)`, gap: '2px' }}>
                {/* Empty corner cell */}
                <div className="flex items-end justify-end p-1 text-[10px] font-medium text-muted-foreground max-w-[180px]">
                  <span className="truncate">{rowLabel} ↓</span>
                </div>
                {/* Column Headers */}
                {colLabels.map((col, idx) => (
                  <div key={idx} className="flex items-center justify-center p-1 text-xs font-medium text-center truncate bg-muted/30 rounded-t" title={col}>
                    {col}
                  </div>
                ))}
                {/* Rows with data cells */}
                {rowLabels.map((row, rowIdx) => (
                  <React.Fragment key={rowIdx}>
                    {/* Row label */}
                    <div className="flex items-center justify-end pr-2 text-xs font-medium bg-muted/30 rounded-l max-w-[180px] min-w-[120px]" title={row}>
                      <span className="truncate">{row}</span>
                    </div>
                    {/* Data cells */}
                    {colLabels.map((col, colIdx) => {
                      const cellData = heatmapMatrix[row]?.[col] || { value: 0, count: 0 };
                      const cellValue = cellData.value;
                      const cellCount = cellData.count;
                      const intensity = cellValue / maxValue;
                      const intensityPercent = (intensity * 100).toFixed(1);
                      const colorIndex = Math.floor(intensity * (colors.length - 1));
                      const safeColorIndex = Math.max(0, Math.min(colors.length - 1, isNaN(colorIndex) ? 0 : colorIndex));
                      
                      return (
                        <HeatmapCell
                          key={colIdx}
                          rowLabel={rowLabel}
                          colLabel={colLabel}
                          rowValue={row}
                          colValue={col}
                          cellValue={cellValue}
                          cellCount={cellCount}
                          intensityLabel={intensityLabel}
                          aggregation={effectiveAgg}
                          intensityPercent={intensityPercent}
                          maxValue={maxValue}
                          backgroundColor={colors[safeColorIndex]}
                          textColor={intensity > 0.5 ? 'white' : 'black'}
                          onClick={() => handleHeatmapCellClick(row, col, rowDimension, colDimension)}
                        />
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>;
      case 'table': {
        // Get chart info for display
        const tableChartInfo = getChartInfoSummary();
        const effectiveAggregation = config.metricAggregations?.[0]?.aggregation || config.aggregation || 'count';
        const isCompareMode = config.compareMode && config.metrics && config.metrics.length === 2;
        const isCountMode = effectiveAggregation === 'count' && !isCompareMode;
        
        // Get dimension label
        const dimensionField = config.dimensions?.[0] || config.xAxis;
        const dimensionLabel = dimensionField ? getFormFieldName(dimensionField) : 'Category';
        
        // Determine all column keys from data (for grouped/stacked charts)
        const allKeys = new Set<string>();
        sanitizedChartData.forEach(row => {
          Object.keys(row).forEach(key => {
            if (key !== 'name' && key !== 'value' && key !== 'submissionId' && 
                key !== 'encodedValue' && key !== 'rawSecondaryValue' && key !== 'rawYValue' &&
                key !== '_legendMapping' && key !== '_isCompareEncoded' &&
                key !== 'x' && key !== 'y' && key !== 'xRaw' && key !== 'yRaw' &&
                key !== 'xFieldName' && key !== 'yFieldName' && key !== 'count') {
              allKeys.add(key);
            }
          });
        });
        const dataKeys = Array.from(allKeys);
        const hasGroupedData = dataKeys.length > 0 && !dataKeys.includes(primaryMetric);
        
        // Calculate totals for each column
        const columnTotals: { [key: string]: number } = {};
        let grandTotal = 0;
        
        if (hasGroupedData) {
          dataKeys.forEach(key => {
            columnTotals[key] = sanitizedChartData.reduce((sum, row) => sum + (Number(row[key]) || 0), 0);
            grandTotal += columnTotals[key];
          });
        } else {
          // For single metric charts
          const metricsToUse = config.metrics && config.metrics.length > 0 ? config.metrics : [primaryMetric];
          metricsToUse.forEach(metric => {
            columnTotals[metric] = sanitizedChartData.reduce((sum, row) => sum + (Number(row[metric]) || Number(row.value) || 0), 0);
            grandTotal += columnTotals[metric];
          });
        }
        
        // Get aggregation label
        const getAggregationLabel = (agg: string): string => {
          const labels: { [key: string]: string } = {
            count: 'Count',
            sum: 'Sum',
            avg: 'Average',
            min: 'Minimum',
            max: 'Maximum',
            median: 'Median'
          };
          return labels[agg] || agg.charAt(0).toUpperCase() + agg.slice(1);
        };
        
        // Compare mode table
        if (isCompareMode) {
          const field1 = config.metrics?.[0] || '';
          const field2 = config.metrics?.[1] || '';
          const field1Name = getFormFieldName(field1);
          const field2Name = getFormFieldName(field2);
          
          return (
            <div className="overflow-auto">
              {/* Table Header Info */}
              <div className="mb-3 p-3 bg-muted/50 rounded-lg border border-border">
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-2 py-1 rounded bg-emerald-500/10 text-success dark:text-emerald-400 border border-emerald-500/20">
                    Compare Mode
                  </span>
                  <span className="px-2 py-1 rounded bg-blue-500/10 text-info dark:text-blue-400 border border-blue-500/20">
                    X-Axis: {field1Name}
                  </span>
                  <span className="px-2 py-1 rounded bg-purple-500/10 text-accent dark:text-purple-400 border border-purple-500/20">
                    Y-Axis: {field2Name}
                  </span>
                  {dimensionField && (
                    <span className="px-2 py-1 rounded bg-orange-500/10 text-orange-600 dark:text-orange-400 border border-orange-500/20">
                      Grouped by: {dimensionLabel}
                    </span>
                  )}
                </div>
              </div>
              
              <table className="min-w-full divide-y divide-border">
                <thead className="bg-muted">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                      {dimensionLabel || 'Record'}
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider">
                      {field1Name} (X)
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider">
                      {field2Name} (Y)
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-background divide-y divide-border">
                  {sanitizedChartData.map((row, index) => (
                    <tr key={index} className="hover:bg-muted/50 cursor-pointer" onClick={() => {
                      setCellSubmissionsDialog({
                        open: true,
                        dimensionField: field1,
                        dimensionValue: row.name || String(row.x),
                        dimensionLabel: field1Name,
                      });
                    }}>
                      <td className="px-4 py-3 whitespace-nowrap text-sm font-medium text-foreground">
                        {row.name || `Record ${index + 1}`}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-sm text-right tabular-nums">
                        {typeof row.x === 'number' ? row.x.toLocaleString() : (row.xRaw || row.x)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-sm text-right tabular-nums">
                        {typeof row.y === 'number' ? row.y.toLocaleString() : (row.yRaw || row.y)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        
        // Grouped/Stacked data table (when groupByField is used)
        if (hasGroupedData) {
          return (
            <div className="overflow-auto">
              {/* Table Header Info */}
              <div className="mb-3 p-3 bg-muted/50 rounded-lg border border-border">
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-2 py-1 rounded bg-emerald-500/10 text-success dark:text-emerald-400 border border-emerald-500/20">
                    {getAggregationLabel(effectiveAggregation)}
                  </span>
                  <span className="px-2 py-1 rounded bg-blue-500/10 text-info dark:text-blue-400 border border-blue-500/20">
                    Grouped by: {dimensionLabel}
                  </span>
                  {config.groupByField && (
                    <span className="px-2 py-1 rounded bg-purple-500/10 text-accent dark:text-purple-400 border border-purple-500/20">
                      Segmented by: {getFormFieldName(config.groupByField)}
                    </span>
                  )}
                  {config.dimensions?.[1] && (
                    <span className="px-2 py-1 rounded bg-purple-500/10 text-accent dark:text-purple-400 border border-purple-500/20">
                      Stacked by: {getFormFieldName(config.dimensions[1])}
                    </span>
                  )}
                </div>
              </div>
              
              <table className="min-w-full divide-y divide-border">
                <thead className="bg-muted">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                      {dimensionLabel}
                    </th>
                    {dataKeys.map(key => (
                      <th key={key} className="px-4 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider">
                        {key}
                      </th>
                    ))}
                    <th className="px-4 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider bg-muted/80">
                      Row Total
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider bg-muted/80">
                      % of Total
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-background divide-y divide-border">
                  {sanitizedChartData.map((row, index) => {
                    const rowTotal = dataKeys.reduce((sum, key) => sum + (Number(row[key]) || 0), 0);
                    const rowPercentage = grandTotal > 0 ? ((rowTotal / grandTotal) * 100).toFixed(1) : '0.0';
                    
                    return (
                      <tr 
                        key={index} 
                        className="hover:bg-muted/50 cursor-pointer"
                        onClick={() => {
                          const dimField = config.dimensions?.[0] || config.xAxis || '';
                          setCellSubmissionsDialog({
                            open: true,
                            dimensionField: dimField,
                            dimensionValue: row.name,
                            dimensionLabel: dimensionLabel,
                          });
                        }}
                      >
                        <td className="px-4 py-3 whitespace-nowrap text-sm font-medium text-foreground">
                          {row.name}
                        </td>
                        {dataKeys.map(key => (
                          <td key={key} className="px-4 py-3 whitespace-nowrap text-sm text-right tabular-nums">
                            {typeof row[key] === 'number' 
                              ? (effectiveAggregation === 'avg' || effectiveAggregation === 'median' 
                                  ? row[key].toFixed(2) 
                                  : row[key].toLocaleString())
                              : (row[key] ?? '-')}
                          </td>
                        ))}
                        <td className="px-4 py-3 whitespace-nowrap text-sm text-right tabular-nums font-semibold bg-muted/30">
                          {effectiveAggregation === 'avg' || effectiveAggregation === 'median' 
                            ? rowTotal.toFixed(2) 
                            : rowTotal.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-sm text-right tabular-nums bg-muted/30">
                          {rowPercentage}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {/* Footer with column totals */}
                <tfoot className="bg-muted/70">
                  <tr className="font-semibold">
                    <td className="px-4 py-3 text-sm text-foreground">
                      Total
                    </td>
                    {dataKeys.map(key => (
                      <td key={key} className="px-4 py-3 text-sm text-right tabular-nums">
                        {effectiveAggregation === 'avg' || effectiveAggregation === 'median' 
                          ? columnTotals[key]?.toFixed(2) 
                          : columnTotals[key]?.toLocaleString()}
                      </td>
                    ))}
                    <td className="px-4 py-3 text-sm text-right tabular-nums bg-primary/10 font-bold">
                      {effectiveAggregation === 'avg' || effectiveAggregation === 'median' 
                        ? grandTotal.toFixed(2) 
                        : grandTotal.toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-sm text-right tabular-nums bg-primary/10 font-bold">
                      100%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          );
        }
        
        // Standard single-metric table
        const metricsToDisplay = config.metrics && config.metrics.length > 0 ? config.metrics : [primaryMetric];
        const singleMetricTotal = sanitizedChartData.reduce((sum, row) => {
          return sum + metricsToDisplay.reduce((mSum, m) => mSum + (Number(row[m]) || Number(row.value) || 0), 0);
        }, 0);
        
        return (
          <div className="overflow-auto">
            {/* Table Header Info */}
            <div className="mb-3 p-3 bg-muted/50 rounded-lg border border-border">
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="px-2 py-1 rounded bg-emerald-500/10 text-success dark:text-emerald-400 border border-emerald-500/20">
                  {getAggregationLabel(effectiveAggregation)}
                  {!isCountMode && metricsToDisplay[0] && `: ${getFormFieldName(metricsToDisplay[0])}`}
                </span>
                <span className="px-2 py-1 rounded bg-blue-500/10 text-info dark:text-blue-400 border border-blue-500/20">
                  Grouped by: {dimensionLabel}
                </span>
                <span className="px-2 py-1 rounded bg-muted text-muted-foreground border border-border">
                  {sanitizedChartData.length} categories
                </span>
              </div>
            </div>
            
            <table className="min-w-full divide-y divide-border">
              <thead className="bg-muted">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-foreground uppercase tracking-wider">
                    {dimensionLabel}
                  </th>
                  {metricsToDisplay.map(metric => (
                    <th key={metric} className="px-4 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider">
                      {isCountMode ? 'Count' : `${getAggregationLabel(effectiveAggregation)} of ${getFormFieldName(metric)}`}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right text-xs font-semibold text-foreground uppercase tracking-wider bg-muted/80">
                    % of Total
                  </th>
                </tr>
              </thead>
              <tbody className="bg-background divide-y divide-border">
                {sanitizedChartData.map((row, index) => {
                  const rowValue = metricsToDisplay.reduce((sum, m) => sum + (Number(row[m]) || Number(row.value) || 0), 0);
                  const percentage = singleMetricTotal > 0 ? ((rowValue / singleMetricTotal) * 100).toFixed(1) : '0.0';
                  
                  return (
                    <tr 
                      key={index} 
                      className="hover:bg-muted/50 cursor-pointer"
                      onClick={() => {
                        const dimField = config.dimensions?.[0] || config.xAxis || '';
                        setCellSubmissionsDialog({
                          open: true,
                          dimensionField: dimField,
                          dimensionValue: row.name,
                          dimensionLabel: dimensionLabel,
                        });
                      }}
                    >
                      <td className="px-4 py-3 whitespace-nowrap text-sm font-medium text-foreground">
                        {row.name}
                      </td>
                      {metricsToDisplay.map(metric => {
                        const value = Number(row[metric]) || Number(row.value) || 0;
                        return (
                          <td key={metric} className="px-4 py-3 whitespace-nowrap text-sm text-right tabular-nums">
                            {effectiveAggregation === 'avg' || effectiveAggregation === 'median' 
                              ? value.toFixed(2) 
                              : value.toLocaleString()}
                          </td>
                        );
                      })}
                      <td className="px-4 py-3 whitespace-nowrap text-sm text-right tabular-nums bg-muted/30">
                        {percentage}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {/* Footer with total */}
              <tfoot className="bg-muted/70">
                <tr className="font-semibold">
                  <td className="px-4 py-3 text-sm text-foreground">
                    Total
                  </td>
                  {metricsToDisplay.map(metric => (
                    <td key={metric} className="px-4 py-3 text-sm text-right tabular-nums">
                      {effectiveAggregation === 'avg' || effectiveAggregation === 'median' 
                        ? singleMetricTotal.toFixed(2) 
                        : singleMetricTotal.toLocaleString()}
                    </td>
                  ))}
                  <td className="px-4 py-3 text-sm text-right tabular-nums bg-primary/10 font-bold">
                    100%
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        );
      }
      default:
        return <div className="flex items-center justify-center h-64 text-muted-foreground">
            Chart type "{chartType}" not implemented yet
          </div>;
    }
  };
  const canDrillUp = drilldownState?.values && drilldownState.values.length > 0;
  const chartInfo = getChartInfoSummary();
  
  return <div ref={chartContainerRef} className={hideControls ? "h-full min-h-0 flex flex-col overflow-hidden bg-transparent" : "h-full min-h-0 flex flex-col overflow-hidden bg-background"}>
      {/* Chart Info Header - hidden in compact embeds (workspace / editor preview) */}
      {!hideControls && <div className="mb-4 p-4 bg-gradient-to-r from-muted/50 to-muted/30 rounded-lg border border-border flex-shrink-0">
        <div className="flex items-start justify-between mb-3">
          <h4 className="font-semibold text-lg text-foreground">{config.title || chartInfo.title}</h4>
          <div className="flex items-center gap-2">
            {/* Export Button */}
            <ChartExportButton
              chartRef={chartContainerRef}
              filename={`${config.title || 'chart'}-${new Date().toISOString().split('T')[0]}`}
              title={config.title || chartInfo.title}
            />
            {canDrillUp && <Button variant="outline" size="sm" onClick={() => onDrilldown?.(DRILLDOWN_BACK_ACTION, '')}>
              <ArrowLeft className="icon-md mr-1" />
              Back
            </Button>}
          </div>
        </div>
        
        {/* Info Badges */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Chart Type Badge */}
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-primary/10 text-primary border border-primary/20">
            {chartInfo.chartType.charAt(0).toUpperCase() + chartInfo.chartType.slice(1)} Chart
          </span>
          
          {/* Aggregation Badge */}
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-success dark:text-emerald-400 border border-emerald-500/20">
            {config.crossRefConfig?.enabled ? (
              // Cross-reference mode badges
              chartInfo.aggregation === 'compare' ? (
                <>Compare: {config.crossRefConfig?.compareXFieldId ? getFormFieldName(config.crossRefConfig.compareXFieldId) : 'X'} vs {config.crossRefConfig?.compareYFieldId ? getFormFieldName(config.crossRefConfig.compareYFieldId) : 'Y'}</>
              ) : chartInfo.aggregation === 'count' ? (
                'Count Linked Records'
              ) : chartInfo.aggregation === 'aggregate' ? (
                <>{(config.crossRefConfig?.targetAggregation || 'Sum').charAt(0).toUpperCase() + (config.crossRefConfig?.targetAggregation || 'sum').slice(1)}: {config.crossRefConfig?.targetMetricFieldId ? getFormFieldName(config.crossRefConfig.targetMetricFieldId) : 'Value'}</>
              ) : (
                chartInfo.aggregation.charAt(0).toUpperCase() + chartInfo.aggregation.slice(1)
              )
            ) : (
              // Regular mode badges
              chartInfo.aggregation === 'compare' ? (
                <>Compare: {config.metrics?.[0] ? getFormFieldName(config.metrics[0]) : 'Field 1'} - {config.metrics?.[1] ? getFormFieldName(config.metrics[1]) : 'Field 2'}</>
              ) : config.groupingMode ? (
                <>Grouping: Count of Records</>
              ) : chartInfo.aggregation === 'count' ? 'Count' : (
                <>{chartInfo.aggregation.charAt(0).toUpperCase() + chartInfo.aggregation.slice(1)}: {config.metrics?.[0] ? getFormFieldName(config.metrics[0]) : 'Records'}</>
              )
            )}
          </span>
          
          {/* Form Badge */}
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-blue-500/10 text-info dark:text-blue-400 border border-blue-500/20">
            Form: {config.formId ? getFormName(config.formId) : 'Form'}
          </span>
          
          {/* Dimension / Hierarchy Badge */}
          {(config.dimensions?.[0] || config.xAxis) && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-purple-500/10 text-accent dark:text-purple-400 border border-purple-500/20">
              {config.groupingMode && (config.dimensions?.length || 0) > 0
                ? `Drill: ${config.dimensions!.map(id => getFormFieldName(id)).join(' → ')}`
                : `Grouped by: ${getFormFieldName(config.dimensions?.[0] || config.xAxis || '')}`}
            </span>
          )}
          
          {/* Segmented By Badge — not used for grouping (level-by-level drill) */}
          {config.groupByField && !config.groupingMode && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-orange-500/10 text-orange-600 dark:text-orange-400 border border-orange-500/20">
              Segmented by: {getFormFieldName(config.groupByField)}
            </span>
          )}
        </div>
        
        {/* Drilldown Mode Toggle - always on for Grouping; optional otherwise */}
        {(isHierarchyDrilldownEnabled() || (config.crossRefConfig?.drilldownEnabled && config.crossRefConfig?.mode !== 'compare')) && (
          <div className="flex items-center gap-3 mt-3 p-2 bg-muted/50 rounded-lg border">
            <div className="flex items-center gap-2">
              <Switch
                id="drilldown-mode-toggle"
                checked={config.groupingMode ? true : isDrilldownModeActive}
                disabled={!!config.groupingMode}
                onCheckedChange={setIsDrilldownModeActive}
              />
              <Label htmlFor="drilldown-mode-toggle" className={`text-sm font-medium ${config.groupingMode ? '' : 'cursor-pointer'}`}>
                {(config.groupingMode || isDrilldownModeActive) ? (
                  <span className="flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-module-reports" />
                    {config.groupingMode ? 'Grouping Drilldown' : 'Drilldown Mode'}
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5 text-module-overview" />
                    View Records Mode
                  </span>
                )}
              </Label>
            </div>
            <span className="text-xs text-muted-foreground">
              {config.groupingMode
                ? 'Click chart to drill the next grouping level; last level opens records'
                : isDrilldownModeActive 
                ? 'Click chart to filter data by hierarchy' 
                : 'Click chart to view underlying records'}
            </span>
          </div>
        )}
        
        {/* Drilldown Active Filter - supports both normal and cross-reference drilldown */}
        {drilldownState?.values && drilldownState.values.length > 0 && <div className="flex items-center gap-2 p-2 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-700 mt-3">
            <span className="text-sm font-medium text-info dark:text-blue-300">Filtered by:</span>
            <div className="flex items-center gap-1 flex-wrap">
              {drilldownState.values.map((value, index) => {
                // Support both normal drilldownConfig and crossRefConfig drilldown levels
                const drilldownLevels = config.crossRefConfig?.enabled
                  ? (config.crossRefConfig?.drilldownLevels || [])
                  : getNormalizedDrilldownLevels();
                const isCrossRef = config.crossRefConfig?.enabled && config.crossRefConfig?.crossRefFieldId;
                
                // For cross-ref charts: first value is parentRefId, subsequent values are field values
                // drilldownLevels[index-1] because drilldownValues[0] is parentRefId
                let fieldName: string;
                if (isCrossRef) {
                  if (index === 0) {
                    fieldName = 'Parent Record';
                  } else {
                    fieldName = getFormFieldName(drilldownLevels[index - 1] || '');
                  }
                } else {
                  fieldName = getFormFieldName(drilldownLevels[index] || '');
                }
                
                return <React.Fragment key={index}>
                    {index > 0 && <ChevronRight className="icon-md text-blue-500" />}
                    <div className="flex items-center gap-1 bg-white dark:bg-gray-800 px-2 py-1 rounded border">
                      <span className="text-xs font-medium text-gray-600 dark:text-gray-400">{fieldName}:</span>
                      <span className="text-xs font-semibold text-gray-900 dark:text-gray-100">{value}</span>
                    </div>
                  </React.Fragment>;
              })}
            </div>
          </div>}
      </div>}
        
      {/* Chart Controls */}
      {!hideControls && <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 mb-4">
        {/* Show drilldown button for both normal and cross-ref drilldown */}
        {(isHierarchyDrilldownEnabled() || (config.crossRefConfig?.enabled && config.crossRefConfig?.drilldownEnabled)) && <Button size="sm" variant="outline" className="h-8 px-2" onClick={() => setShowDrilldownPanel(!showDrilldownPanel)}>
            {showDrilldownPanel ? 'Hide' : 'Show'} Drilldown
          </Button>}
        
        {onEdit && <Button size="sm" variant="outline" className="h-8 px-2" onClick={onEdit}>
            <Edit className="icon-xs mr-1 text-module-reports" />
            Edit
          </Button>}
        
        {config.filters && config.filters.length > 0 && <Button size="sm" variant="outline" className="h-8 px-2" onClick={() => {/* TODO: Open filter panel */}}>
            Filter ({config.filters.length})
          </Button>}
      </div>}
          
      {/* Drilldown Panel - supports both normal and cross-reference drilldown */}
      {(isHierarchyDrilldownEnabled() || (config.crossRefConfig?.enabled && config.crossRefConfig?.drilldownEnabled)) && showDrilldownPanel && <div className="mb-4 p-3 bg-muted/30 rounded-lg border flex-shrink-0">
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <Filter className="icon-md text-muted-foreground" />
                  <span className="text-sm font-medium">
                    {config.crossRefConfig?.enabled ? 'Cross-Reference Drilldown' : 'Drilldown Controls'}
                  </span>
                </div>
                
                {/* Drilldown Path Breadcrumb */}
                {drilldownState?.path && drilldownState.path.length > 0 && (
                  <div className="flex items-center gap-1 text-sm text-muted-foreground">
                    {drilldownState.path.map((level, index) => <React.Fragment key={index}>
                        {index > 0 && <ChevronRight className="icon-xs" />}
                        <span className="font-medium">
                          {getFormFieldName(level)}: {drilldownState.values?.[index] || ''}
                        </span>
                      </React.Fragment>)}
                  </div>
                )}
                
                {/* Drilldown Level Selector - only for normal drilldown */}
                {!config.crossRefConfig?.enabled && currentLevelInfo && <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">Drill down by {currentLevelInfo.fieldName}:</span>
                    {currentLevelInfo.availableValues.length > 0 ? <Select onValueChange={handleDrilldownSelect}>
                        <SelectTrigger className="w-48 h-8">
                          <SelectValue placeholder={`Select ${currentLevelInfo.fieldName}`} />
                        </SelectTrigger>
                        <SelectContent className="bg-popover border shadow-md z-50">
                          {currentLevelInfo.availableValues.map(value => <SelectItem key={value} value={value} className="hover:bg-accent hover:text-accent-foreground">
                              {value}
                            </SelectItem>)}
                        </SelectContent>
                      </Select> : <span className="text-sm text-muted-foreground italic">No values available</span>}
                  </div>}
                
                {/* Cross-ref drilldown info */}
                {config.crossRefConfig?.enabled && config.crossRefConfig?.drilldownLevels && (
                  <div className="text-sm text-muted-foreground">
                    <span>Click chart bars to drill down through: </span>
                    {config.crossRefConfig.drilldownLevels.map((levelId, idx) => (
                      <span key={levelId}>
                        {idx > 0 && ' → '}
                        <span className="font-medium">{getFormFieldName(levelId)}</span>
                      </span>
                    ))}
                  </div>
                )}
                
                {/* Reset Drilldown Button */}
                {drilldownState?.values?.length > 0 && (
                  <div className="flex justify-end">
                    <Button size="sm" variant="outline" onClick={resetDrilldown}>
                      Reset
                    </Button>
                  </div>
                )}
              </div>
            </div>}
          
      {/* Collapsed drilldown - Reset button only, right-aligned (path is shown in 'Filtered by' pill above) */}
      {(isHierarchyDrilldownEnabled() || (config.crossRefConfig?.enabled && config.crossRefConfig?.drilldownEnabled)) && !showDrilldownPanel && drilldownState?.values?.length > 0 && (
        <div className="flex justify-end flex-shrink-0 mb-4">
          <Button size="sm" variant="outline" className="h-7 px-3 text-xs" onClick={resetDrilldown}>
            Reset
          </Button>
        </div>
      )}


      {/* Chart Container - Fills available space */}
      <div className={hideControls
        ? "flex-1 min-h-0 min-w-0 overflow-hidden"
        : "flex-1 min-h-0 min-w-0 overflow-hidden"}>
        {config.showAsTable ? (
          <div className="h-full overflow-auto">
            <table className="w-full border-collapse border border-border">
              <thead>
                <tr>
                  <th className="border border-border p-2 bg-muted text-left font-semibold">
                    {config.xAxisLabel || (config.dimensions && config.dimensions.length > 0 
                      ? getFormFieldName(config.dimensions[0]) 
                      : config.xAxis 
                      ? getFormFieldName(config.xAxis)
                      : config.metrics?.[0] ? getFormFieldName(config.metrics[0]) : 'Name')}
                  </th>
                  {(() => {
                    // For grouped data, show all group value columns
                    if (config.groupByField && chartData.length > 0) {
                      const groupKeys = Object.keys(chartData[0]).filter(
                        key => key !== 'name' && key !== '_drilldownData' && typeof chartData[0][key] === 'number'
                      );
                      return groupKeys.map(key => (
                        <th key={key} className="border border-border p-2 bg-muted text-left font-semibold">
                          {getFormFieldName(key)}
                        </th>
                      ));
                    }
                    
                    // Check for compare mode
                    const isCompareMode = config.compareMode && config.metrics?.length === 2;
                    
                    if (isCompareMode) {
                      // Compare mode: always use getFormFieldName for reliable name resolution
                      const field1Name = getFormFieldName(config.metrics[0]);
                      const field2Name = getFormFieldName(config.metrics[1]);
                      return (
                        <>
                          <th className="border border-border p-2 bg-muted text-left font-semibold">
                            {field1Name}
                          </th>
                          <th className="border border-border p-2 bg-muted text-left font-semibold">
                            {field2Name}
                          </th>
                        </>
                      );
                    }
                    
                    // For non-grouped data, show metric columns
                    const metrics = config.metrics && config.metrics.length > 0 
                      ? config.metrics 
                      : config.yAxis 
                      ? [config.yAxis]
                      : ['count'];
                    
                    return metrics.map(metric => (
                      <th key={metric} className="border border-border p-2 bg-muted text-left font-semibold">
                        {config.yAxisLabel || getFormFieldName(metric)}
                      </th>
                    ));
                  })()}
                </tr>
              </thead>
              <tbody>
                {chartData.map((item, index) => {
                  const dimensionField = config.dimensions && config.dimensions.length > 0 
                    ? config.dimensions[0] 
                    : config.xAxis || '';
                  const dimensionLabel = config.xAxisLabel || getFormFieldName(dimensionField);
                  
                  return (
                    <tr key={index} className="hover:bg-muted/30">
                      <td className="border border-border p-2 font-medium">{item.name}</td>
                      {(() => {
                        // For grouped data, show all group values
                        if (config.groupByField && chartData.length > 0) {
                          const groupKeys = Object.keys(item).filter(
                            key => key !== 'name' && key !== '_drilldownData' && typeof item[key] === 'number'
                          );
                          return groupKeys.map(key => (
                            <td 
                              key={key} 
                              className="border border-border p-2 cursor-pointer hover:bg-primary/10"
                              onClick={() => {
                                setCellSubmissionsDialog({
                                  open: true,
                                  dimensionField,
                                  dimensionValue: item.name,
                                  groupField: config.groupByField,
                                  groupValue: key,
                                  dimensionLabel,
                                  groupLabel: getFormFieldName(config.groupByField || ''),
                                });
                              }}
                            >
                              {item[key]?.toLocaleString() || 0}
                            </td>
                          ));
                        }
                        
                        // For non-grouped data, show metric values
                        // Handle different data structures based on mode
                        const isCompareMode = config.compareMode && config.metrics?.length === 2;
                        
                        if (isCompareMode) {
                          // Compare mode: handle both regular compare and encoded compare data
                          // For encoded compare mode: use 'name' as X value and 'rawYValue' as Y value
                          // For regular compare mode: use 'xRaw'/'x' as X and 'yRaw'/'y' as Y
                          const isEncodedCompare = item._isCompareEncoded;
                          
                          let displayX: string | number;
                          let displayY: string | number;
                          
                          if (isEncodedCompare) {
                            // Encoded compare mode: name is the X value, rawYValue is the Y value
                            displayX = item.name || '';
                            displayY = item.rawYValue || '';
                          } else {
                            // Regular compare mode
                            displayX = item.xRaw !== undefined && item.xRaw !== '' ? item.xRaw : (typeof item.x === 'number' ? item.x.toLocaleString() : (item.x ?? ''));
                            displayY = item.yRaw !== undefined && item.yRaw !== '' ? item.yRaw : (typeof item.y === 'number' ? item.y.toLocaleString() : (item.y ?? ''));
                          }
                          
                          // Always show dialog first with View button
                          const handleCellClick = (e: React.MouseEvent) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setCellSubmissionsDialog({
                              open: true,
                              dimensionField,
                              dimensionValue: item.name,
                              dimensionLabel,
                              submissionId: item.submissionId, // Pass submissionId to show just this record
                            });
                          };
                          
                          return (
                            <>
                              <td 
                                key="field1" 
                                className="border border-border p-2 cursor-pointer hover:bg-primary/10"
                                onClick={handleCellClick}
                              >
                                {displayX || '-'}
                              </td>
                              <td 
                                key="field2" 
                                className="border border-border p-2 cursor-pointer hover:bg-primary/10"
                                onClick={handleCellClick}
                              >
                                {displayY || '-'}
                              </td>
                            </>
                          );
                        }
                        
                        // Non-compare mode: count or calculate values
                        const metrics = config.metrics && config.metrics.length > 0 
                          ? config.metrics 
                          : config.yAxis 
                          ? [config.yAxis]
                          : ['count'];
                        
                        return metrics.map(metric => {
                          // Get the value - check multiple possible keys
                          let displayValue: number | string = 0;
                          
                          if (metric === 'count') {
                            // Count mode - value is in count or value property
                            displayValue = item.count ?? item.value ?? 0;
                          } else if (item[metric] !== undefined) {
                            // Field ID exists as key (Calculate mode with proper structure)
                            displayValue = item[metric];
                          } else {
                            // Fallback to value property (aggregated result)
                            displayValue = item.value ?? 0;
                          }
                          
                          return (
                            <td 
                              key={metric} 
                              className="border border-border p-2 cursor-pointer hover:bg-primary/10"
                              onClick={() => {
                                setCellSubmissionsDialog({
                                  open: true,
                                  dimensionField,
                                  dimensionValue: item.name,
                                  dimensionLabel,
                                });
                              }}
                            >
                              {typeof displayValue === 'number' ? displayValue.toLocaleString() : displayValue}
                            </td>
                          );
                        });
                      })()}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="w-full h-full min-h-0">
            <ChartFit>{renderChart()}</ChartFit>
          </div>
        )}
      </div>
      
      <TableCellSubmissionsDialog
        open={cellSubmissionsDialog.open}
        onOpenChange={(open) => setCellSubmissionsDialog({ ...cellSubmissionsDialog, open })}
        formId={config.formId || ''}
        dimensionField={cellSubmissionsDialog.dimensionField}
        dimensionValue={cellSubmissionsDialog.dimensionValue}
        groupField={cellSubmissionsDialog.groupField}
        groupValue={cellSubmissionsDialog.groupValue}
        dimensionLabel={cellSubmissionsDialog.dimensionLabel}
        groupLabel={cellSubmissionsDialog.groupLabel}
        submissionId={cellSubmissionsDialog.submissionId}
        displayFields={config.displayFields || []}
        fieldLabels={formFields.reduce((acc, field) => {
          acc[field.id] = field.label || field.id;
          return acc;
        }, {} as Record<string, string>)}
        crossRefTargetFormId={cellSubmissionsDialog.crossRefTargetFormId}
        crossRefDisplayFields={cellSubmissionsDialog.crossRefDisplayFields}
        crossRefLinkedIds={cellSubmissionsDialog.crossRefLinkedIds}
        additionalFilters={cellSubmissionsDialog.additionalFilters}
        reportFilterConfig={config.filters?.some(isTypedRecordFilter) ? {
          filters: config.filters.map(filter => ({
            ...filter,
            ...(!isTypedRecordFilter(filter) ? {} : {
              fieldType: fieldTypesMap[filter.field] || filter.fieldType,
            }),
          })),
          useManualFilterLogic: config.useManualFilterLogic,
          filterLogicExpression: config.filterLogicExpression,
        } : undefined}
      />
    </div>;
}