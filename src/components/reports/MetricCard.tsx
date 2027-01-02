
import React, { useState, useEffect, useRef } from 'react';
import { evaluateRecordFilter, isTypedRecordFilter, prepareRecordFilters, type RecordFilterOptions } from '@/lib/record-filters';
import { evaluateFilterCondition } from '@/utils/filterUtils';
import { useRecordFilterIdentity } from '@/lib/record-filter-identity';
import { filterNeedsIdentity } from '@/lib/typed-filters';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  TrendingUp, 
  TrendingDown, 
  Target,
  Activity,
  DollarSign,
  Users,
  BarChart3,
  Edit
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useReports } from '@/hooks/useReports';
import { useRecordsVersion } from '@/hooks/useRecordChanges';
import { backend as supabase } from '@/services/api';

interface FormFieldData {
  id: string;
  label: string;
  field_type: string;
}

interface MetricCardConfig {
  title?: string;
  formId?: string;
  field?: string;
  aggregation?: 'count' | 'sum' | 'avg' | 'min' | 'max';
  filters?: Array<RecordFilterOptions & { field: string; operator: string; value: any }>;
  layout?: { w: number; h: number };
}

interface MetricCardProps {
  config: MetricCardConfig;
  isEditing?: boolean;
  onConfigChange?: (config: MetricCardConfig) => void;
  onEdit?: () => void;
  variant?: 'default' | 'kpi';
  kpiTone?: number;
  /** Dashboard tile: no inner card chrome or duplicate title */
  embedded?: boolean;
}

// Numeric field types that support aggregation functions (sum, avg, min, max)
const NUMERIC_FIELD_TYPES = ['number', 'currency', 'rating', 'star-rating', 'slider'];

const KPI_TONES = [
  { wrap: 'bg-blue-50 text-blue-600', },
  { wrap: 'bg-rose-50 text-rose-600', },
  { wrap: 'bg-emerald-50 text-emerald-600', },
  { wrap: 'bg-amber-50 text-amber-600', },
  { wrap: 'bg-sky-50 text-sky-600', },
];

