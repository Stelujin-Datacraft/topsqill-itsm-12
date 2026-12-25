import React, { useState, KeyboardEvent, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Trash2, Plus, Filter, X, Code, Eye, AlertCircle, CheckCircle, Users, User } from 'lucide-react';
import { FormField } from '@/types/form';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { ExpressionEvaluator } from '@/utils/expressionEvaluator';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useUsersAndGroups } from '@/hooks/useUsersAndGroups';

interface FilterConfigProps {
  formFields: FormField[];
  filters: Array<{
    field: string;
    operator: string;
    value: string;
    label?: string;
  }>;
  onFiltersChange: (filters: Array<{ field: string; operator: string; value: string; label?: string }>) => void;
  logicExpression?: string;
  onLogicExpressionChange?: (expression: string) => void;
  useManualLogic?: boolean;
  onUseManualLogicChange?: (useManual: boolean) => void;
}

const FILTER_OPERATORS = {
  text: [
    { value: 'equals', label: 'Equals' },
    { value: 'contains', label: 'Contains' },
    { value: 'starts_with', label: 'Starts with' },
    { value: 'ends_with', label: 'Ends with' },
    { value: 'not_equals', label: 'Not equals' },
    { value: 'is_empty', label: 'Is empty' },
    { value: 'is_not_empty', label: 'Is not empty' }
  ],
  number: [
    { value: 'equals', label: 'Equals' },
    { value: 'greater_than', label: 'Greater than' },
    { value: 'less_than', label: 'Less than' },
    { value: 'greater_equal', label: 'Greater or equal' },
    { value: 'less_equal', label: 'Less or equal' },
    { value: 'between', label: 'Between' },
    { value: 'not_equals', label: 'Not equals' }
  ],
  date: [
    { value: 'equals', label: 'On date' },
    { value: 'after', label: 'After' },
    { value: 'before', label: 'Before' },
    { value: 'between', label: 'Between dates' },
    { value: 'last_days', label: 'Last N days' },
    { value: 'next_days', label: 'Next N days' },
    { value: 'current_day', label: 'Current Day' },
    { value: 'last_day', label: 'Last Day' },
    { value: 'current_month', label: 'Current Month' },
    { value: 'last_month', label: 'Last Month' },
    { value: 'current_year', label: 'Current Year' },
    { value: 'last_year', label: 'Last Year' },
    { value: 'current_quarter', label: 'Current Quarter' },
    { value: 'last_quarter', label: 'Last Quarter' },
    { value: 'next_quarter', label: 'Next Quarter' }
  ],
  time: [
    { value: 'equals', label: 'At time' },
    { value: 'after', label: 'After' },
    { value: 'before', label: 'Before' },
    { value: 'between', label: 'Between times' }
  ],
  select: [
    { value: 'equals', label: 'Equals' },
    { value: 'not_equals', label: 'Not equals' },
    { value: 'in', label: 'In list' },
    { value: 'not_in', label: 'Not in list' }
  ],
  boolean: [
    { value: 'equals', label: 'Is' },
    { value: 'not_equals', label: 'Is not' }
  ]
};

