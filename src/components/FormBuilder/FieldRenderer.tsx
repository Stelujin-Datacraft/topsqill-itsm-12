import React, { useState } from 'react';
import { Draggable } from 'react-beautiful-dnd';
import { Button } from '@/components/ui/button';
import { FormField } from '@/types/form';
import { GripVertical, Settings, Trash2, Copy, Check, Lock } from 'lucide-react';
import { isSystemStatusField } from '@/lib/systemStatusField';
import { fieldSpansFormColumns } from '@/lib/crossReferenceLayout';
import { toast } from '@/hooks/use-toast';
import { queryFieldSpansFormColumns } from '@/lib/calculationFieldDisplay';
// Full-width field types that should span all columns
const fullWidthTypes = [
  'header', 'description', 'section-break', 'horizontal-line', 'rich-text', 
  'record-table', 'matrix-grid', 'cross-reference', 'child-cross-reference', 
  'approval', 'geo-location', 'query-field', 'workflow-trigger'
];

interface FieldRendererProps {
  field: FormField;
  index: number;
  selectedFieldId?: string;
  highlightedFieldId: string | null;
  onFieldClick: (field: FormField) => void;
  onFieldDelete: (fieldId: string) => void;
  columnLayout?: 1 | 2 | 3;
  formFields?: FormField[];
}
export function FieldRenderer({
  field,
  index,
  selectedFieldId,
  highlightedFieldId,
  onFieldClick,
  onFieldDelete,
  columnLayout = 1,
  formFields = [],
}: FieldRendererProps) {
  // Check if a field should be full-width
  const isFullWidth = field.type === 'query-field'
    ? queryFieldSpansFormColumns(field, formFields.length ? formFields : [field]) || Boolean(field.isFullWidth) || field.fieldCategory === 'full-width'
    : fieldSpansFormColumns(field, fullWidthTypes);
  
  // Get style for grid column span
  const getGridStyle = (): React.CSSProperties | undefined => {
    if (isFullWidth && columnLayout > 1) {
      return { gridColumn: `span ${columnLayout} / span ${columnLayout}` };
    }
    return undefined;
  };
  const [copied, setCopied] = useState(false);
  const isSystemField = isSystemStatusField(field);
  const handleCopyFieldId = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(field.id);
      setCopied(true);
      toast({
        title: "Field ID copied",
        description: `"${field.id}" copied to clipboard`
      });
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      toast({
        title: "Failed to copy",
        description: "Could not copy field ID to clipboard",
        variant: "destructive"
      });
    }
  };
  return <Draggable key={field.id} draggableId={field.id} index={index}>
      {(provided, snapshot) => <div ref={provided.innerRef} {...provided.draggableProps} data-field-id={field.id} style={{ ...provided.draggableProps.style, ...getGridStyle() }} className={`group p-4 border rounded-lg transition-all duration-300 cursor-pointer hover:shadow-md ${selectedFieldId === field.id ? 'ring-2 ring-primary' : ''} ${highlightedFieldId === field.id ? 'ring-2 ring-blue-500 bg-blue-50 animate-pulse' : ''} ${snapshot.isDragging ? 'shadow-lg opacity-90' : ''}`} onClick={() => onFieldClick(field)}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div {...provided.dragHandleProps}>
                <GripVertical className="h-4 w-4 text-muted-foreground cursor-grab hover:cursor-grabbing" />
              </div>
              <div className="flex-1">
                <p className="font-medium flex items-center gap-2">
                  {field.label}
                  {isSystemField && (
                    <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground border rounded px-1.5 py-0.5">
                      <Lock className="h-3 w-3" />
                      System
                    </span>
                  )}
                </p>
                <p className="text-sm text-muted-foreground">
  {field.type}{" "}
  {field.required && (
    <span className="text-red-500 font-medium">(Required)</span>
  )}
  {field.isFullWidth && (
    <span className="italic text-slate-500"> (full-width)</span>
  )}
</p>

                
              </div>
            </div>
            <div className="opacity-0 group-hover:opacity-100 transition-opacity flex gap-2">
              <Button size="sm" variant="ghost" onClick={e => {
            e.stopPropagation();
            onFieldClick(field);
          }}>
                <Settings className="h-4 w-4 text-module-overview" />
              </Button>
              {!isSystemField && (
                <Button size="sm" variant="ghost" onClick={e => {
              e.stopPropagation();
              onFieldDelete(field.id);
            }}>
                  <Trash2 className="h-4 w-4 text-module-compliance" />
                </Button>
              )}
            </div>
          </div>
        </div>}
    </Draggable>;
}