export function MetricCard({ config, isEditing, onConfigChange, onEdit, variant = 'default', kpiTone = 0, embedded = false }: MetricCardProps) {
  const [metricValue, setMetricValue] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [formFields, setFormFields] = useState<FormFieldData[]>([]);
  
  const { getFormSubmissionData, forms } = useReports();
  const filterIdentityVersion = useRecordFilterIdentity();
  const recordsVersion = useRecordsVersion(config.formId);
  const loadRequestRef = useRef(0);

  // Fetch form fields directly from Supabase
  useEffect(() => {
    const fetchFormFields = async () => {
      if (!config.formId) {
        setFormFields([]);
        return;
      }
      
      const { data, error } = await supabase
        .from('form_fields')
        .select('id, label, field_type')
        .eq('form_id', config.formId)
        .order('field_order', { ascending: true });
      
      if (error) {
        console.error('Error fetching form fields:', error);
        setFormFields([]);
        return;
      }
      
      setFormFields(data || []);
    };
    
    fetchFormFields();
  }, [config.formId]);

  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const seconds = Number((config as any).refreshInterval) || 0;
    if (seconds <= 0) return;
    const timer = window.setInterval(() => setRefreshTick((tick) => tick + 1), seconds * 1000);
    return () => window.clearInterval(timer);
  }, [(config as any).refreshInterval]);

  useEffect(() => {
    loadMetricData();
  }, [config.formId, config.field, config.aggregation, JSON.stringify(config.filters), formFields,
    config.filters?.some(f => filterNeedsIdentity(f.operator)) ? filterIdentityVersion : 0, recordsVersion, refreshTick]);

  // Extract numeric value from field data based on field type
  const extractNumericValue = (rawValue: any, fieldType?: string): number => {
    if (rawValue === null || rawValue === undefined || rawValue === '') {
      return NaN;
    }

    // Currency field: stored as "USD:100" or { code: "USD", amount: 100 }
    if (fieldType === 'currency') {
      if (typeof rawValue === 'string' && rawValue.includes(':')) {
        const parts = rawValue.split(':');
        return parseFloat(parts[1]) || NaN;
      }
      if (typeof rawValue === 'object' && rawValue.amount !== undefined) {
        return parseFloat(rawValue.amount) || NaN;
      }
    }

    // Rating/star-rating/slider: direct numeric
    if (['rating', 'star-rating', 'slider', 'number'].includes(fieldType || '')) {
      return parseFloat(String(rawValue)) || NaN;
    }

    // Fallback: try to parse as number
    const parsed = parseFloat(String(rawValue));
    return isNaN(parsed) ? NaN : parsed;
  };

  const loadMetricData = async () => {
    const request = ++loadRequestRef.current;
    if (!config.formId) {
      setLoading(false);
      return;
    }

    // For count aggregation, field is not required
    if (config.aggregation !== 'count' && !config.field) {
      setLoading(false);
      return;
    }

    try {
      const submissions = await getFormSubmissionData(config.formId);
      
      // Find the field type for the selected field from formFields state
      const selectedField = formFields.find(f => f.id === config.field);
      const fieldType = selectedField?.field_type;
      
      await prepareRecordFilters(config.filters || []);
      const filteredSubmissions = submissions.filter(submission => {
        const submissionData = submission.submission_data as Record<string, any>;
        return config.filters?.every(filter => {
          const filterFieldType = formFields.find(f => f.id === filter.field)?.field_type;
          if (isTypedRecordFilter(filter)) {
            return evaluateRecordFilter(submission, filter, { fieldType: filterFieldType });
          }
          const value = submissionData[filter.field];
          switch (filter.operator) {
            case 'equals':
              return value === filter.value;
            case 'contains':
              return String(value).includes(filter.value);
            case 'greater_than':
              return Number(value) > Number(filter.value);
            case 'less_than':
              return Number(value) < Number(filter.value);
            default:
              return evaluateFilterCondition(
                value, filter.operator,
                filter.value === undefined || filter.value === null ? '' : String(filter.value),
                filterFieldType,
              );
          }
        }) ?? true;
      });

      let value = 0;
      switch (config.aggregation) {
        case 'count':
          value = filteredSubmissions.length;
          break;
        case 'sum':
          value = filteredSubmissions.reduce((acc, submission) => {
            const submissionData = submission.submission_data;
            const numValue = extractNumericValue(submissionData[config.field!], fieldType);
            return acc + (isNaN(numValue) ? 0 : numValue);
          }, 0);
          break;
        case 'avg':
          const validValues: number[] = [];
          filteredSubmissions.forEach(submission => {
            const submissionData = submission.submission_data;
            const numValue = extractNumericValue(submissionData[config.field!], fieldType);
            if (!isNaN(numValue)) {
              validValues.push(numValue);
            }
          });
          value = validValues.length > 0 ? validValues.reduce((a, b) => a + b, 0) / validValues.length : 0;
          break;
        case 'min':
          value = filteredSubmissions.reduce((min, submission) => {
            const submissionData = submission.submission_data;
            const numValue = extractNumericValue(submissionData[config.field!], fieldType);
            return Math.min(min, isNaN(numValue) ? Infinity : numValue);
          }, Infinity);
          value = value === Infinity ? 0 : value;
          break;
        case 'max':
          value = filteredSubmissions.reduce((max, submission) => {
            const submissionData = submission.submission_data;
            const numValue = extractNumericValue(submissionData[config.field!], fieldType);
            return Math.max(max, isNaN(numValue) ? -Infinity : numValue);
          }, -Infinity);
          value = value === -Infinity ? 0 : value;
          break;
        default:
          value = 0;
      }

      if (request === loadRequestRef.current) setMetricValue(value);
    } catch (error) {
      console.error('Error loading metric data:', error);
    } finally {
      setLoading(false);
    }
  };

  const getAvailableFields = () => {
    if (!config.formId || formFields.length === 0) return [];
    
    // For count aggregation, all fields are valid
    if (config.aggregation === 'count') {
      return formFields.map(field => ({
        id: field.id,
        label: field.label,
        type: field.field_type
      }));
    }
    
    // For other aggregations (sum, avg, min, max), only numeric fields
    return formFields.filter(field => {
      return NUMERIC_FIELD_TYPES.includes(field.field_type);
    }).map(field => ({
      id: field.id,
      label: field.label,
      type: field.field_type
    }));
  };

  const getIcon = () => {
    switch (config.aggregation) {
      case 'count':
        return <Users className="icon-md text-module-access" />;
      case 'sum':
        return <DollarSign className="icon-md" />;
      case 'avg':
        return <BarChart3 className="icon-md text-module-reports" />;
      case 'min':
        return <TrendingDown className="icon-md" />;
      case 'max':
        return <TrendingUp className="icon-md" />;
      default:
        return <Target className="icon-md" />;
    }
  };

  if (isEditing) {
    return (
      <div className="space-y-4 p-6 border-2 border-violet-200 rounded-lg bg-white shadow-sm">
        <div>
          <Label className="text-slate-700 font-medium">Title</Label>
          <Input
            value={config.title || ''}
            onChange={(e) => onConfigChange?.({ ...config, title: e.target.value })}
            placeholder="Enter metric title"
            className="mt-1 border-slate-200 focus:border-violet-400"
          />
        </div>

        <div>
          <Label className="text-slate-700 font-medium">Table (Form)</Label>
          <Select 
            value={config.formId} 
            onValueChange={(value) => onConfigChange?.({ ...config, formId: value })}
          >
            <SelectTrigger className="mt-1 border-slate-200 focus:border-violet-400">
              <SelectValue placeholder="Select table/form" />
            </SelectTrigger>
            <SelectContent>
              {forms.map(form => (
                <SelectItem key={form.id} value={form.id}>
                  {form.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label className="text-slate-700 font-medium">Column (Field)</Label>
          <Select 
            value={config.field} 
            onValueChange={(value) => onConfigChange?.({ ...config, field: value })}
          >
            <SelectTrigger className="mt-1 border-slate-200 focus:border-violet-400">
              <SelectValue placeholder="Select column/field" />
            </SelectTrigger>
            <SelectContent>
              {getAvailableFields().map(field => (
                <SelectItem key={field.id} value={field.id}>
                  {field.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label className="text-slate-700 font-medium">Function (Aggregation)</Label>
          <Select 
            value={config.aggregation} 
            onValueChange={(value) => onConfigChange?.({ ...config, aggregation: value as any })}
          >
            <SelectTrigger className="mt-1 border-slate-200 focus:border-violet-400">
              <SelectValue placeholder="Select function" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="count">Count</SelectItem>
              <SelectItem value="sum">Sum</SelectItem>
              <SelectItem value="avg">Average</SelectItem>
              <SelectItem value="min">Minimum</SelectItem>
              <SelectItem value="max">Maximum</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className={embedded
        ? 'flex h-full items-center justify-center text-sm text-muted-foreground'
        : variant === 'kpi'
        ? "flex items-center gap-3 rounded-2xl border border-border/60 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_16px_rgba(16,24,40,0.04)] h-[88px]"
        : "flex items-center justify-center h-32 bg-white rounded-lg border border-slate-200"}>
        <div className="text-slate-500 text-sm">Loading…</div>
      </div>
    );
  }

  if (embedded) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-1 px-2 text-center">
        <div className={`inline-flex items-center justify-center rounded-full p-2 ${KPI_TONES[Math.abs(kpiTone) % KPI_TONES.length].wrap}`}>
          {getIcon()}
        </div>
        <div className="text-3xl font-bold tabular-nums text-foreground">{metricValue.toLocaleString()}</div>
        <div className="text-xs text-muted-foreground flex items-center gap-1">
          <Activity className="icon-xs" />
          {Number((config as any).refreshInterval) > 0 ? 'Auto-refresh' : 'Live'}
        </div>
      </div>
    );
  }

  if (variant === 'kpi') {
    const tone = KPI_TONES[Math.abs(kpiTone) % KPI_TONES.length];
    return (
      <div className="rounded-2xl border border-border/60 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_16px_rgba(16,24,40,0.04)] flex items-start gap-3 min-h-[88px]">
        <div className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${tone.wrap}`}>
          {getIcon()}
        </div>
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
            {config.title || 'Metric'}
          </div>
          <div className="text-[26px] leading-none font-bold text-foreground mt-1 tabular-nums">
            {metricValue.toLocaleString()}
          </div>
          <div className="text-[11px] text-emerald-600 mt-1.5 flex items-center gap-1">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Live
          </div>
        </div>
      </div>
    );
  }

  return (
    <Card className="bg-white border border-slate-200 shadow-lg hover:shadow-token-md transition-shadow relative group">
      {onEdit && (
        <Button
          size="sm"
          variant="outline"
          className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity z-10"
          onClick={onEdit}
        >
          <Edit className="icon-md text-module-reports" />
        </Button>
      )}
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-slate-900">
          {getIcon()}
          {config.title || 'Metric'}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-bold text-slate-900">{metricValue.toLocaleString()}</div>
        <div className="text-sm text-slate-500 flex items-center mt-2">
          <Activity className="icon-md mr-1" />
          Real-time
        </div>
      </CardContent>
    </Card>
  );
}