export function FilterConfig({ 
  formFields, 
  filters, 
  onFiltersChange,
  logicExpression = '',
  onLogicExpressionChange,
  useManualLogic = false,
  onUseManualLogicChange
}: FilterConfigProps) {
  const [localExpression, setLocalExpression] = useState(logicExpression);
  const [expressionError, setExpressionError] = useState<string | null>(null);
  
  // Fetch users and groups for submission-access field filtering
  const { users, groups, loading: usersGroupsLoading, getUserDisplayName, getGroupDisplayName } = useUsersAndGroups();
  
  // Sync local expression with prop
  useEffect(() => {
    setLocalExpression(logicExpression);
  }, [logicExpression]);

  // Generate default expression when filters change
  useEffect(() => {
    if (!useManualLogic && filters.length > 0) {
      const defaultExpr = filters.map((_, i) => i + 1).join(' AND ');
      if (onLogicExpressionChange && localExpression !== defaultExpr) {
        onLogicExpressionChange(defaultExpr);
      }
    }
  }, [filters.length, useManualLogic]);

  // Validate expression when it changes
  useEffect(() => {
    if (useManualLogic && localExpression) {
      const validation = ExpressionEvaluator.validate(localExpression);
      if (!validation.valid) {
        setExpressionError(validation.error || 'Invalid expression');
      } else {
        // Check if all referenced condition IDs exist
        const conditionIds = ExpressionEvaluator.extractConditionIds(localExpression);
        const maxConditionNum = filters.length;
        const invalidIds = conditionIds.filter(id => {
          const num = parseInt(id, 10);
          return isNaN(num) || num < 1 || num > maxConditionNum;
        });
        if (invalidIds.length > 0) {
          setExpressionError(`Invalid condition numbers: ${invalidIds.join(', ')}. Use numbers 1-${maxConditionNum}`);
        } else {
          setExpressionError(null);
        }
      }
    } else {
      setExpressionError(null);
    }
  }, [localExpression, useManualLogic, filters.length]);

  const handleExpressionChange = (value: string) => {
    setLocalExpression(value);
    onLogicExpressionChange?.(value);
  };

  const toggleManualMode = (enabled: boolean) => {
    // Update manual mode first
    onUseManualLogicChange?.(enabled);
    
    // Then update expression if enabling
    if (enabled && filters.length > 0) {
      const defaultExpr = filters.map((_, i) => i + 1).join(' AND ');
      setLocalExpression(defaultExpr);
      // Use setTimeout to ensure the previous state update completes
      setTimeout(() => {
        onLogicExpressionChange?.(defaultExpr);
      }, 0);
    }
  };

  const addFilter = () => {
    console.log('FilterConfig - Adding new filter, current count:', filters.length);
    const newFilters = [
      ...filters,
      { field: '', operator: 'equals', value: '' }
    ];
    console.log('FilterConfig - New filters array:', newFilters);
    onFiltersChange(newFilters);
  };

  const removeFilter = (index: number) => {
    console.log('FilterConfig - Removing filter at index:', index);
    onFiltersChange(filters.filter((_, i) => i !== index));
  };

  const updateFilter = (index: number, updates: Partial<typeof filters[0]>) => {
    const newFilters = [...filters];
    newFilters[index] = { ...newFilters[index], ...updates };
    console.log('FilterConfig - Updating filter at index', index, 'with:', updates);
    console.log('FilterConfig - Updated filters:', newFilters);
    onFiltersChange(newFilters);
  };

  const getFieldType = (fieldId: string): keyof typeof FILTER_OPERATORS => {
    const field = formFields.find(f => f.id === fieldId);
    if (!field) return 'text';
    
    // Support both .type and .field_type for compatibility
    const fieldType = (field as any)?.field_type || field?.type || '';
    
    switch (fieldType) {
      case 'number':
      case 'currency':
      case 'rating':
      case 'slider':
        return 'number';
      case 'date':
      case 'datetime':
        return 'date';
      case 'time':
        return 'time';
      case 'select':
      case 'radio':
      case 'multi-select':
      case 'dropdown':
      case 'status':
        return 'select';
      case 'checkbox':
      case 'toggle-switch':
      case 'toggle':
      case 'yes-no':
        return 'boolean';
      default:
        return 'text';
    }
  };

  const getOperatorsForField = (fieldId: string) => {
    const fieldType = getFieldType(fieldId);
    return FILTER_OPERATORS[fieldType] || FILTER_OPERATORS.text;
  };

  const renderValueInput = (filter: typeof filters[0], index: number) => {
    const field = formFields.find(f => f.id === filter.field);
    // Support both .type and .field_type
    const rawFieldType = (field as any)?.field_type || field?.type || '';
    const fieldTypeCategory = getFieldType(filter.field);

    if (filter.operator === 'is_empty' || filter.operator === 'is_not_empty') {
      return null;
    }

    // Get field options - support multiple option storage formats
    const getFieldOptions = () => {
      // Check field.options first
      if (field?.options) {
        if (Array.isArray(field.options) && field.options.length > 0) {
          return field.options;
        }
        // Handle stringified JSON options
        if (typeof field.options === 'string') {
          try {
            const parsed = JSON.parse(field.options);
            if (Array.isArray(parsed) && parsed.length > 0) {
              return parsed;
            }
          } catch (e) {
            // Not valid JSON
          }
        }
      }
      
      // Check custom_config.options
      const customConfig = (field as any)?.custom_config || (field as any)?.customConfig;
      if (customConfig?.options) {
        if (Array.isArray(customConfig.options) && customConfig.options.length > 0) {
          return customConfig.options;
        }
        // Handle stringified JSON options
        if (typeof customConfig.options === 'string') {
          try {
            const parsed = JSON.parse(customConfig.options);
            if (Array.isArray(parsed) && parsed.length > 0) {
              return parsed;
            }
          } catch (e) {
            // Not valid JSON
          }
        }
      }
      
      // Check for choices array (alternative naming)
      if (customConfig?.choices && Array.isArray(customConfig.choices) && customConfig.choices.length > 0) {
        return customConfig.choices;
      }
      
      return [];
    };

    const fieldOptions = getFieldOptions();
    
    // Debug log to help troubleshoot
    if (rawFieldType === 'multi-select' || rawFieldType === 'dropdown' || rawFieldType === 'radio' || rawFieldType === 'select') {
      console.log(`Filter field "${field?.label}" (${rawFieldType}):`, {
        options: field?.options,
        customConfig: (field as any)?.custom_config || (field as any)?.customConfig,
        parsedOptions: fieldOptions
      });
    }

    // Handle rating field type - show star options
    if (rawFieldType === 'rating' || rawFieldType === 'star-rating') {
      const customConfig = (field as any)?.custom_config || (field as any)?.customConfig;
      const maxRating = customConfig?.maxRating || (field as any)?.validation?.max || 5;
      const ratingOptions = Array.from({ length: maxRating }, (_, i) => i + 1);
      
      // Handle "between" operator with two inputs
      if (filter.operator === 'between') {
        const [startVal, endVal] = (filter.value || '').split(',').map(v => v.trim());
        return (
          <div className="space-y-2">
            <Label>Rating Range (1 - {maxRating})</Label>
            <div className="flex gap-2 items-center">
              <Select
                value={startVal || ''}
                onValueChange={(value) => {
                  const newValue = `${value},${endVal || ''}`;
                  updateFilter(index, { value: newValue });
                }}
              >
                <SelectTrigger className="flex-1">
                  <SelectValue placeholder="From" />
                </SelectTrigger>
                <SelectContent className="bg-background border shadow-lg z-50">
                  {ratingOptions.map((rating) => (
                    <SelectItem key={rating} value={String(rating)}>
                      {'★'.repeat(rating)} ({rating})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-muted-foreground">to</span>
              <Select
                value={endVal || ''}
                onValueChange={(value) => {
                  const newValue = `${startVal || ''},${value}`;
                  updateFilter(index, { value: newValue });
                }}
              >
                <SelectTrigger className="flex-1">
                  <SelectValue placeholder="To" />
                </SelectTrigger>
                <SelectContent className="bg-background border shadow-lg z-50">
                  {ratingOptions.map((rating) => (
                    <SelectItem key={rating} value={String(rating)}>
                      {'★'.repeat(rating)} ({rating})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        );
      }
      
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Select
            value={filter.value}
            onValueChange={(value) => updateFilter(index, { value })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select rating" />
            </SelectTrigger>
            <SelectContent className="bg-background border shadow-lg z-50">
              {ratingOptions.map((rating) => (
                <SelectItem key={rating} value={String(rating)}>
                  {'★'.repeat(rating)} ({rating})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      );
    }

    // Handle slider/range field type - show min/max range input
    if (rawFieldType === 'slider' || rawFieldType === 'range') {
      const customConfig = (field as any)?.custom_config || (field as any)?.customConfig;
      const min = (field as any)?.validation?.min || customConfig?.min || 0;
      const max = (field as any)?.validation?.max || customConfig?.max || 100;
      const step = (field as any)?.validation?.step || customConfig?.step || 1;
      
      // Handle "between" operator with two inputs
      if (filter.operator === 'between') {
        const [startVal, endVal] = (filter.value || '').split(',').map(v => v.trim());
        return (
          <div className="space-y-2">
            <Label>Range ({min} - {max})</Label>
            <div className="flex gap-2 items-center">
              <Input
                type="number"
                min={min}
                max={max}
                step={step}
                value={startVal || ''}
                onChange={(e) => {
                  const newValue = `${e.target.value},${endVal || ''}`;
                  updateFilter(index, { value: newValue });
                }}
                placeholder="From"
                className="flex-1"
              />
              <span className="text-muted-foreground">to</span>
              <Input
                type="number"
                min={min}
                max={max}
                step={step}
                value={endVal || ''}
                onChange={(e) => {
                  const newValue = `${startVal || ''},${e.target.value}`;
                  updateFilter(index, { value: newValue });
                }}
                placeholder="To"
                className="flex-1"
              />
            </div>
          </div>
        );
      }
      
      // Generate options based on min/max/step
      const sliderOptions: number[] = [];
      for (let val = min; val <= max; val += step) {
        sliderOptions.push(val);
        if (sliderOptions.length > 50) break; // Limit options
      }
      
      return (
        <div className="space-y-2">
          <Label>Value ({min} - {max})</Label>
          {sliderOptions.length <= 20 ? (
            <Select
              value={filter.value}
              onValueChange={(value) => updateFilter(index, { value })}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select value" />
              </SelectTrigger>
              <SelectContent className="bg-background border shadow-lg z-50">
                {sliderOptions.map((val) => (
                  <SelectItem key={val} value={String(val)}>
                    {val}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              type="number"
              min={min}
              max={max}
              step={step}
              value={filter.value}
              onChange={(e) => updateFilter(index, { value: e.target.value })}
              placeholder={`${min} - ${max}`}
            />
          )}
        </div>
      );
    }

    // Handle yes-no field type
    if (rawFieldType === 'yes-no') {
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Select
            value={filter.value}
            onValueChange={(value) => updateFilter(index, { value })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select value" />
            </SelectTrigger>
            <SelectContent className="bg-background border shadow-lg z-50">
              <SelectItem value="yes">Yes</SelectItem>
              <SelectItem value="no">No</SelectItem>
            </SelectContent>
          </Select>
        </div>
      );
    }

    // Handle toggle/switch field type
    if (rawFieldType === 'toggle' || rawFieldType === 'toggle-switch') {
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Select
            value={filter.value}
            onValueChange={(value) => updateFilter(index, { value })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select value" />
            </SelectTrigger>
            <SelectContent className="bg-background border shadow-lg z-50">
              <SelectItem value="true">On</SelectItem>
              <SelectItem value="false">Off</SelectItem>
            </SelectContent>
          </Select>
        </div>
      );
    }

    // Handle checkbox field type (standalone, not checkbox group with options)
    if (rawFieldType === 'checkbox' && fieldOptions.length === 0) {
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Select
            value={filter.value}
            onValueChange={(value) => updateFilter(index, { value })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select value" />
            </SelectTrigger>
            <SelectContent className="bg-background border shadow-lg z-50">
              <SelectItem value="true">Checked</SelectItem>
              <SelectItem value="false">Unchecked</SelectItem>
            </SelectContent>
          </Select>
        </div>
      );
    }

    // Handle time field type
    if (rawFieldType === 'time') {
      // Handle "between" operator with two time inputs
      if (filter.operator === 'between') {
        const [startTime, endTime] = (filter.value || '').split(',').map(v => v.trim());
        return (
          <div className="space-y-2">
            <Label>Time Range</Label>
            <div className="flex gap-2 items-center">
              <Input
                type="time"
                value={startTime || ''}
                onChange={(e) => {
                  const newValue = `${e.target.value},${endTime || ''}`;
                  updateFilter(index, { value: newValue });
                }}
                placeholder="From"
                className="flex-1"
              />
              <span className="text-muted-foreground">to</span>
              <Input
                type="time"
                value={endTime || ''}
                onChange={(e) => {
                  const newValue = `${startTime || ''},${e.target.value}`;
                  updateFilter(index, { value: newValue });
                }}
                placeholder="To"
                className="flex-1"
              />
            </div>
          </div>
        );
      }
      
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Input
            type="time"
            value={filter.value}
            onChange={(e) => updateFilter(index, { value: e.target.value })}
            placeholder="Select time"
          />
        </div>
      );
    }

    // Handle datetime field type
    if (rawFieldType === 'datetime' || rawFieldType === 'date-time') {
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Input
            type="datetime-local"
            value={filter.value}
            onChange={(e) => updateFilter(index, { value: e.target.value })}
            placeholder="Select date and time"
          />
        </div>
      );
    }

    // Handle tags field type - multi-tag input
    if (rawFieldType === 'tags') {
      // Parse existing tags (comma-separated)
      const currentTags = filter.value ? filter.value.split(',').map(t => t.trim()).filter(Boolean) : [];
      
      const TagsFilterInput = () => {
        const [tagInput, setTagInput] = useState('');
        
        const addTag = () => {
          const trimmed = tagInput.trim();
          if (trimmed && !currentTags.includes(trimmed)) {
            const newTags = [...currentTags, trimmed];
            updateFilter(index, { value: newTags.join(',') });
            setTagInput('');
          }
        };
        
        const removeTag = (tagToRemove: string) => {
          const newTags = currentTags.filter(t => t !== tagToRemove);
          updateFilter(index, { value: newTags.join(',') });
        };
        
        const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            addTag();
          } else if (e.key === 'Backspace' && tagInput === '' && currentTags.length > 0) {
            removeTag(currentTags[currentTags.length - 1]);
          }
        };
        
        return (
          <div className="space-y-2">
            <Label>Tags to filter (contains any)</Label>
            <div className="min-h-[42px] border rounded-md p-2 flex flex-wrap gap-2 bg-background">
              {currentTags.map((tag, tagIndex) => (
                <Badge key={tagIndex} variant="secondary" className="flex items-center gap-1">
                  {tag}
                  <button
                    type="button"
                    onClick={() => removeTag(tag)}
                    className="ml-1 hover:text-destructive"
                  >
                    <X className="icon-xs" />
                  </button>
                </Badge>
              ))}
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={addTag}
                placeholder={currentTags.length === 0 ? "Type tag and press Enter..." : ""}
                className="border-none shadow-none p-0 h-auto flex-1 min-w-[120px] focus-visible:ring-0"
              />
            </div>
            <p className="text-xs text-muted-foreground">Press Enter or comma to add tags</p>
          </div>
        );
      };
      
      return <TagsFilterInput />;
    }

    // Handle country field type
    if (rawFieldType === 'country') {
      const countries = [
        { code: 'AF', name: 'Afghanistan' }, { code: 'AL', name: 'Albania' }, { code: 'DZ', name: 'Algeria' },
        { code: 'AD', name: 'Andorra' }, { code: 'AO', name: 'Angola' }, { code: 'AR', name: 'Argentina' },
        { code: 'AM', name: 'Armenia' }, { code: 'AU', name: 'Australia' }, { code: 'AT', name: 'Austria' },
        { code: 'AZ', name: 'Azerbaijan' }, { code: 'BS', name: 'Bahamas' }, { code: 'BH', name: 'Bahrain' },
        { code: 'BD', name: 'Bangladesh' }, { code: 'BB', name: 'Barbados' }, { code: 'BY', name: 'Belarus' },
        { code: 'BE', name: 'Belgium' }, { code: 'BZ', name: 'Belize' }, { code: 'BJ', name: 'Benin' },
        { code: 'BT', name: 'Bhutan' }, { code: 'BO', name: 'Bolivia' }, { code: 'BA', name: 'Bosnia and Herzegovina' },
        { code: 'BW', name: 'Botswana' }, { code: 'BR', name: 'Brazil' }, { code: 'BN', name: 'Brunei' },
        { code: 'BG', name: 'Bulgaria' }, { code: 'BF', name: 'Burkina Faso' }, { code: 'BI', name: 'Burundi' },
        { code: 'KH', name: 'Cambodia' }, { code: 'CM', name: 'Cameroon' }, { code: 'CA', name: 'Canada' },
        { code: 'CV', name: 'Cape Verde' }, { code: 'CF', name: 'Central African Republic' }, { code: 'TD', name: 'Chad' },
        { code: 'CL', name: 'Chile' }, { code: 'CN', name: 'China' }, { code: 'CO', name: 'Colombia' },
        { code: 'KM', name: 'Comoros' }, { code: 'CG', name: 'Congo' }, { code: 'CR', name: 'Costa Rica' },
        { code: 'HR', name: 'Croatia' }, { code: 'CU', name: 'Cuba' }, { code: 'CY', name: 'Cyprus' },
        { code: 'CZ', name: 'Czech Republic' }, { code: 'DK', name: 'Denmark' }, { code: 'DJ', name: 'Djibouti' },
        { code: 'DM', name: 'Dominica' }, { code: 'DO', name: 'Dominican Republic' }, { code: 'EC', name: 'Ecuador' },
        { code: 'EG', name: 'Egypt' }, { code: 'SV', name: 'El Salvador' }, { code: 'GQ', name: 'Equatorial Guinea' },
        { code: 'ER', name: 'Eritrea' }, { code: 'EE', name: 'Estonia' }, { code: 'ET', name: 'Ethiopia' },
        { code: 'FJ', name: 'Fiji' }, { code: 'FI', name: 'Finland' }, { code: 'FR', name: 'France' },
        { code: 'GA', name: 'Gabon' }, { code: 'GM', name: 'Gambia' }, { code: 'GE', name: 'Georgia' },
        { code: 'DE', name: 'Germany' }, { code: 'GH', name: 'Ghana' }, { code: 'GR', name: 'Greece' },
        { code: 'GD', name: 'Grenada' }, { code: 'GT', name: 'Guatemala' }, { code: 'GN', name: 'Guinea' },
        { code: 'GW', name: 'Guinea-Bissau' }, { code: 'GY', name: 'Guyana' }, { code: 'HT', name: 'Haiti' },
        { code: 'HN', name: 'Honduras' }, { code: 'HU', name: 'Hungary' }, { code: 'IS', name: 'Iceland' },
        { code: 'IN', name: 'India' }, { code: 'ID', name: 'Indonesia' }, { code: 'IR', name: 'Iran' },
        { code: 'IQ', name: 'Iraq' }, { code: 'IE', name: 'Ireland' }, { code: 'IL', name: 'Israel' },
        { code: 'IT', name: 'Italy' }, { code: 'JM', name: 'Jamaica' }, { code: 'JP', name: 'Japan' },
        { code: 'JO', name: 'Jordan' }, { code: 'KZ', name: 'Kazakhstan' }, { code: 'KE', name: 'Kenya' },
        { code: 'KI', name: 'Kiribati' }, { code: 'KP', name: 'North Korea' }, { code: 'KR', name: 'South Korea' },
        { code: 'KW', name: 'Kuwait' }, { code: 'KG', name: 'Kyrgyzstan' }, { code: 'LA', name: 'Laos' },
        { code: 'LV', name: 'Latvia' }, { code: 'LB', name: 'Lebanon' }, { code: 'LS', name: 'Lesotho' },
        { code: 'LR', name: 'Liberia' }, { code: 'LY', name: 'Libya' }, { code: 'LI', name: 'Liechtenstein' },
        { code: 'LT', name: 'Lithuania' }, { code: 'LU', name: 'Luxembourg' }, { code: 'MK', name: 'North Macedonia' },
        { code: 'MG', name: 'Madagascar' }, { code: 'MW', name: 'Malawi' }, { code: 'MY', name: 'Malaysia' },
        { code: 'MV', name: 'Maldives' }, { code: 'ML', name: 'Mali' }, { code: 'MT', name: 'Malta' },
        { code: 'MH', name: 'Marshall Islands' }, { code: 'MR', name: 'Mauritania' }, { code: 'MU', name: 'Mauritius' },
        { code: 'MX', name: 'Mexico' }, { code: 'FM', name: 'Micronesia' }, { code: 'MD', name: 'Moldova' },
        { code: 'MC', name: 'Monaco' }, { code: 'MN', name: 'Mongolia' }, { code: 'ME', name: 'Montenegro' },
        { code: 'MA', name: 'Morocco' }, { code: 'MZ', name: 'Mozambique' }, { code: 'MM', name: 'Myanmar' },
        { code: 'NA', name: 'Namibia' }, { code: 'NR', name: 'Nauru' }, { code: 'NP', name: 'Nepal' },
        { code: 'NL', name: 'Netherlands' }, { code: 'NZ', name: 'New Zealand' }, { code: 'NI', name: 'Nicaragua' },
        { code: 'NE', name: 'Niger' }, { code: 'NG', name: 'Nigeria' }, { code: 'NO', name: 'Norway' },
        { code: 'OM', name: 'Oman' }, { code: 'PK', name: 'Pakistan' }, { code: 'PW', name: 'Palau' },
        { code: 'PS', name: 'Palestine' }, { code: 'PA', name: 'Panama' }, { code: 'PG', name: 'Papua New Guinea' },
        { code: 'PY', name: 'Paraguay' }, { code: 'PE', name: 'Peru' }, { code: 'PH', name: 'Philippines' },
        { code: 'PL', name: 'Poland' }, { code: 'PT', name: 'Portugal' }, { code: 'QA', name: 'Qatar' },
        { code: 'RO', name: 'Romania' }, { code: 'RU', name: 'Russia' }, { code: 'RW', name: 'Rwanda' },
        { code: 'KN', name: 'Saint Kitts and Nevis' }, { code: 'LC', name: 'Saint Lucia' },
        { code: 'VC', name: 'Saint Vincent and the Grenadines' }, { code: 'WS', name: 'Samoa' },
        { code: 'SM', name: 'San Marino' }, { code: 'ST', name: 'Sao Tome and Principe' },
        { code: 'SA', name: 'Saudi Arabia' }, { code: 'SN', name: 'Senegal' }, { code: 'RS', name: 'Serbia' },
        { code: 'SC', name: 'Seychelles' }, { code: 'SL', name: 'Sierra Leone' }, { code: 'SG', name: 'Singapore' },
        { code: 'SK', name: 'Slovakia' }, { code: 'SI', name: 'Slovenia' }, { code: 'SB', name: 'Solomon Islands' },
        { code: 'SO', name: 'Somalia' }, { code: 'ZA', name: 'South Africa' }, { code: 'SS', name: 'South Sudan' },
        { code: 'ES', name: 'Spain' }, { code: 'LK', name: 'Sri Lanka' }, { code: 'SD', name: 'Sudan' },
        { code: 'SR', name: 'Suriname' }, { code: 'SZ', name: 'Eswatini' }, { code: 'SE', name: 'Sweden' },
        { code: 'CH', name: 'Switzerland' }, { code: 'SY', name: 'Syria' }, { code: 'TW', name: 'Taiwan' },
        { code: 'TJ', name: 'Tajikistan' }, { code: 'TZ', name: 'Tanzania' }, { code: 'TH', name: 'Thailand' },
        { code: 'TL', name: 'Timor-Leste' }, { code: 'TG', name: 'Togo' }, { code: 'TO', name: 'Tonga' },
        { code: 'TT', name: 'Trinidad and Tobago' }, { code: 'TN', name: 'Tunisia' }, { code: 'TR', name: 'Turkey' },
        { code: 'TM', name: 'Turkmenistan' }, { code: 'TV', name: 'Tuvalu' }, { code: 'UG', name: 'Uganda' },
        { code: 'UA', name: 'Ukraine' }, { code: 'AE', name: 'United Arab Emirates' }, { code: 'GB', name: 'United Kingdom' },
        { code: 'US', name: 'United States' }, { code: 'UY', name: 'Uruguay' }, { code: 'UZ', name: 'Uzbekistan' },
        { code: 'VU', name: 'Vanuatu' }, { code: 'VA', name: 'Vatican City' }, { code: 'VE', name: 'Venezuela' },
        { code: 'VN', name: 'Vietnam' }, { code: 'YE', name: 'Yemen' }, { code: 'ZM', name: 'Zambia' },
        { code: 'ZW', name: 'Zimbabwe' }
      ];
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Select
            value={filter.value}
            onValueChange={(value) => updateFilter(index, { value })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select country" />
            </SelectTrigger>
            <SelectContent className="bg-background border shadow-lg z-50 max-h-60">
              {countries.map((country) => (
                <SelectItem key={country.code} value={country.code}>
                  {country.name} ({country.code})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      );
    }

    // Handle currency field type - code + amount
    if (rawFieldType === 'currency') {
      const currencies = [
        { code: 'USD', name: 'US Dollar', symbol: '$' },
        { code: 'EUR', name: 'Euro', symbol: '€' },
        { code: 'GBP', name: 'British Pound', symbol: '£' },
        { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
        { code: 'CNY', name: 'Chinese Yuan', symbol: '¥' },
        { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
        { code: 'AUD', name: 'Australian Dollar', symbol: 'A$' },
        { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$' },
        { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF' },
        { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$' },
        { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$' },
        { code: 'SEK', name: 'Swedish Krona', symbol: 'kr' },
        { code: 'KRW', name: 'South Korean Won', symbol: '₩' },
        { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr' },
        { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$' },
        { code: 'MXN', name: 'Mexican Peso', symbol: '$' },
        { code: 'BRL', name: 'Brazilian Real', symbol: 'R$' },
        { code: 'ZAR', name: 'South African Rand', symbol: 'R' },
        { code: 'RUB', name: 'Russian Ruble', symbol: '₽' },
        { code: 'TRY', name: 'Turkish Lira', symbol: '₺' },
        { code: 'PLN', name: 'Polish Zloty', symbol: 'zł' },
        { code: 'THB', name: 'Thai Baht', symbol: '฿' },
        { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp' },
        { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM' },
        { code: 'PHP', name: 'Philippine Peso', symbol: '₱' },
        { code: 'CZK', name: 'Czech Koruna', symbol: 'Kč' },
        { code: 'ILS', name: 'Israeli Shekel', symbol: '₪' },
        { code: 'CLP', name: 'Chilean Peso', symbol: '$' },
        { code: 'PKR', name: 'Pakistani Rupee', symbol: '₨' },
        { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£' },
        { code: 'AED', name: 'UAE Dirham', symbol: 'د.إ' },
        { code: 'SAR', name: 'Saudi Riyal', symbol: '﷼' },
        { code: 'TWD', name: 'Taiwan Dollar', symbol: 'NT$' },
        { code: 'DKK', name: 'Danish Krone', symbol: 'kr' },
        { code: 'COP', name: 'Colombian Peso', symbol: '$' },
        { code: 'ARS', name: 'Argentine Peso', symbol: '$' },
        { code: 'VND', name: 'Vietnamese Dong', symbol: '₫' },
        { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳' },
        { code: 'QAR', name: 'Qatari Riyal', symbol: '﷼' },
        { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'د.ك' }
      ];
      
      // Parse existing value (format: "CODE:amount" or just "CODE" or just amount)
      const parseValue = () => {
        if (!filter.value) return { code: '', amount: '' };
        if (filter.value.includes(':')) {
          const [code, amount] = filter.value.split(':');
          return { code, amount };
        }
        // Check if it's a currency code
        if (currencies.some(c => c.code === filter.value)) {
          return { code: filter.value, amount: '' };
        }
        return { code: '', amount: filter.value };
      };
      
      const { code: currencyCode, amount: currencyAmount } = parseValue();
      
      const updateCurrencyValue = (code: string, amount: string) => {
        if (code && amount) {
          updateFilter(index, { value: `${code}:${amount}` });
        } else if (code) {
          updateFilter(index, { value: code });
        } else if (amount) {
          updateFilter(index, { value: amount });
        } else {
          updateFilter(index, { value: '' });
        }
      };
      
      return (
        <div className="space-y-2">
          <Label>Currency & Amount</Label>
          <div className="flex gap-2">
            <Select
              value={currencyCode}
              onValueChange={(code) => updateCurrencyValue(code, currencyAmount)}
            >
              <SelectTrigger className="w-32">
                <SelectValue placeholder="Code" />
              </SelectTrigger>
              <SelectContent className="bg-background border shadow-lg z-50 max-h-60">
                {currencies.map((currency) => (
                  <SelectItem key={currency.code} value={currency.code}>
                    {currency.symbol} {currency.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="number"
              value={currencyAmount}
              onChange={(e) => updateCurrencyValue(currencyCode, e.target.value)}
              placeholder="Amount"
              className="flex-1"
            />
          </div>
        </div>
      );
    }

    // Handle phone field type - country code + number
    if (rawFieldType === 'phone' || rawFieldType === 'phone-number') {
      const phoneCodes = [
        { code: '+1', country: 'US/Canada' },
        { code: '+44', country: 'UK' },
        { code: '+91', country: 'India' },
        { code: '+86', country: 'China' },
        { code: '+81', country: 'Japan' },
        { code: '+49', country: 'Germany' },
        { code: '+33', country: 'France' },
        { code: '+39', country: 'Italy' },
        { code: '+34', country: 'Spain' },
        { code: '+7', country: 'Russia' },
        { code: '+55', country: 'Brazil' },
        { code: '+52', country: 'Mexico' },
        { code: '+61', country: 'Australia' },
        { code: '+82', country: 'South Korea' },
        { code: '+31', country: 'Netherlands' },
        { code: '+46', country: 'Sweden' },
        { code: '+41', country: 'Switzerland' },
        { code: '+48', country: 'Poland' },
        { code: '+32', country: 'Belgium' },
        { code: '+43', country: 'Austria' },
        { code: '+47', country: 'Norway' },
        { code: '+45', country: 'Denmark' },
        { code: '+358', country: 'Finland' },
        { code: '+353', country: 'Ireland' },
        { code: '+351', country: 'Portugal' },
        { code: '+30', country: 'Greece' },
        { code: '+90', country: 'Turkey' },
        { code: '+20', country: 'Egypt' },
        { code: '+27', country: 'South Africa' },
        { code: '+234', country: 'Nigeria' },
        { code: '+254', country: 'Kenya' },
        { code: '+62', country: 'Indonesia' },
        { code: '+60', country: 'Malaysia' },
        { code: '+65', country: 'Singapore' },
        { code: '+66', country: 'Thailand' },
        { code: '+84', country: 'Vietnam' },
        { code: '+63', country: 'Philippines' },
        { code: '+92', country: 'Pakistan' },
        { code: '+880', country: 'Bangladesh' },
        { code: '+94', country: 'Sri Lanka' },
        { code: '+971', country: 'UAE' },
        { code: '+966', country: 'Saudi Arabia' },
        { code: '+974', country: 'Qatar' },
        { code: '+965', country: 'Kuwait' },
        { code: '+973', country: 'Bahrain' },
        { code: '+968', country: 'Oman' },
        { code: '+972', country: 'Israel' },
        { code: '+962', country: 'Jordan' },
        { code: '+961', country: 'Lebanon' },
        { code: '+64', country: 'New Zealand' }
      ];
      
      // Parse existing value (format: "code number" or just code or just number)
      const parsePhoneValue = () => {
        if (!filter.value) return { code: '', number: '' };
        // Check if starts with + (country code)
        if (filter.value.startsWith('+')) {
          // Find the matching country code
          const matchedCode = phoneCodes.find(p => filter.value.startsWith(p.code + ' ') || filter.value === p.code);
          if (matchedCode) {
            const number = filter.value.replace(matchedCode.code, '').trim();
            return { code: matchedCode.code, number };
          }
          // Try to extract code manually
          const spaceIndex = filter.value.indexOf(' ');
          if (spaceIndex > 0) {
            return { code: filter.value.substring(0, spaceIndex), number: filter.value.substring(spaceIndex + 1) };
          }
          return { code: filter.value, number: '' };
        }
        return { code: '', number: filter.value };
      };
      
      const { code: phoneCode, number: phoneNumber } = parsePhoneValue();
      
      const updatePhoneValue = (code: string, number: string) => {
        if (code && number) {
          updateFilter(index, { value: `${code} ${number}` });
        } else if (code) {
          updateFilter(index, { value: code });
        } else if (number) {
          updateFilter(index, { value: number });
        } else {
          updateFilter(index, { value: '' });
        }
      };
      
      return (
        <div className="space-y-2">
          <Label>Phone Number</Label>
          <div className="flex gap-2">
            <Select
              value={phoneCode}
              onValueChange={(code) => updatePhoneValue(code, phoneNumber)}
            >
              <SelectTrigger className="w-28">
                <SelectValue placeholder="Code" />
              </SelectTrigger>
              <SelectContent className="bg-background border shadow-lg z-50 max-h-60">
                {phoneCodes.map((phone) => (
                  <SelectItem key={phone.code} value={phone.code}>
                    {phone.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="tel"
              value={phoneNumber}
              onChange={(e) => updatePhoneValue(phoneCode, e.target.value)}
              placeholder="Phone number"
              className="flex-1"
            />
          </div>
        </div>
      );
    }

    // Handle submission-access field type - show users/groups from database with multi-select
    if (rawFieldType === 'submission-access') {
      // Parse existing selected values (comma-separated)
      const selectedValues = filter.value ? filter.value.split(',').map(v => v.trim()).filter(Boolean) : [];
      
      const toggleOption = (optionValue: string) => {
        const newSelected = selectedValues.includes(optionValue)
          ? selectedValues.filter(v => v !== optionValue)
          : [...selectedValues, optionValue];
        updateFilter(index, { value: newSelected.join(',') });
      };
      
      if (usersGroupsLoading) {
        return (
          <div className="space-y-2">
            <Label>Select Users/Groups</Label>
            <div className="text-sm text-muted-foreground p-2">Loading users and groups...</div>
          </div>
        );
      }
      
      const hasData = users.length > 0 || groups.length > 0;
      
      if (!hasData) {
        return (
          <div className="space-y-2">
            <Label>Value (user/group ID or email)</Label>
            <Input
              type="text"
              value={filter.value}
              onChange={(e) => updateFilter(index, { value: e.target.value })}
              placeholder="Enter user/group ID or email"
            />
            <p className="text-xs text-muted-foreground">
              No users/groups found in your organization
            </p>
          </div>
        );
      }
      
      return (
        <div className="space-y-2">
          <Label>Select Users/Groups</Label>
          {/* Show selected items as badges */}
          {selectedValues.length > 0 && (
            <div className="flex flex-wrap gap-1 mb-2">
              {selectedValues.map((val, i) => {
                const isGroup = groups.some(g => g.id === val);
                const displayName = isGroup ? getGroupDisplayName(val) : getUserDisplayName(val);
                return (
                  <Badge key={i} variant="secondary" className="flex items-center gap-1">
                    {isGroup ? <Users className="icon-xs text-module-access" /> : <User className="icon-xs" />}
                    {displayName}
                    <button
                      type="button"
                      onClick={() => toggleOption(val)}
                      className="ml-1 hover:text-destructive"
                    >
                      <X className="icon-xs" />
                    </button>
                  </Badge>
                );
              })}
            </div>
          )}
          {/* Search input for users/groups */}
          <Input
            type="text"
            placeholder="Search users or groups..."
            onChange={(e) => {
              const searchInput = e.target as HTMLInputElement;
              searchInput.dataset.search = e.target.value;
              // Force re-render by updating a dummy attribute
              searchInput.closest('.space-y-2')?.querySelectorAll('[data-filterable]').forEach(el => {
                const text = el.textContent?.toLowerCase() || '';
                const searchVal = e.target.value.toLowerCase();
                (el as HTMLElement).style.display = text.includes(searchVal) ? '' : 'none';
              });
            }}
            className="mb-2"
          />
          {/* Checkbox list for selection */}
          <div className="border rounded-md p-2 max-h-48 overflow-y-auto bg-background space-y-1">
            {/* Groups section */}
            {groups.length > 0 && (
              <>
                <div className="text-xs font-medium text-muted-foreground px-1 py-1 flex items-center gap-1">
                  <Users className="icon-xs text-module-access" /> Groups
                </div>
                {groups.map((group) => (
                  <div key={`group-${group.id}`} className="flex items-center gap-2 pl-2" data-filterable>
                    <Checkbox
                      id={`access-group-${index}-${group.id}`}
                      checked={selectedValues.includes(group.id)}
                      onCheckedChange={() => toggleOption(group.id)}
                    />
                    <label 
                      htmlFor={`access-group-${index}-${group.id}`}
                      className="text-sm cursor-pointer flex-1"
                    >
                      {group.name}
                    </label>
                  </div>
                ))}
              </>
            )}
            {/* Users section */}
            {users.length > 0 && (
              <>
                <div className="text-xs font-medium text-muted-foreground px-1 py-1 mt-2 flex items-center gap-1">
                  <User className="icon-xs" /> Users
                </div>
                {users.map((user) => (
                  <div key={`user-${user.id}`} className="flex items-center gap-2 pl-2" data-filterable>
                    <Checkbox
                      id={`access-user-${index}-${user.id}`}
                      checked={selectedValues.includes(user.id)}
                      onCheckedChange={() => toggleOption(user.id)}
                    />
                    <label 
                      htmlFor={`access-user-${index}-${user.id}`}
                      className="text-sm cursor-pointer flex-1"
                    >
                      {getUserDisplayName(user.id)}
                    </label>
                  </div>
                ))}
              </>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {selectedValues.length} selected - matches records containing any selected user/group
          </p>
        </div>
      );
    }

    // Handle multi-select, dropdown, radio, select, checkbox (with options), status fields
    if (rawFieldType === 'multi-select' || rawFieldType === 'multiselect' || rawFieldType === 'dropdown' || 
        rawFieldType === 'radio' || rawFieldType === 'select' || 
        rawFieldType === 'status' || (rawFieldType === 'checkbox' && fieldOptions.length > 0)) {
      
      // If options exist, show dropdown
      if (fieldOptions.length > 0) {
        // For 'in' or 'not_in' operators OR for multi-select field types, show multi-select with checkboxes
        const isMultiSelectFieldType = rawFieldType === 'multi-select' || rawFieldType === 'multiselect';
        const shouldShowMultiSelect = filter.operator === 'in' || filter.operator === 'not_in' || isMultiSelectFieldType;
        
        if (shouldShowMultiSelect) {
          // Parse existing selected values (comma-separated)
          const selectedValues = filter.value ? filter.value.split(',').map(v => v.trim()).filter(Boolean) : [];
          
          const toggleOption = (optionValue: string) => {
            const newSelected = selectedValues.includes(optionValue)
              ? selectedValues.filter(v => v !== optionValue)
              : [...selectedValues, optionValue];
            updateFilter(index, { value: newSelected.join(',') });
          };
          
          const getLabel = () => {
            if (filter.operator === 'in') return 'Select Values (match any)';
            if (filter.operator === 'not_in') return 'Select Values (exclude)';
            if (filter.operator === 'not_equals') return 'Select Values (exclude all)';
            return 'Select Values (match any)';
          };
          
          return (
            <div className="space-y-2">
              <Label>{getLabel()}</Label>
              {/* Show selected items as badges */}
              {selectedValues.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2">
                  {selectedValues.map((val, i) => {
                    const option = fieldOptions.find((o: any) => String(o.value || o) === val);
                    const displayLabel = option?.label || option?.value || val;
                    return (
                      <Badge key={i} variant="secondary" className="flex items-center gap-1">
                        {displayLabel}
                        <button
                          type="button"
                          onClick={() => toggleOption(val)}
                          className="ml-1 hover:text-destructive"
                        >
                          <X className="icon-xs" />
                        </button>
                      </Badge>
                    );
                  })}
                </div>
              )}
              {/* Checkbox list for selection */}
              <div className="border rounded-md p-2 max-h-48 overflow-y-auto bg-background space-y-1">
                {fieldOptions
                  .filter((option: any) => {
                    const val = option.value || option;
                    return val && String(val).trim() !== '';
                  })
                  .map((option: any, optIndex: number) => {
                    const val = String(option.value || option);
                    const label = option.label || option.value || option;
                    return (
                      <div key={option.id || optIndex} className="flex items-center gap-2">
                        <Checkbox
                          id={`multiselect-${index}-${optIndex}`}
                          checked={selectedValues.includes(val)}
                          onCheckedChange={() => toggleOption(val)}
                        />
                        <label 
                          htmlFor={`multiselect-${index}-${optIndex}`}
                          className="text-sm cursor-pointer flex-1"
                        >
                          {label}
                        </label>
                      </div>
                    );
                  })}
              </div>
              <p className="text-xs text-muted-foreground">
                {selectedValues.length} selected
              </p>
            </div>
          );
        } else {
          return (
            <div className="space-y-2">
              <Label>Value</Label>
              <Select
                value={filter.value}
                onValueChange={(value) => updateFilter(index, { value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select value" />
                </SelectTrigger>
                <SelectContent className="bg-background border shadow-lg z-50 max-h-60">
                  {fieldOptions
                    .filter((option: any) => {
                      const val = option.value || option;
                      return val && String(val).trim() !== '';
                    })
                    .map((option: any, optIndex: number) => {
                      const val = option.value || option;
                      const label = option.label || option.value || option;
                      return (
                        <SelectItem key={option.id || optIndex} value={String(val)}>
                          {label}
                        </SelectItem>
                      );
                    })}
                </SelectContent>
              </Select>
            </div>
          );
        }
      }
      
      // Fallback: no options found for this select-type field, show text input
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Input
            type="text"
            value={filter.value}
            onChange={(e) => updateFilter(index, { value: e.target.value })}
            placeholder={`Enter ${rawFieldType} value`}
          />
          <p className="text-xs text-muted-foreground">
            No predefined options found for this field
          </p>
        </div>
      );
    }

    // Handle boolean field type (generic fallback)
    if (fieldTypeCategory === 'boolean') {
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Select
            value={filter.value}
            onValueChange={(value) => updateFilter(index, { value })}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select value" />
            </SelectTrigger>
            <SelectContent className="bg-background border shadow-lg z-50">
              <SelectItem value="true">True</SelectItem>
              <SelectItem value="false">False</SelectItem>
            </SelectContent>
          </Select>
        </div>
      );
    }

    // Handle date field type
    if (rawFieldType === 'date') {
      // Handle "between" operator with two date inputs
      if (filter.operator === 'between') {
        const [startDate, endDate] = (filter.value || '').split(',').map(v => v.trim());
        return (
          <div className="space-y-2">
            <Label>Date Range</Label>
            <div className="flex flex-col gap-2">
              <Input
                type="date"
                value={startDate || ''}
                onChange={(e) => {
                  const newValue = `${e.target.value},${endDate || ''}`;
                  updateFilter(index, { value: newValue });
                }}
                placeholder="From"
                className="w-full"
              />
              <Input
                type="date"
                value={endDate || ''}
                onChange={(e) => {
                  const newValue = `${startDate || ''},${e.target.value}`;
                  updateFilter(index, { value: newValue });
                }}
                placeholder="To"
                className="w-full"
              />
            </div>
          </div>
        );
      }
      
      // Handle "last_days" operator
      if (filter.operator === 'last_days') {
        return (
          <div className="space-y-2">
            <Label>Number of Days</Label>
            <div className="flex gap-2 items-center">
              <span className="text-muted-foreground whitespace-nowrap">Last</span>
              <Input
                type="number"
                min={1}
                value={filter.value}
                onChange={(e) => updateFilter(index, { value: e.target.value })}
                placeholder="N"
                className="w-24"
              />
              <span className="text-muted-foreground">days</span>
            </div>
          </div>
        );
      }
      
      // Handle "next_days" operator
      if (filter.operator === 'next_days') {
        return (
          <div className="space-y-2">
            <Label>Number of Days</Label>
            <div className="flex gap-2 items-center">
              <span className="text-muted-foreground whitespace-nowrap">Next</span>
              <Input
                type="number"
                min={1}
                value={filter.value}
                onChange={(e) => updateFilter(index, { value: e.target.value })}
                placeholder="N"
                className="w-24"
              />
              <span className="text-muted-foreground">days</span>
            </div>
          </div>
        );
      }
      
      // Handle auto-calculating date operators (no input needed)
      const autoDateOperators = [
        'current_day', 'last_day', 'current_month', 'last_month',
        'current_year', 'last_year', 'current_quarter', 'last_quarter', 'next_quarter'
      ];
      if (autoDateOperators.includes(filter.operator)) {
        const labels: Record<string, string> = {
          'current_day': 'Today',
          'last_day': 'Yesterday',
          'current_month': 'This Month',
          'last_month': 'Previous Month',
          'current_year': 'This Year',
          'last_year': 'Previous Year',
          'current_quarter': 'This Quarter',
          'last_quarter': 'Previous Quarter',
          'next_quarter': 'Next Quarter'
        };
        return (
          <div className="space-y-2">
            <Label>Date Range</Label>
            <div className="flex items-center gap-2 text-sm text-muted-foreground bg-muted/50 rounded-md px-3 py-2">
              <span>Automatically filters to: <strong className="text-foreground">{labels[filter.operator]}</strong></span>
            </div>
          </div>
        );
      }
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Input
            type="date"
            value={filter.value}
            onChange={(e) => updateFilter(index, { value: e.target.value })}
            placeholder="Select date"
          />
        </div>
      );
    }

    // Handle number/currency field types
    if (rawFieldType === 'number' || rawFieldType === 'currency') {
      // Handle "between" operator with two number inputs
      if (filter.operator === 'between') {
        const [startNum, endNum] = (filter.value || '').split(',').map(v => v.trim());
        return (
          <div className="space-y-2">
            <Label>Number Range</Label>
            <div className="flex flex-col gap-2">
              <Input
                type="number"
                value={startNum || ''}
                onChange={(e) => {
                  const newValue = `${e.target.value},${endNum || ''}`;
                  updateFilter(index, { value: newValue });
                }}
                placeholder="From"
                className="w-full"
              />
              <Input
                type="number"
                value={endNum || ''}
                onChange={(e) => {
                  const newValue = `${startNum || ''},${e.target.value}`;
                  updateFilter(index, { value: newValue });
                }}
                placeholder="To"
                className="w-full"
              />
            </div>
          </div>
        );
      }
      
      return (
        <div className="space-y-2">
          <Label>Value</Label>
          <Input
            type="number"
            value={filter.value}
            onChange={(e) => updateFilter(index, { value: e.target.value })}
            placeholder="Enter number"
          />
        </div>
      );
    }

    // Default text input
    return (
      <div className="space-y-2">
        <Label>Value</Label>
        <Input
          type="text"
          value={filter.value}
          onChange={(e) => updateFilter(index, { value: e.target.value })}
          placeholder="Enter filter value"
        />
      </div>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2">
          <Filter className="icon-lg text-module-forms" />
          Filters
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {filters.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground">
            No filters configured. Add filters to refine your data.
          </div>
        ) : (
          <div className="space-y-4">
            {/* Manual Logic Expression Toggle - show when we have at least 1 filter */}
            {onUseManualLogicChange && filters.length >= 1 && (
              <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                <div className="flex items-center gap-2">
                  <Code className="icon-md text-muted-foreground" />
                  <span className="text-sm font-medium">Manual Logic Expression</span>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button variant="ghost" size="sm" className="icon-lg p-0">
                          <AlertCircle className="icon-xs text-muted-foreground" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">
                        <p>Write custom expressions like "(1 AND 2) OR 3" to combine filters. Use filter numbers shown on each card.</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <Switch
                  checked={useManualLogic}
                  onCheckedChange={toggleManualMode}
                />
              </div>
            )}

            {/* Expression Input - show when enabled and we have filters */}
            {useManualLogic && filters.length >= 1 && (
              <div className="space-y-2 p-3 border rounded-lg bg-muted/30">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-medium">Logic Expression</Label>
                  {expressionError ? (
                    <div className="flex items-center gap-1 text-destructive text-xs">
                      <AlertCircle className="icon-xs" />
                      <span>{expressionError}</span>
                    </div>
                  ) : localExpression ? (
                    <div className="flex items-center gap-1 text-green-600 text-xs">
                      <CheckCircle className="icon-xs" />
                      <span>Valid expression</span>
                    </div>
                  ) : null}
                </div>
                <Input
                  value={localExpression}
                  onChange={(e) => handleExpressionChange(e.target.value)}
                  placeholder={filters.length === 1 ? "Add more filters to use expressions" : "e.g., (1 AND 2) OR 3"}
                  className={expressionError ? 'border-destructive' : ''}
                  disabled={filters.length < 2}
                />
                <div className="flex flex-wrap gap-1 text-xs text-muted-foreground">
                  <span>Available:</span>
                  {filters.map((_, i) => (
                    <Badge key={i} variant="outline" className="text-xs px-1 py-0">
                      {i + 1}
                    </Badge>
                  ))}
                  <span className="ml-2">Operators: AND, OR, NOT, ( )</span>
                </div>
                {filters.length < 2 && (
                  <p className="text-xs text-muted-foreground">Add at least 2 filters to write custom expressions.</p>
                )}
              </div>
            )}

            {/* Default AND logic indicator */}
            {!useManualLogic && filters.length > 1 && (
              <div className="flex items-center gap-2 p-2 bg-muted/30 rounded text-xs text-muted-foreground">
                <Eye className="icon-xs text-module-overview" />
                <span>Filters are combined with AND logic. Enable manual mode for custom expressions.</span>
              </div>
            )}

            {filters.map((filter, index) => (
              <Card key={index} className="p-4 relative">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {/* Filter Number Badge */}
                      <Badge variant="secondary" className="text-xs font-bold min-w-[24px] justify-center">
                        {index + 1}
                      </Badge>
                      <Label className="font-medium">Filter</Label>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => removeFilter(index)}
                      className="size-8 p-0 text-destructive hover:text-destructive"
                    >
                      <Trash2 className="icon-md text-module-compliance" />
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="space-y-2">
                      <Label>Field</Label>
                      <Select
                        value={filter.field}
                        onValueChange={(value) => updateFilter(index, { 
                          field: value, 
                          operator: 'equals', 
                          value: '' 
                        })}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select field" />
                        </SelectTrigger>
                        <SelectContent>
                          {formFields.map((field) => (
                            <SelectItem key={field.id} value={field.id}>
                              {field.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label>Operator</Label>
                      <Select
                        value={filter.operator}
                        onValueChange={(value) => updateFilter(index, { 
                          operator: value, 
                          value: '' 
                        })}
                        disabled={!filter.field}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select operator" />
                        </SelectTrigger>
                        <SelectContent>
                          {getOperatorsForField(filter.field).map((op) => (
                            <SelectItem key={op.value} value={op.value}>
                              {op.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      {renderValueInput(filter, index)}
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}

        <Button
          onClick={addFilter}
          variant="outline"
          className="w-full"
          disabled={formFields.length === 0}
        >
          <Plus className="icon-md mr-2 text-module-forms" />
          Add Filter
        </Button>
      </CardContent>
    </Card>
  );
}