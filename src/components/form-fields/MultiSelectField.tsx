import { useMemo, useState } from 'react';
import { FormField } from '@/types/form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChevronDown, Search, X } from 'lucide-react';

interface MultiSelectFieldProps {
  field: FormField;
  value: string[];
  onChange: (value: string[]) => void;
  error?: string;
  disabled?: boolean;
  fieldState?: any;
  showSelectedLabels?: boolean;
}

export function MultiSelectField({ field, value = [], onChange, error, disabled, fieldState, showSelectedLabels }: MultiSelectFieldProps) {
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showOtherInput, setShowOtherInput] = useState(false);
  const [otherValue, setOtherValue] = useState('');

  const config = field.customConfig || {};
  const maxSelections = config.maxSelections ? Number(config.maxSelections) : undefined;
  const selectedValues = Array.isArray(value) ? value : [];
  const options = fieldState?.options || field.options || [];
  const filteredOptions = options.filter((option: { label?: string }) =>
    (option.label || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  const labelFor = (optionValue: string) => {
    if (optionValue.startsWith('other:')) return optionValue.slice(6);
    const match = options.find((option: { value?: string; label?: string }) => option.value === optionValue);
    return match?.label || optionValue;
  };

  const selectedLabels = useMemo(
    () => selectedValues.map(labelFor),
    [selectedValues, options]
  );

  const selectionSummary = (count: number, emptyLabel: string) => {
    if (count === 0) return emptyLabel;
    return count === 1 ? '1 selected' : `${count} selected`;
  };

  const triggerLabel = (() => {
    if (selectedLabels.length === 0) return field.placeholder || 'Select options...';
    if (showSelectedLabels) return selectedLabels.join(', ');
    return selectionSummary(selectedLabels.length, field.placeholder || 'Select options...');
  })();

  const handleOptionChange = (optionValue: string, checked: boolean) => {
    if (disabled) return;

    let newValue = [...selectedValues];
    if (checked) {
      if (maxSelections && newValue.length >= maxSelections) return;
      newValue.push(optionValue);
    } else {
      newValue = newValue.filter((item) => item !== optionValue);
    }
    onChange(newValue);
  };

  const handleRemoveSelection = (optionValue: string) => {
    if (disabled) return;
    onChange(selectedValues.filter((item) => item !== optionValue));
  };

  const handleAddOther = () => {
    if (otherValue.trim() && !selectedValues.includes(`other:${otherValue}`)) {
      if (maxSelections && selectedValues.length >= maxSelections) return;
      onChange([...selectedValues, `other:${otherValue}`]);
      setOtherValue('');
      setShowOtherInput(false);
    }
  };

  return (
    <div className="w-full">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="h-10 w-full justify-between rounded-md px-3 font-normal"
            disabled={disabled}
          >
            <span className={`truncate ${selectedLabels.length === 0 ? 'text-muted-foreground' : ''}`}>
              {triggerLabel}
            </span>
            <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
          {config.searchable !== false && (
            <div className="relative border-b p-2">
              <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search options..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-8 pl-8"
                disabled={disabled}
              />
            </div>
          )}

          {selectedValues.length > 0 && (
            <div className="border-b px-2 py-2">
              <p className="px-1 pb-1 text-xs font-medium text-muted-foreground">
                Selected ({selectedValues.length})
              </p>
              <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                {selectedValues.map((optionValue) => (
                  <div key={optionValue} className="flex items-center gap-2 rounded-md px-1 py-1">
                    <span className="min-w-0 flex-1 truncate text-sm">{labelFor(optionValue)}</span>
                    {!disabled && (
                      <button
                        type="button"
                        className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                        aria-label={`Remove ${labelFor(optionValue)}`}
                        onClick={() => handleRemoveSelection(optionValue)}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="max-h-56 space-y-1 overflow-y-auto p-2">
            {filteredOptions.map((option: { id: string; value: string; label?: string; image?: string; color?: string }) => (
              <div key={option.id} className="flex items-center gap-2 rounded-md px-1 py-1">
                <Checkbox
                  id={`${field.id}-${option.id}`}
                  checked={selectedValues.includes(option.value)}
                  onCheckedChange={(checked) => handleOptionChange(option.value, Boolean(checked))}
                  disabled={disabled || Boolean(maxSelections && selectedValues.length >= maxSelections && !selectedValues.includes(option.value))}
                />
                <Label htmlFor={`${field.id}-${option.id}`} className="flex flex-1 cursor-pointer items-center gap-3">
                  {option.image && (
                    <img
                      src={option.image}
                      alt={option.label || 'Option image'}
                      className="h-8 w-8 rounded border border-border object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  )}
                  {!option.image && option.color && (
                    <span
                      className="h-3 w-3 shrink-0 rounded-full border border-gray-300"
                      style={{ backgroundColor: option.color }}
                    />
                  )}
                  {option.label && <span className="text-sm">{option.label}</span>}
                </Label>
              </div>
            ))}

            {config.allowOther && (
              <div className="mt-2 border-t pt-2">
                {!showOtherInput ? (
                  <button
                    type="button"
                    onClick={() => setShowOtherInput(true)}
                    className="text-sm text-blue-600 hover:text-blue-800"
                    disabled={disabled}
                  >
                    + Add other option
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <Input
                      placeholder="Enter other option"
                      value={otherValue}
                      onChange={(e) => setOtherValue(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleAddOther()}
                      disabled={disabled}
                    />
                    <button
                      type="button"
                      onClick={handleAddOther}
                      className="rounded bg-blue-600 px-3 py-1 text-sm text-white"
                      disabled={disabled}
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>

      {!showSelectedLabels && selectedValues.length > 0 && (
        <div className="mt-2 max-h-56 overflow-y-auto rounded-md border border-input divide-y">
          {selectedValues.map((optionValue) => (
            <div key={optionValue} className="flex items-center justify-between gap-2 bg-background px-3 py-2">
              <span className="min-w-0 truncate text-sm font-medium text-foreground">{labelFor(optionValue)}</span>
              {!disabled && (
                <button
                  type="button"
                  className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                  aria-label={`Remove ${labelFor(optionValue)}`}
                  onClick={() => handleRemoveSelection(optionValue)}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {maxSelections && (
        <p className={`mt-1 text-xs ${selectedValues.length >= maxSelections ? 'font-medium text-amber-600' : 'text-muted-foreground'}`}>
          {selectedValues.length}/{maxSelections} selections made
          {selectedValues.length >= maxSelections && ' (maximum reached)'}
        </p>
      )}

      {error && <p className="mt-1 text-sm text-red-500">{error}</p>}
    </div>
  );
}
