import React, { useCallback } from 'react';
import { Handle, Position } from '@xyflow/react';
import { GitBranch, Settings, Clock } from 'lucide-react';
import { filterIsRange, filterText } from '@/lib/typed-filters';
import { getOperatorsForSavedCondition, isNoValueConditionOperator, toTypedFilterOperator } from '@/utils/conditionOperators';

interface ConditionOutgoingPath {
  targetNodeId: string;
  name: string;
  handleId: string;
}

interface ConditionNodeProps {
  data: {
    label: string;
    config: any;
    nodeId: string;
    onSelect: React.MutableRefObject<(nodeId: string) => void>;
    isWaiting?: boolean;
    waitingFields?: string[];
    outgoingPaths?: ConditionOutgoingPath[];
    usesNamedHandles?: boolean;
  };
}

export const ConditionNode = React.memo(function ConditionNode({ data }: ConditionNodeProps) {
  const getConditionPreview = () => {
    const config = data.config;
    
    // Check for enhanced condition
    if (config?.enhancedCondition) {
      const enhancedCondition = config.enhancedCondition;
      const fieldCondition = enhancedCondition.fieldLevelCondition
        || enhancedCondition.conditions?.[0]?.fieldLevelCondition;
      
      if (enhancedCondition.systemType === 'form_level' && enhancedCondition.formLevelCondition) {
        const formCondition = enhancedCondition.formLevelCondition;
        return `${formCondition.conditionType} ${formCondition.operator} ${formCondition.value}`;
      } else if (fieldCondition) {
        const label = fieldCondition.fieldLabel || fieldCondition.fieldId || 'Field';
        const op = fieldCondition.operator || '==';
        if (fieldCondition.typed || fieldCondition.valueType === 'field') {
          const operatorLabel = getOperatorsForSavedCondition(fieldCondition.fieldType || 'text', op)
            .find(o => o.value === op)?.label || op;
          const typedOperator = toTypedFilterOperator(op);
          if (isNoValueConditionOperator(op)) return `${label}: ${operatorLabel}`;
          if (fieldCondition.valueType === 'field') {
            const first = fieldCondition.compareField?.label || fieldCondition.compareField?.fieldId || '…';
            const second = fieldCondition.compareFieldTo?.label || fieldCondition.compareFieldTo?.fieldId || '…';
            return filterIsRange(typedOperator)
              ? `${label}: ${operatorLabel} ${first} and ${second}`
              : `${label}: ${operatorLabel} ${first}`;
          }
          const value = fieldCondition.value === undefined || fieldCondition.value === '' ? '…' : filterText(fieldCondition.value);
          if (filterIsRange(typedOperator)) {
            const range = fieldCondition.valueTo !== undefined && fieldCondition.valueTo !== null
              ? `${value} and ${fieldCondition.valueTo}`
              : Array.isArray(fieldCondition.value) ? fieldCondition.value.join(' and ') : value.replace(',', ' and ');
            return `${label}: ${operatorLabel} ${range}`;
          }
          return `${label}: ${operatorLabel} ${value}`;
        }
        const val = fieldCondition.value === undefined || fieldCondition.value === ''
          ? (op.startsWith('is_') || op === 'exists' || op === 'not_exists' ? '' : '…')
          : String(fieldCondition.value);
        return val ? `${label} ${op} ${val}` : `${label} ${op}`;
      }
      
      return 'Enhanced condition configured';
    }
    
    // Flat AI keys on the node config
    if (config?.fieldId || config?.fieldLabel) {
      const label = config.fieldLabel || config.fieldId;
      const op = config.operator || '==';
      const val = config.value === undefined || config.value === '' ? '' : String(config.value);
      return val ? `${label} ${op} ${val}` : `${label} ${op}`;
    }
    
    // Legacy condition display
    if (config?.conditionConfig?.type === 'if') {
      const condition = config.conditionConfig.condition;
      if (condition && condition.leftOperand && condition.operator) {
        const leftField = condition.leftOperand.path || condition.leftOperand.type;
        const rightValue = condition.rightOperand?.value || condition.rightOperand?.path || '';
        return `${leftField} ${condition.operator} ${rightValue}`;
      }
      return 'If condition configured';
    } else if (config?.conditionConfig?.type === 'switch') {
      const field = config.conditionConfig.field?.path || 'field';
      const casesCount = config.conditionConfig.cases?.length || 0;
      return `Switch ${field} (${casesCount} cases)`;
    }
    
    return 'Click to configure';
  };

  const getConditionType = () => {
    if (data.config?.enhancedCondition) {
      return data.config.enhancedCondition.systemType === 'form_level' ? 'Form Level' : 'Field Level';
    }
    if (data.config?.conditionConfig?.type === 'switch') {
      return 'Switch';
    }
    return 'Condition';
  };

  const isConfigured = () => {
    return data.config?.enhancedCondition || data.config?.conditionConfig;
  };

  const handleClick = useCallback(() => {
    data.onSelect.current(data.nodeId);
  }, [data.nodeId, data.onSelect]);

  const isWaiting = data.isWaiting;

  // Determine node styling based on state
  const getNodeClasses = () => {
    if (isWaiting) {
      return 'bg-orange-100 border-orange-300 hover:border-orange-400 animate-pulse';
    }
    if (isConfigured()) {
      return 'bg-yellow-100 border-yellow-200 hover:border-yellow-300';
    }
    return 'bg-gray-50 border-gray-200 hover:border-gray-300';
  };

  const getIconColor = () => {
    if (isWaiting) return 'text-orange-600';
    if (isConfigured()) return 'text-yellow-700';
    return 'text-gray-500';
  };

  const getTextColor = () => {
    if (isWaiting) return 'text-orange-800';
    if (isConfigured()) return 'text-yellow-800';
    return 'text-gray-700';
  };

  const getSubTextColor = () => {
    if (isWaiting) return 'text-orange-700';
    if (isConfigured()) return 'text-yellow-700';
    return 'text-gray-500';
  };

  return (
    <div 
      className={`px-4 py-3 shadow-md rounded-md border-2 min-w-[180px] max-w-[220px] cursor-pointer transition-colors ${getNodeClasses()}`}
      onClick={handleClick}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="w-3 h-3 bg-yellow-500"
      />
      
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center space-x-2">
          {isWaiting ? (
            <Clock className="h-4 w-4 text-orange-600 animate-spin" style={{ animationDuration: '3s' }} />
          ) : (
            <GitBranch className={`h-4 w-4 ${getIconColor()}`} />
          )}
          <div className={`font-medium text-sm ${getTextColor()}`}>
            {data.label}
          </div>
        </div>
        {isWaiting ? (
          <span className="text-xs bg-orange-200 text-orange-800 px-1.5 py-0.5 rounded-full font-medium">
            Waiting
          </span>
        ) : (
          <Settings className={`h-3 w-3 ${isConfigured() ? '' :'text-gray-400'} text-module-overview`}/>
        )}
      </div>
      
      <div className={`text-xs mb-1 font-medium ${getSubTextColor()}`}>
        {isWaiting ? 'Waiting for value' : getConditionType()}
      </div>
      
      <div className={`text-xs break-words ${isWaiting ? 'text-orange-600' : (isConfigured() ? 'text-yellow-600' : 'text-gray-400')}`}>
        {isWaiting && data.waitingFields?.length 
          ? `Fields: ${data.waitingFields.join(', ')}`
          : getConditionPreview()
        }
      </div>

      {data.config?.description && !isWaiting && (
        <div className={`text-xs mt-1 italic line-clamp-2 break-words w-full whitespace-normal ${isConfigured() ? 'text-yellow-500' : 'text-gray-400'}`}>
          {data.config.description}
        </div>
      )}

      {isWaiting && (
        <div className="text-xs mt-1 text-orange-500 italic">
          Will resume when values are provided
        </div>
      )}

      {/* Output handles for different condition types */}
      {data.usesNamedHandles && (data.outgoingPaths?.length || 0) > 0 ? (
        <>
          {data.outgoingPaths!.map((path, index) => {
            const count = data.outgoingPaths!.length;
            const top = 20 + ((index + 1) / (count + 1)) * 60;
            return (
              <Handle
                key={path.targetNodeId}
                type="source"
                position={Position.Right}
                id={path.handleId}
                className="h-3 w-3 border-2 border-background bg-sky-500"
                style={{ top: `${top}%` }}
                title={path.name}
              />
            );
          })}
        </>
      ) : data.config?.conditionConfig?.type === 'switch' ? (
        // Switch node - dynamic handles based on cases
        <>
          {data.config.conditionConfig.cases?.map((caseItem: any, index: number) => (
            <Handle
              key={`case-${index}`}
              type="source"
              position={Position.Right}
              id={caseItem.value}
              className="w-3 h-3 bg-blue-500"
              style={{ top: `${30 + (index * 15)}%` }}
            />
          ))}
          {data.config.conditionConfig.defaultPath && (
            <Handle
              type="source"
              position={Position.Right}
              id="default"
              className="w-3 h-3 bg-gray-500"
              style={{ top: '85%' }}
            />
          )}
        </>
      ) : (
        // Legacy true/false handles (green = true branch, red = false / default branch)
        <>
          <Handle
            type="source"
            position={Position.Right}
            id="true"
            className="h-3 w-3 bg-green-500"
            style={{ top: '35%' }}
            title="True branch"
          />
          <Handle
            type="source"
            position={Position.Right}
            id="false"
            className="h-3 w-3 bg-red-500"
            style={{ top: '65%' }}
            title="False / default branch"
          />
        </>
      )}
    </div>
  );
});
