import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  evaluateTypedFeedFilter, feedFilterUsesTarget, isTypedFeedFilter, loadFeedFilterContext,
} from './feed-typed-filters.ts';
import type { FeedFilterContext, FeedTypedFilter } from './feed-typed-filters.ts';
import * as XLSX from 'https://esm.sh/xlsx@0.18.5';
import { Client as PgClient } from 'https://deno.land/x/postgres@v0.19.3/mod.ts';
import { Client as FtpClient } from 'npm:basic-ftp@5.0.5';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
 
 // Performance optimization constants
 const SOURCE_BATCH_SIZE = 100; // Process source records in batches
 const TARGET_BATCH_SIZE = 500; // Fetch target records in batches for matching
 const PARALLEL_BATCH_SIZE = 10; // Process records in parallel within batch

interface FieldMapping {
  sourceFieldId: string;
  targetFieldId: string;
  sourceFieldName?: string;
  targetFieldName?: string;
  sourceType?: 'direct' | 'cross_reference';
  crossRefFieldId?: string;
  crossRefFieldName?: string;
  crossRefSourceFieldId?: string;
  crossRefSourceFieldName?: string;
  // For selecting which linked record to use when multiple are linked
  crossRefMatchType?: 'first' | 'static_value' | 'source_field';
  crossRefMatchFieldId?: string;
  crossRefMatchFieldName?: string;
  crossRefMatchValue?: string;
  crossRefMatchSourceFieldId?: string;
  crossRefMatchSourceFieldName?: string;
}

interface MatchingRule {
  id?: string;
  sourceFieldId: string;
  targetFieldId: string;
}

interface SourceFilter extends FeedTypedFilter {
  id?: string;
  fieldId: string;
  fieldName?: string;
  operator: string;
  value: string;
}

interface CrossRefMatchRule {
  id?: string;
  linkedFieldId: string;
  linkedFieldName?: string;
  matchType: 'static_value' | 'source_field';
  staticValue?: string;
  sourceFieldId?: string;
  sourceFieldName?: string;
}

interface NestedCrossRefFieldMapping {
  sourceFieldId: string;
  sourceFieldName?: string;
  linkedFieldId: string;
  linkedFieldName?: string;
}

interface NestedCrossRefMapping {
  id: string;
  targetCrossRefFieldId: string;
  targetCrossRefFieldName?: string;
  linkedFormId: string;
  linkedFormName?: string;
  fieldMappings: NestedCrossRefFieldMapping[];
  linkToTarget: boolean;
  operation: 'create' | 'update' | 'create_or_update' | 'skip'; // 'skip' = pass through to chain only
  matchingRules?: MatchingRule[];
  matchingLogic?: string;
  // Chain support: nested mappings within this mapping (for Form A → Form B → Form C chains)
  chainMappings?: NestedCrossRefMapping[];
}

interface DataFeed {
  id: string;
  name: string;
  source_form_id: string;
  target_form_id: string;
  matching_type: 'cross_reference' | 'field_matching';
  cross_reference_field_id?: string;
  cross_ref_record_selection?: 'all' | 'first' | 'match_by_field';
  cross_ref_match_rules?: CrossRefMatchRule[];
  cross_ref_match_logic?: string;
  matching_rules: MatchingRule[];
  matching_logic?: string;
  source_filters?: SourceFilter[];
  source_filter_logic?: string;
  field_mappings: FieldMapping[];
  nested_cross_ref_mappings?: NestedCrossRefMapping[];
  no_match_behavior: 'skip' | 'create';
  action_on_match?: 'update' | 'delete' | 'conditional';
  conditional_delete_field_id?: string | null;
  conditional_delete_value?: string | null;
  conditional_delete_filters?: SourceFilter[];
  conditional_delete_filter_logic?: string | null;
  created_by: string;
}

interface RunStats {
  recordsProcessed: number;
  recordsUpdated: number;
  recordsCreated: number;
  recordsDeleted: number;
  recordsSkipped: number;
  recordsFiltered: number;
  errors: number;
}

interface FieldChange {
  fieldId: string;
  fieldLabel: string;
  oldValue: string | null;
  newValue: string | null;
}

// Helper to format display value for history
function formatDisplayValue(value: any): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value === 'object') {
    if (Array.isArray(value)) {
      return value.join(', ');
    }
    return JSON.stringify(value);
  }
  return String(value);
}

// Log field changes to record_field_history
async function logRecordFieldChanges(
  supabase: any,
  submissionId: string,
  changes: FieldChange[],
  changedBy: string,
  changeType: 'created' | 'updated' | 'deleted' = 'updated'
): Promise<void> {
  try {
    if (changes.length === 0) return;

    const historyRecords = changes.map(change => ({
      submission_id: submissionId,
      field_id: change.fieldId,
      field_label: change.fieldLabel,
      old_value: change.oldValue,
      new_value: change.newValue,
      changed_by: changedBy,
      change_type: changeType
    }));

    const { error } = await supabase
      .from('record_field_history')
      .insert(historyRecords);

    if (error) {
      console.error('Error logging record field changes:', error);
    } else {
      console.log(`✅ Logged ${changes.length} field changes to history`);
    }
  } catch (e) {
    console.error('Exception logging record field changes:', e);
  }
}

// Detect changes between old and new data
function detectRecordChanges(
  oldData: Record<string, any>,
  newData: Record<string, any>,
  fieldLabels: Record<string, string>
): FieldChange[] {
  const changes: FieldChange[] = [];
  
  for (const key of Object.keys(newData)) {
    const oldValue = oldData[key];
    const newValue = newData[key];
    
    const oldStr = oldValue !== undefined && oldValue !== null ? JSON.stringify(oldValue) : null;
    const newStr = newValue !== undefined && newValue !== null ? JSON.stringify(newValue) : null;
    
    if (oldStr !== newStr) {
      changes.push({
        fieldId: key,
        fieldLabel: fieldLabels[key] || key,
        oldValue: formatDisplayValue(oldValue),
        newValue: formatDisplayValue(newValue)
      });
    }
  }
  
  return changes;
}

// Simple expression evaluator for matching logic
function evaluateLogicExpression(expression: string, context: Record<string, boolean>): boolean {
  if (!expression || expression.trim() === '') {
    // Default: AND all conditions
    return Object.values(context).every(v => v);
  }

  try {
    // Tokenize
    const tokens = expression.toUpperCase()
      .replace(/\(/g, ' ( ')
      .replace(/\)/g, ' ) ')
      .split(/\s+/)
      .filter(t => t.length > 0);

    // Convert to postfix (Shunting Yard)
    const output: string[] = [];
    const operators: string[] = [];
    const precedence: Record<string, number> = { 'NOT': 3, 'AND': 2, 'OR': 1 };

    for (const token of tokens) {
      if (token === '(') {
        operators.push(token);
      } else if (token === ')') {
        while (operators.length > 0 && operators[operators.length - 1] !== '(') {
          output.push(operators.pop()!);
        }
        operators.pop(); // Remove '('
      } else if (token in precedence) {
        while (
          operators.length > 0 &&
          operators[operators.length - 1] !== '(' &&
          (precedence[operators[operators.length - 1]] || 0) >= precedence[token]
        ) {
          output.push(operators.pop()!);
        }
        operators.push(token);
      } else {
        output.push(token);
      }
    }
    while (operators.length > 0) {
      output.push(operators.pop()!);
    }

    // Evaluate postfix
    const stack: boolean[] = [];
    for (const token of output) {
      if (token === 'AND') {
        const b = stack.pop()!;
        const a = stack.pop()!;
        stack.push(a && b);
      } else if (token === 'OR') {
        const b = stack.pop()!;
        const a = stack.pop()!;
        stack.push(a || b);
      } else if (token === 'NOT') {
        const a = stack.pop()!;
        stack.push(!a);
      } else {
        // It's a condition ID
        const value = context[token] ?? context[token.toLowerCase()] ?? false;
        stack.push(value);
      }
    }

    return stack.length === 1 ? stack[0] : false;
  } catch (e) {
    console.error('Error evaluating logic expression:', e);
    // Fallback to AND logic
    return Object.values(context).every(v => v);
  }
}

// Evaluate a single source filter condition
interface FeedFilterEvaluation {
  context: FeedFilterContext;
  record: any;
  target?: any;
}

function evaluateSourceFilter(filter: SourceFilter, sourceData: Record<string, any>, evaluation?: FeedFilterEvaluation): boolean {
  if (isTypedFeedFilter(filter)) {
    if (!evaluation) return false;
    return evaluateTypedFeedFilter(filter, sourceData, evaluation.record, evaluation.context, evaluation.target);
  }
  const fieldValue = sourceData[filter.fieldId];
  const compareValue = filter.value;
  
  // Handle empty checks first
  if (filter.operator === 'is_empty') {
    return fieldValue === undefined || fieldValue === null || fieldValue === '' || 
           (Array.isArray(fieldValue) && fieldValue.length === 0);
  }
  if (filter.operator === 'is_not_empty') {
    return fieldValue !== undefined && fieldValue !== null && fieldValue !== '' &&
           (!Array.isArray(fieldValue) || fieldValue.length > 0);
  }
  
  // Boolean operators
  if (filter.operator === 'is_true') {
    return fieldValue === true || fieldValue === 'true' || fieldValue === '1' || fieldValue === 1;
  }
  if (filter.operator === 'is_false') {
    return fieldValue === false || fieldValue === 'false' || fieldValue === '0' || fieldValue === 0 ||
           fieldValue === undefined || fieldValue === null;
  }
  
  // Selection "in" and "not_in" operators - compare against comma-separated list
  if (filter.operator === 'in' || filter.operator === 'not_in') {
    const compareValues = compareValue.split(',').map(v => v.toLowerCase().trim());
    let matches = false;
    
    if (Array.isArray(fieldValue)) {
      // Multi-select field: check if any selected value is in the compare list
      matches = fieldValue.some(v => compareValues.includes(String(v).toLowerCase().trim()));
    } else {
      // Single value: check if it's in the compare list
      matches = compareValues.includes(String(fieldValue ?? '').toLowerCase().trim());
    }
    
    return filter.operator === 'in' ? matches : !matches;
  }
  
  // Date/time operators
  if (['before', 'after', 'on_or_before', 'on_or_after'].includes(filter.operator)) {
    const fieldDate = new Date(fieldValue);
    const compareDate = new Date(compareValue);
    
    if (isNaN(fieldDate.getTime()) || isNaN(compareDate.getTime())) {
      console.warn(`Date comparison failed: invalid date - field: ${fieldValue}, compare: ${compareValue}`);
      return false;
    }
    
    switch (filter.operator) {
      case 'before':
        return fieldDate < compareDate;
      case 'after':
        return fieldDate > compareDate;
      case 'on_or_before':
        return fieldDate <= compareDate;
      case 'on_or_after':
        return fieldDate >= compareDate;
    }
  }
  
  // Numeric operators
  if (['greater_than', 'less_than', 'greater_than_or_equal', 'less_than_or_equal'].includes(filter.operator)) {
    const numField = parseFloat(String(fieldValue ?? ''));
    const numCompare = parseFloat(compareValue);
    
    if (isNaN(numField) || isNaN(numCompare)) {
      console.warn(`Numeric comparison failed: invalid number - field: ${fieldValue}, compare: ${compareValue}`);
      return false;
    }
    
    switch (filter.operator) {
      case 'greater_than':
        return numField > numCompare;
      case 'less_than':
        return numField < numCompare;
      case 'greater_than_or_equal':
        return numField >= numCompare;
      case 'less_than_or_equal':
        return numField <= numCompare;
    }
  }
  
  // Text-based operators (string comparison)
  const fieldStr = String(fieldValue ?? '').toLowerCase().trim();
  const compareStr = compareValue.toLowerCase().trim();
  
  switch (filter.operator) {
    case 'equals':
      return fieldStr === compareStr;
    case 'not_equals':
      return fieldStr !== compareStr;
    case 'contains':
      return fieldStr.includes(compareStr);
    case 'not_contains':
      return !fieldStr.includes(compareStr);
    case 'starts_with':
      return fieldStr.startsWith(compareStr);
    case 'ends_with':
      return fieldStr.endsWith(compareStr);
    default:
      console.warn(`Unknown filter operator: ${filter.operator}`);
      return true;
  }
}

// Evaluate all source filters with logic expression
function passesSourceFilters(
  sourceData: Record<string, any>,
  filters: SourceFilter[],
  filterLogic: string,
  evaluation?: FeedFilterEvaluation,
): boolean {
  if (!filters || filters.length === 0) {
    return true; // No filters = pass all
  }
  
  const filterResults: Record<string, boolean> = {};
  
  filters.forEach((filter, idx) => {
    const filterId = filter.id || String(idx + 1);
    const result = evaluateSourceFilter(filter, sourceData, evaluation);
    console.log(`🔍 Filter ${filterId}: ${filter.fieldId} ${filter.operator} "${filter.value}" = ${result}`);
    filterResults[filterId] = result;
  });
  
  const finalResult = evaluateLogicExpression(filterLogic || '', filterResults);
  console.log(`📐 Filter logic evaluation (${filterLogic || 'default AND'}): ${JSON.stringify(filterResults)} = ${finalResult}`);
  return finalResult;
}

// Process nested cross-reference mappings - create/update records in linked forms
async function processNestedCrossRefMappings(
  supabase: any,
  nestedMappings: NestedCrossRefMapping[],
  sourceData: Record<string, any>,
  targetRecordId: string,
  feedCreatedBy: string,
  runLog: { type: string; message: string; timestamp: string }[],
  chainDepth: number = 0,
  maxChainDepth: number = 10
): Promise<{ nestedCreated: number; nestedUpdated: number; nestedErrors: number }> {
  const result = { nestedCreated: 0, nestedUpdated: 0, nestedErrors: 0 };

  if (!nestedMappings || nestedMappings.length === 0) {
    return result;
  }

  // Prevent infinite recursion
  if (chainDepth >= maxChainDepth) {
    console.warn(`⚠️ Max chain depth (${maxChainDepth}) reached, stopping nested processing`);
    runLog.push({ type: 'warning', message: `Max chain depth (${maxChainDepth}) reached`, timestamp: new Date().toISOString() });
    return result;
  }

  const depthPrefix = chainDepth > 0 ? `${'  '.repeat(chainDepth)}[L${chainDepth + 1}] ` : '';
  console.log(`${depthPrefix}🔗 Processing ${nestedMappings.length} nested cross-reference mappings at depth ${chainDepth}`);

  for (const nestedMapping of nestedMappings) {
    try {
      const { linkedFormId, fieldMappings, linkToTarget, operation, targetCrossRefFieldId } = nestedMapping;

      if (!linkedFormId || !fieldMappings || fieldMappings.length === 0) {
        console.log(`⚠️ Skipping nested mapping - missing linkedFormId or fieldMappings`);
        continue;
      }

      // Build the data for the linked form record
      const linkedFormData: Record<string, any> = {};
      for (const fm of fieldMappings) {
        const sourceValue = sourceData[fm.sourceFieldId];
        if (sourceValue !== undefined && sourceValue !== null) {
          linkedFormData[fm.linkedFieldId] = sourceValue;
        }
      }

      console.log(`📝 Nested mapping for form ${linkedFormId}:`, linkedFormData);

      let linkedRecordId: string | null = null;

      if (operation === 'skip') {
        // Skip operation - don't create/update at this level, but find existing record for chain processing
        console.log(`${depthPrefix}⏭️ Skip operation - passing through to chain mappings only`);
        runLog.push({ type: 'info', message: `Skipping ${nestedMapping.linkedFormName || linkedFormId} level - processing chain only`, timestamp: new Date().toISOString() });
        
        // Try to find existing linked record to use as target for chain mappings
        if (linkToTarget && targetCrossRefFieldId) {
          const { data: targetRecord } = await supabase
            .from('form_submissions')
            .select('submission_data')
            .eq('id', targetRecordId)
            .single();
          
          if (targetRecord) {
            const targetData = targetRecord.submission_data as Record<string, any>;
            const crossRefValue = targetData[targetCrossRefFieldId];
            
            if (Array.isArray(crossRefValue) && crossRefValue.length > 0) {
              linkedRecordId = crossRefValue[0]?.id || crossRefValue[0];
            } else if (crossRefValue && typeof crossRefValue === 'object') {
              linkedRecordId = crossRefValue.id || null;
            } else if (typeof crossRefValue === 'string') {
              linkedRecordId = crossRefValue;
            }
          }
        }
        
        // If no existing record found and there are chain mappings, we can't proceed with chain
        if (!linkedRecordId && nestedMapping.chainMappings && nestedMapping.chainMappings.length > 0) {
          console.warn(`${depthPrefix}⚠️ No existing record found to pass through for chain mappings`);
          runLog.push({ type: 'warning', message: `No existing record at ${nestedMapping.linkedFormName || linkedFormId} to chain through`, timestamp: new Date().toISOString() });
        }
        
        // Don't continue to create/update logic - just proceed to chain processing below
      } else if (operation === 'create') {
        // Always create a new record
        const { data: createdRecord, error: createError } = await supabase
          .from('form_submissions')
          .insert({
            form_id: linkedFormId,
            submission_data: linkedFormData,
            approval_status: 'pending'
          })
          .select('id')
          .single();

        if (createError) {
          console.error(`❌ Failed to create nested record:`, createError);
          result.nestedErrors++;
          runLog.push({ type: 'error', message: `Failed to create nested record in linked form: ${createError.message}`, timestamp: new Date().toISOString() });
          continue;
        }

        linkedRecordId = createdRecord.id;
        result.nestedCreated++;
        runLog.push({ type: 'success', message: `Created nested record in linked form ${linkedFormId}`, timestamp: new Date().toISOString() });
      } else if (operation === 'update' || operation === 'create_or_update') {
        // For update operations, find existing records in the linked form
        // If linkToTarget is enabled, look for records already linked to the target
        let existingRecordId: string | null = null;
        
        // Try to find existing linked record through the target's cross-reference field
        if (linkToTarget && targetCrossRefFieldId) {
          const { data: targetRecord } = await supabase
            .from('form_submissions')
            .select('submission_data')
            .eq('id', targetRecordId)
            .single();
          
          if (targetRecord) {
            const targetData = targetRecord.submission_data as Record<string, any>;
            const crossRefValue = targetData[targetCrossRefFieldId];
            
            // Get the first linked record ID
            if (Array.isArray(crossRefValue) && crossRefValue.length > 0) {
              existingRecordId = crossRefValue[0]?.id || crossRefValue[0];
            } else if (crossRefValue && typeof crossRefValue === 'object') {
              existingRecordId = crossRefValue.id || null;
            } else if (typeof crossRefValue === 'string') {
              existingRecordId = crossRefValue;
            }
          }
        }
        
        // If we have matching rules in the nested mapping, use them to find a record
        const matchingRules = nestedMapping.matchingRules || [];
        if (!existingRecordId && matchingRules.length > 0) {
          // Build query based on matching rules
          let query = supabase
            .from('form_submissions')
            .select('id, submission_data')
            .eq('form_id', linkedFormId);
          
          // We can't directly filter on JSONB in a loop, so fetch and filter
          const { data: candidates } = await query;
          
          if (candidates && candidates.length > 0) {
            // Find matching record
            for (const candidate of candidates) {
              const candidateData = candidate.submission_data as Record<string, any>;
              let matches = true;
              
              for (const rule of matchingRules) {
                const sourceValue = sourceData[rule.sourceFieldId];
                const targetValue = candidateData[rule.targetFieldId];
                
                if (String(sourceValue) !== String(targetValue)) {
                  matches = false;
                  break;
                }
              }
              
              if (matches) {
                existingRecordId = candidate.id;
                break;
              }
            }
          }
        }
        
        if (existingRecordId) {
          // Update existing record
          const { data: existingRecord } = await supabase
            .from('form_submissions')
            .select('submission_data')
            .eq('id', existingRecordId)
            .single();
          
          const existingData = (existingRecord?.submission_data as Record<string, any>) || {};
          const updatedLinkedData = { ...existingData, ...linkedFormData };
          
          const { error: updateError } = await supabase
            .from('form_submissions')
            .update({ submission_data: updatedLinkedData })
            .eq('id', existingRecordId);
          
          if (updateError) {
            console.error(`❌ Failed to update nested record:`, updateError);
            result.nestedErrors++;
            runLog.push({ type: 'error', message: `Failed to update nested record: ${updateError.message}`, timestamp: new Date().toISOString() });
            continue;
          }
          
          linkedRecordId = existingRecordId;
          result.nestedUpdated = (result.nestedUpdated || 0) + 1;
          runLog.push({ type: 'success', message: `Updated nested record in ${nestedMapping.linkedFormName || linkedFormId}`, timestamp: new Date().toISOString() });
          console.log(`✅ Updated nested record ${existingRecordId}`);
        } else if (operation === 'create_or_update') {
          // No existing record found, create new one
          const { data: createdRecord, error: createError } = await supabase
            .from('form_submissions')
            .insert({
              form_id: linkedFormId,
              submission_data: linkedFormData,
              approval_status: 'pending'
            })
            .select('id')
            .single();

          if (createError) {
            console.error(`❌ Failed to create nested record:`, createError);
            result.nestedErrors++;
            runLog.push({ type: 'error', message: `Failed to create nested record: ${createError.message}`, timestamp: new Date().toISOString() });
            continue;
          }

          linkedRecordId = createdRecord.id;
          result.nestedCreated++;
          runLog.push({ type: 'success', message: `Created nested record in ${nestedMapping.linkedFormName || linkedFormId} (no existing found)`, timestamp: new Date().toISOString() });
          console.log(`✅ Created nested record ${createdRecord.id} (create_or_update, no match)`);
        } else {
          // operation === 'update' but no existing record found
          console.log(`⚠️ No existing nested record found to update in ${linkedFormId}`);
          runLog.push({ type: 'info', message: `No existing nested record found to update in ${nestedMapping.linkedFormName || linkedFormId}`, timestamp: new Date().toISOString() });
          continue;
        }
      }

      // Link the created/updated record to the target record if enabled
      if (linkToTarget && linkedRecordId && targetCrossRefFieldId) {
        console.log(`🔗 Linking nested record ${linkedRecordId} to target via field ${targetCrossRefFieldId}`);

        // Get current target record data
        const { data: targetRecord, error: fetchError } = await supabase
          .from('form_submissions')
          .select('submission_data')
          .eq('id', targetRecordId)
          .single();

        if (fetchError) {
          console.error(`❌ Failed to fetch target record for linking:`, fetchError);
          continue;
        }

        const currentData = (targetRecord?.submission_data as Record<string, any>) || {};
        const currentCrossRefValue = currentData[targetCrossRefFieldId];

        // Append the new linked record ID to the cross-reference field
        let newCrossRefValue: any[];
        if (Array.isArray(currentCrossRefValue)) {
          newCrossRefValue = [...currentCrossRefValue, { id: linkedRecordId }];
        } else if (currentCrossRefValue && typeof currentCrossRefValue === 'object') {
          newCrossRefValue = [currentCrossRefValue, { id: linkedRecordId }];
        } else if (currentCrossRefValue) {
          newCrossRefValue = [{ id: currentCrossRefValue }, { id: linkedRecordId }];
        } else {
          newCrossRefValue = [{ id: linkedRecordId }];
        }

        // Update the target record with the linked reference
        const { error: linkError } = await supabase
          .from('form_submissions')
          .update({
            submission_data: {
              ...currentData,
              [targetCrossRefFieldId]: newCrossRefValue
            }
          })
          .eq('id', targetRecordId);

        if (linkError) {
          console.error(`❌ Failed to link nested record to target:`, linkError);
          runLog.push({ type: 'error', message: `Failed to link nested record to target: ${linkError.message}`, timestamp: new Date().toISOString() });
        } else {
          console.log(`✅ Successfully linked nested record to target`);
          runLog.push({ type: 'success', message: `Linked nested record to target via ${nestedMapping.targetCrossRefFieldName || targetCrossRefFieldId}`, timestamp: new Date().toISOString() });
        }
      }

      // Process chain mappings recursively if this nested record was successfully created/updated
      if (linkedRecordId && nestedMapping.chainMappings && nestedMapping.chainMappings.length > 0) {
        console.log(`${depthPrefix}🔗 Processing ${nestedMapping.chainMappings.length} chain mappings at depth ${chainDepth + 1}`);
        runLog.push({ 
          type: 'info', 
          message: `Processing chain level ${chainDepth + 2} with ${nestedMapping.chainMappings.length} mapping(s)`, 
          timestamp: new Date().toISOString() 
        });

        const chainResult = await processNestedCrossRefMappings(
          supabase,
          nestedMapping.chainMappings,
          sourceData, // Pass the original source data to chain levels
          linkedRecordId, // The record we just created/updated becomes the target for chain mappings
          feedCreatedBy,
          runLog,
          chainDepth + 1,
          maxChainDepth
        );

        // Aggregate chain results
        result.nestedCreated += chainResult.nestedCreated;
        result.nestedUpdated += chainResult.nestedUpdated;
        result.nestedErrors += chainResult.nestedErrors;
      }
    } catch (nestedError) {
      console.error(`❌ Error processing nested mapping:`, nestedError);
      result.nestedErrors++;
      runLog.push({ type: 'error', message: `Nested mapping error: ${String(nestedError)}`, timestamp: new Date().toISOString() });
    }
  }

  return result;
}

// Find the matching linked record based on crossRefMatchType
function findMatchingLinkedRecord(
  crossRefValue: any,
  crossRefCache: Record<string, Record<string, any>>,
  mapping: FieldMapping,
  sourceData: Record<string, any>
): string | null {
  if (!crossRefValue) return null;
  
  // Get all linked record IDs
  const linkedIds: string[] = [];
  
  if (Array.isArray(crossRefValue)) {
    for (const item of crossRefValue) {
      let id: string | null = null;
      if (typeof item === 'object' && item !== null) {
        id = item.id || item.submission_ref_id || String(item);
      } else {
        id = String(item);
      }
      if (id && crossRefCache[id]) {
        linkedIds.push(id);
      }
    }
  } else if (typeof crossRefValue === 'object' && crossRefValue !== null) {
    const id = crossRefValue.id || crossRefValue.submission_ref_id || String(crossRefValue);
    if (id && crossRefCache[id]) {
      linkedIds.push(id);
    }
  } else {
    const id = String(crossRefValue);
    if (id && crossRefCache[id]) {
      linkedIds.push(id);
    }
  }
  
  if (linkedIds.length === 0) return null;
  
  const matchType = mapping.crossRefMatchType || 'first';
  
  // First record - just use the first one
  if (matchType === 'first') {
    console.log(`🔗 Using first linked record: ${linkedIds[0]}`);
    return linkedIds[0];
  }
  
  // Need a match field to proceed with matching
  if (!mapping.crossRefMatchFieldId) {
    console.log(`⚠️ No match field configured, falling back to first record: ${linkedIds[0]}`);
    return linkedIds[0];
  }
  
  // Static value matching - find record where linkedRecord[matchFieldId] === matchValue
  if (matchType === 'static_value' && mapping.crossRefMatchValue !== undefined) {
    const targetValue = String(mapping.crossRefMatchValue).toLowerCase().trim();
    
    for (const id of linkedIds) {
      const linkedData = crossRefCache[id];
      const fieldValue = String(linkedData[mapping.crossRefMatchFieldId] ?? '').toLowerCase().trim();
      
      if (fieldValue === targetValue) {
        console.log(`🔗 Found matching linked record by static value: ${id} (${mapping.crossRefMatchFieldId} = "${targetValue}")`);
        return id;
      }
    }
    
    console.log(`⚠️ No linked record matched static value "${targetValue}" for field ${mapping.crossRefMatchFieldId}, falling back to first`);
    return linkedIds[0];
  }
  
  // Source field comparison - find record where linkedRecord[matchFieldId] === sourceRecord[sourceFieldId]
  if (matchType === 'source_field' && mapping.crossRefMatchSourceFieldId) {
    const sourceValue = String(sourceData[mapping.crossRefMatchSourceFieldId] ?? '').toLowerCase().trim();
    
    for (const id of linkedIds) {
      const linkedData = crossRefCache[id];
      const fieldValue = String(linkedData[mapping.crossRefMatchFieldId] ?? '').toLowerCase().trim();
      
      if (fieldValue === sourceValue) {
        console.log(`🔗 Found matching linked record by source field: ${id} (${mapping.crossRefMatchFieldId} = "${sourceValue}" from source.${mapping.crossRefMatchSourceFieldId})`);
        return id;
      }
    }
    
    console.log(`⚠️ No linked record matched source field value "${sourceValue}" for field ${mapping.crossRefMatchFieldId}, falling back to first`);
    return linkedIds[0];
  }
  
  // Fallback
  console.log(`⚠️ Unknown match type "${matchType}", falling back to first record: ${linkedIds[0]}`);
  return linkedIds[0];
}

// ===== External source loaders =====

function parseCSVText(content: string, hasHeader: boolean = true): any[] {
  const lines = content.split(/\r?\n/).filter(l => l.trim());
  if (lines.length === 0) return [];
  const parseLine = (line: string): string[] => {
    const out: string[] = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') q = !q;
      else if (c === ',' && !q) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    return out;
  };
  const headers = hasHeader ? parseLine(lines[0]) : parseLine(lines[0]).map((_, i) => `column_${i + 1}`);
  const dataLines = hasHeader ? lines.slice(1) : lines;
  return dataLines.map(line => {
    const values = parseLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => { obj[h] = values[i] || ''; });
    return obj;
  });
}

function navigateJsonPath(data: any, path: string): any[] {
  if (!path || path === '$' || path === '$.') return Array.isArray(data) ? data : [data];
  const parts = path.replace(/^\$\.?/, '').split(/\.|\[|\]/).filter(Boolean);
  let current = data;
  for (const part of parts) {
    if (current === null || current === undefined) return [];
    if (part === '*') { if (Array.isArray(current)) return current; continue; }
    current = current[part];
  }
  return Array.isArray(current) ? current : [current];
}

async function loadExternalRecords(
  sourceType: string,
  externalConfig: any,
  supabase: any
): Promise<Array<{ id: string; submission_data: Record<string, any>; submission_ref_id: string | null }>> {
  if (sourceType === 'http_api') {
    const cfg = externalConfig.httpApi;
    if (!cfg?.url) throw new Error('HTTP API URL is not configured');
    const headers: Record<string, string> = { Accept: 'application/json', ...(cfg.headers || {}) };
    if (cfg.authType === 'bearer' && cfg.authConfig?.token) headers['Authorization'] = `Bearer ${cfg.authConfig.token}`;
    else if (cfg.authType === 'basic' && cfg.authConfig?.username) headers['Authorization'] = `Basic ${btoa(`${cfg.authConfig.username}:${cfg.authConfig.password || ''}`)}`;
    else if (cfg.authType === 'api_key' && cfg.authConfig?.apiKeyHeader && cfg.authConfig?.apiKeyValue) headers[cfg.authConfig.apiKeyHeader] = cfg.authConfig.apiKeyValue;
    const opts: RequestInit = { method: cfg.method || 'GET', headers };
    if ((cfg.method || 'GET') === 'POST' && cfg.body) { opts.body = cfg.body; headers['Content-Type'] = 'application/json'; }
    const res = await fetch(cfg.url, opts);
    if (!res.ok) throw new Error(`HTTP API ${res.status}: ${await res.text()}`);
    const data = await res.json();
    const records = navigateJsonPath(data, cfg.responsePath || '$');
    return records.map((r: any, idx: number) => ({
      id: `ext_${idx}`,
      submission_data: r && typeof r === 'object' ? r : { value: r },
      submission_ref_id: null,
    }));
  }

  if (sourceType === 'csv' || sourceType === 'excel' || sourceType === 'file_url') {
    const cfg = externalConfig.file;
    if (!cfg) throw new Error('File source is not configured');
    let blob: Blob;
    if (cfg.sourceMode === 'url' && cfg.fileUrl) {
      const r = await fetch(cfg.fileUrl);
      if (!r.ok) throw new Error(`Failed to fetch file: ${r.status} ${r.statusText}`);
      blob = await r.blob();
    } else if (cfg.sourceMode === 'upload' && cfg.uploadedFilePath) {
      const { data, error } = await supabase.storage.from('data-feed-files').download(cfg.uploadedFilePath);
      if (error) throw new Error(`Failed to read uploaded file: ${error.message}`);
      blob = data;
    } else {
      throw new Error('File source not configured (no upload or URL)');
    }
    let records: any[] = [];
    if (cfg.fileType === 'excel') {
      const buf = await blob.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
      const sheet = cfg.sheetName && wb.SheetNames.includes(cfg.sheetName) ? cfg.sheetName : wb.SheetNames[0];
      if (!sheet) throw new Error('Excel file has no sheets');
      records = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { defval: '', raw: false });
    } else if (cfg.fileType === 'json') {
      const t = await blob.text();
      const d = JSON.parse(t);
      records = Array.isArray(d) ? d : [d];
    } else {
      const t = await blob.text();
      if (!t.trim()) throw new Error('CSV file is empty');
      records = parseCSVText(t, cfg.hasHeader !== false);
      if (records.length === 0) throw new Error('CSV has no data rows — cannot run feed');
    }
    return records.map((r: any, idx: number) => ({
      id: `ext_${idx}`,
      submission_data: r && typeof r === 'object' ? r : { value: r },
      submission_ref_id: null,
    }));
  }

  if (sourceType === 'database') {
    const cfg = externalConfig.database;
    if (!cfg?.connectionString) throw new Error('Database connection string is required');
    if (!cfg.query) throw new Error('Database SQL query is required');
    if (cfg.type && cfg.type !== 'postgresql') {
      throw new Error(`Database type "${cfg.type}" is not supported yet. Only PostgreSQL is supported.`);
    }
    const trimmed = String(cfg.query).trim().replace(/;+\s*$/, '');
    if (!/^select\s/i.test(trimmed) && !/^with\s/i.test(trimmed)) {
      throw new Error('Only SELECT (or WITH ... SELECT) queries are allowed for database sources');
    }
    const client = new PgClient(cfg.connectionString);
    let rows: any[] = [];
    try {
      await client.connect();
      const result = await client.queryObject(trimmed);
      rows = result.rows as any[];
    } catch (e) {
      throw new Error(`Database query failed: ${(e as Error).message || String(e)}`);
    } finally {
      try { await client.end(); } catch { /* ignore */ }
    }
    return rows.map((r: any, idx: number) => ({
      id: `db_${idx}`,
      submission_data: r && typeof r === 'object' ? r : { value: r },
      submission_ref_id: null,
    }));
  }

  if (sourceType === 'ftp') {
    const cfg = externalConfig.ftp;
    if (!cfg) throw new Error('FTP source is not configured');
    if (cfg.protocol === 'sftp') throw new Error('SFTP is not supported in this environment. Use plain FTP or Cloud Storage.');
    if (!cfg.host || !cfg.username || !cfg.remotePath) throw new Error('FTP host, username, and remote path are required');
    const client = new FtpClient(15000);
    (client as any).ftp.verbose = false;
    let buffer: Uint8Array;
    try {
      await client.access({ host: cfg.host, port: cfg.port || 21, user: cfg.username, password: cfg.password || '', secure: false });
      const chunks: Uint8Array[] = [];
      const { Writable } = await import('node:stream');
      const writable = new Writable({
        write(chunk: any, _enc: string, cb: (e?: Error) => void) {
          chunks.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
          cb();
        },
      });
      await client.downloadTo(writable as any, cfg.remotePath);
      const total = chunks.reduce((n, c) => n + c.byteLength, 0);
      buffer = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { buffer.set(c, off); off += c.byteLength; }
    } catch (e) {
      throw new Error(`FTP download failed: ${(e as Error).message || String(e)}`);
    } finally {
      try { client.close(); } catch { /* ignore */ }
    }
    let records: any[] = [];
    const hasHeader = cfg.hasHeader !== false;
    if (cfg.fileType === 'excel') {
      const wb = XLSX.read(buffer, { type: 'array' });
      const sheet = wb.SheetNames[0];
      if (!sheet) throw new Error('Excel file has no sheets');
      records = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { defval: '', raw: false });
    } else if (cfg.fileType === 'json') {
      const d = JSON.parse(new TextDecoder().decode(buffer));
      records = Array.isArray(d) ? d : [d];
    } else {
      const t = new TextDecoder().decode(buffer);
      if (!t.trim()) throw new Error('FTP file is empty');
      records = parseCSVText(t, hasHeader);
    }
    return records.map((r: any, idx: number) => ({
      id: `ftp_${idx}`,
      submission_data: r && typeof r === 'object' ? r : { value: r },
      submission_ref_id: null,
    }));
  }

  if (sourceType === 'cloud_storage') {
    const cfg = externalConfig.cloudStorage;
    if (!cfg) throw new Error('Cloud storage source is not configured');
    let url: string;
    if (cfg.provider === 's3') {
      url = `https://${cfg.bucketName}.s3.${cfg.region || 'us-east-1'}.amazonaws.com/${cfg.objectPath}`;
    } else if (cfg.provider === 'gcs') {
      url = `https://storage.googleapis.com/${cfg.bucketName}/${cfg.objectPath}`;
    } else if (cfg.provider === 'azure_blob') {
      if (!cfg.connectionString) throw new Error('Azure connection string is required');
      const m = cfg.connectionString.match(/AccountName=([^;]+)/);
      if (!m) throw new Error('Invalid Azure connection string');
      url = `https://${m[1]}.blob.core.windows.net/${cfg.bucketName}/${cfg.objectPath}`;
    } else {
      throw new Error(`Unsupported cloud provider: ${cfg.provider}`);
    }
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Cloud storage ${r.status}: object must be publicly readable or fetched via signed URL`);
    let records: any[] = [];
    if (cfg.fileType === 'excel') {
      const buf = await r.arrayBuffer();
      const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
      const sheet = wb.SheetNames[0];
      if (!sheet) throw new Error('Excel file has no sheets');
      records = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { defval: '', raw: false });
    } else if (cfg.fileType === 'json') {
      const d = await r.json();
      records = Array.isArray(d) ? d : [d];
    } else {
      const t = await r.text();
      if (!t.trim()) throw new Error('Cloud storage file is empty');
      records = parseCSVText(t, cfg.hasHeader !== false);
    }
    return records.map((rec: any, idx: number) => ({
      id: `cloud_${idx}`,
      submission_data: rec && typeof rec === 'object' ? rec : { value: rec },
      submission_ref_id: null,
    }));
  }

  if (sourceType === 'webhook') {
    throw new Error('Webhook sources are push-based and cannot be executed on demand. Data arrives via the webhook endpoint and is processed automatically.');
  }

  if (sourceType === 'google_sheets') {
    const cfg = externalConfig.googleSheets;
    if (!cfg?.spreadsheetId || !cfg.apiKey) throw new Error('Google Sheets requires spreadsheetId and apiKey');
    const range = cfg.sheetName ? `'${cfg.sheetName}'!${cfg.range || 'A:Z'}` : (cfg.range || 'A:Z');
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheetId}/values/${encodeURIComponent(range)}?key=${cfg.apiKey}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Google Sheets ${r.status}: ${await r.text()}`);
    const data = await r.json();
    const values: any[][] = data.values || [];
    if (values.length === 0) return [];
    const hasHeader = cfg.hasHeader !== false;
    const headers = hasHeader ? values[0].map((h: any) => String(h).trim()) : values[0].map((_: any, i: number) => `column_${i + 1}`);
    const rows = hasHeader ? values.slice(1) : values;
    return rows.map((row, idx) => {
      const obj: Record<string, any> = {};
      headers.forEach((h: string, i: number) => { obj[h] = row[i] !== undefined ? row[i] : ''; });
      return { id: `ext_${idx}`, submission_data: obj, submission_ref_id: null };
    });
  }

  throw new Error(`Source type "${sourceType}" is not yet supported for execution. Configure CSV, Excel, HTTP API, or Google Sheets, or use a Form source.`);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const { feedId, triggeredBy = 'manual' } = await req.json();
    if (!feedId) {
      return new Response(
        JSON.stringify({ error: 'feedId is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`📊 Starting data feed execution: ${feedId}`);

    // Fetch the data feed configuration
    const { data: feed, error: feedError } = await supabase
      .from('data_feeds')
      .select('*')
      .eq('id', feedId)
      .single();

    if (feedError || !feed) {
      console.error('❌ Feed not found:', feedError);
      return new Response(
        JSON.stringify({ error: 'Data feed not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Create a run record
    const { data: runRecord, error: runError } = await supabase
      .from('data_feed_runs')
      .insert({
        data_feed_id: feedId,
        status: 'running',
        triggered_by: triggeredBy
      })
      .select()
      .single();

    if (runError) {
      console.error('❌ Failed to create run record:', runError);
      return new Response(
        JSON.stringify({ error: 'Failed to create run record' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const runId = runRecord.id;
    const runLog: any[] = [];
    const stats: RunStats = {
      recordsProcessed: 0,
      recordsUpdated: 0,
      recordsCreated: 0,
      recordsDeleted: 0,
      recordsSkipped: 0,
      recordsFiltered: 0,
      errors: 0
    };

    try {
       // Determine source type and load records accordingly
       const feedAny = feed as any;
       const sourceType: string = feedAny.source_type || 'form';
       let externalRecords: Array<{ id: string; submission_data: Record<string, any>; submission_ref_id: string | null }> | null = null;

       if (sourceType !== 'form') {
         // Resolve external config (shared connection or inline)
         let externalConfig: any = feedAny.external_source_config || {};
         if (feedAny.data_source_connection_id) {
           const { data: conn, error: connErr } = await supabase
             .from('data_source_connections')
             .select('*')
             .eq('id', feedAny.data_source_connection_id)
             .single();
           if (connErr || !conn) throw new Error(`Shared connection not found: ${connErr?.message || feedAny.data_source_connection_id}`);
           if (conn.connection_type === 'http_api') {
             externalConfig = { httpApi: { url: conn.http_url, method: conn.http_method || 'GET', headers: conn.http_headers, authType: conn.http_auth_type, authConfig: conn.http_auth_config, responsePath: conn.http_response_path } };
           } else if (conn.connection_type === 'file_url') {
             externalConfig = { file: { sourceMode: 'url', fileUrl: conn.file_url, fileType: conn.file_type || 'csv', sheetName: conn.file_sheet_name, hasHeader: true } };
           } else if (conn.connection_type === 'database') {
             externalConfig = { database: { type: conn.db_type || 'postgresql', connectionString: conn.db_connection_string, query: conn.db_query } };
           }
         }
         try {
           externalRecords = await loadExternalRecords(sourceType, externalConfig, supabase);
         } catch (loadErr) {
           throw new Error(`Failed to load source data (${sourceType}): ${(loadErr as Error).message}`);
         }
         console.log(`📥 Loaded ${externalRecords.length} external records (${sourceType})`);
         runLog.push({ type: 'info', message: `Loaded ${externalRecords.length} records from ${sourceType}`, timestamp: new Date().toISOString() });
         if (externalRecords.length === 0) {
           throw new Error('External source returned no records — aborting feed run');
         }
       }

       // OPTIMIZATION: Get total count first, then process in batches (form sources only)
       let totalSourceRecords = 0;
       if (sourceType === 'form') {
         const { count: sourceCount, error: countError } = await supabase
           .from('form_submissions')
           .select('id', { count: 'exact', head: true })
           .eq('form_id', feed.source_form_id);
         if (countError) {
           throw new Error(`Failed to count source submissions: ${countError.message}`);
         }
         totalSourceRecords = sourceCount || 0;
         console.log(`📥 Total source submissions to process: ${totalSourceRecords}`);
         runLog.push({ type: 'info', message: `Total source submissions: ${totalSourceRecords}`, timestamp: new Date().toISOString() });
       } else {
         totalSourceRecords = externalRecords!.length;
       }
 
       let edgeFilterActorId: string | undefined;
       if ([...(feed.source_filters || []), ...(feed.conditional_delete_filters || [])].some(isTypedFeedFilter)) {
           const filterAuthHeader = req.headers.get('authorization') || '';
           const filterToken = filterAuthHeader.replace(/^Bearer\s+/i, '');
           if (filterToken && filterToken !== supabaseServiceKey) {
             try {
               const { data } = await supabase.auth.getUser(filterToken);
               edgeFilterActorId = data?.user?.id || undefined;
             } catch {
               // Scheduled and service calls use the feed creator.
             }
           }
       
       }
       const feedFilterContext = await loadFeedFilterContext(supabase, feed, edgeFilterActorId);

       // OPTIMIZATION: Build target index for O(1) lookups instead of O(N) filtering
       // Fetch target submissions in batches and build index
       const targetIndex = new Map<string, any>();
       const targetByRefId = new Map<string, any>();
       let targetOffset = 0;
       let totalTargetRecords = 0;
 
       while (true) {
         const { data: targetBatch, error: targetError } = await supabase
           .from('form_submissions')
           .select(feedFilterContext ? 'id, submission_data, submission_ref_id, submitted_at, submitted_by, approval_status' : 'id, submission_data, submission_ref_id')
           .eq('form_id', feed.target_form_id)
           .range(targetOffset, targetOffset + TARGET_BATCH_SIZE - 1);
 
         if (targetError) {
           throw new Error(`Failed to fetch target submissions: ${targetError.message}`);
         }
 
         if (!targetBatch || targetBatch.length === 0) break;
 
         for (const target of targetBatch) {
           targetIndex.set(target.id, target);
           if (target.submission_ref_id) {
             targetByRefId.set(target.submission_ref_id, target);
           }
         }
 
         totalTargetRecords += targetBatch.length;
         targetOffset += TARGET_BATCH_SIZE;
 
         if (targetBatch.length < TARGET_BATCH_SIZE) break;
       }
 
       console.log(`📤 Indexed ${totalTargetRecords} target submissions`);
       runLog.push({ type: 'info', message: `Indexed ${totalTargetRecords} target submissions`, timestamp: new Date().toISOString() });
 
       // Convert to array for matching operations that need iteration
       const targetSubmissions = Array.from(targetIndex.values());

      const fieldMappings = (feed.field_mappings || []) as FieldMapping[];
      const matchingRules = (feed.matching_rules || []) as MatchingRule[];
      const matchingLogic = feed.matching_logic as string | undefined;
      const sourceFilters = (feed.source_filters || []) as SourceFilter[];
      const sourceFilterLogic = feed.source_filter_logic as string | undefined;
      const globalSourceDateFormat: string = (feed as any).source_date_format || 'auto';

      // Load target field metadata (type + options) for value coercion
      // Supports multi-select / dropdown / radio / checkbox matching by VALUE or LABEL
      const targetFieldMeta: Record<string, { type: string; options: Array<{ value: string; label: string }>; isMulti: boolean }> = {};
      {
        const targetFieldIds = Array.from(new Set(fieldMappings.map(m => m.targetFieldId).filter(Boolean)));
        if (targetFieldIds.length > 0) {
          const { data: tgtFields } = await supabase
            .from('form_fields')
            .select('id, field_type, options, custom_config')
            .in('id', targetFieldIds);
          if (tgtFields) {
            for (const f of tgtFields as any[]) {
              const rawOptions =
                (Array.isArray(f.options) && f.options) ||
                (Array.isArray(f?.custom_config?.options) && f.custom_config.options) ||
                [];
              const options = rawOptions.map((o: any) =>
                typeof o === 'string'
                  ? { value: o, label: o }
                  : { value: String(o?.value ?? o?.label ?? ''), label: String(o?.label ?? o?.value ?? '') }
              );
              const type = String(f.field_type || '');
              targetFieldMeta[f.id] = {
                type,
                options,
                isMulti: type === 'multi-select' || type === 'checkbox',
              };
            }
          }
        }
      }

      // Coerce a source value into the shape/values the target field expects.
      // For selection fields, matches each incoming token against option.value OR option.label
      // (case-insensitive, trimmed). Unmatched tokens are dropped silently.
      const MONTHS: Record<string, number> = {
        jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
        jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
      };
      const pad2 = (n: number) => String(n).padStart(2, '0');
      const toIsoDate = (y: number, m: number, d: number): string | null => {
        if (!y || !m || !d) return null;
        if (m < 1 || m > 12 || d < 1 || d > 31) return null;
        const dt = new Date(Date.UTC(y, m - 1, d));
        if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
        return `${y}-${pad2(m)}-${pad2(d)}`;
      };
      const parseDateWithFormat = (raw: any, fmt: string): string | null => {
        if (raw === null || raw === undefined || raw === '') return null;
        const s = String(raw).trim();
        // Pull out optional time HH:MM[:SS] from the tail for ISO output
        let timePart = '';
        const timeMatch = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
        if (timeMatch && fmt !== 'YYYY-MM-DD') {
          timePart = `T${pad2(+timeMatch[1])}:${timeMatch[2]}:${timeMatch[3] || '00'}`;
        }
        const datePart = s.split(/[T\s]/)[0];

        const splitNums = (sep: RegExp) => datePart.split(sep).map(p => parseInt(p, 10));

        switch (fmt) {
          case 'YYYY-MM-DD': {
            const m = datePart.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
            if (!m) return null;
            return toIsoDate(+m[1], +m[2], +m[3]);
          }
          case 'DD/MM/YYYY': {
            const [d, mo, y] = splitNums(/[/]/);
            return toIsoDate(y, mo, d);
          }
          case 'MM/DD/YYYY': {
            const [mo, d, y] = splitNums(/[/]/);
            return toIsoDate(y, mo, d);
          }
          case 'DD-MM-YYYY': {
            const [d, mo, y] = splitNums(/-/);
            return toIsoDate(y, mo, d);
          }
          case 'DD.MM.YYYY': {
            const [d, mo, y] = splitNums(/\./);
            return toIsoDate(y, mo, d);
          }
          case 'DD MMM YYYY': {
            const m = datePart.match(/^(\d{1,2})[\s\-]+([A-Za-z]+)[\s\-]+(\d{4})$/);
            if (!m) return null;
            const mo = MONTHS[m[2].toLowerCase()];
            return toIsoDate(+m[3], mo, +m[1]);
          }
          case 'MMM DD YYYY': {
            const m = datePart.match(/^([A-Za-z]+)[\s\-]+(\d{1,2})[,\s\-]+(\d{4})$/);
            if (!m) return null;
            const mo = MONTHS[m[1].toLowerCase()];
            return toIsoDate(+m[3], mo, +m[2]);
          }
          case 'excel_serial': {
            const n = parseFloat(s);
            if (!isFinite(n)) return null;
            // Excel epoch (with the well-known 1900 leap bug): days since 1899-12-30
            const ms = Math.round((n - 25569) * 86400 * 1000);
            const dt = new Date(ms);
            if (isNaN(dt.getTime())) return null;
            return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
          }
          case 'unix_seconds': {
            const n = parseFloat(s);
            if (!isFinite(n)) return null;
            const dt = new Date(n * 1000);
            if (isNaN(dt.getTime())) return null;
            return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
          }
          case 'unix_ms': {
            const n = parseFloat(s);
            if (!isFinite(n)) return null;
            const dt = new Date(n);
            if (isNaN(dt.getTime())) return null;
            return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
          }
          default:
            return null;
        }
        // (timePart appended by caller if datetime field)
      };

      if (feedFilterContext) {
        feedFilterContext.normalizeDate = (raw: any, fieldId: string, type: string) => {
          if (raw === null || raw === undefined || raw === '') return raw;
          if (raw instanceof Date || type === 'time') return raw;
          const mapping = fieldMappings.find(m => m.sourceFieldId === fieldId && m.sourceDateFormat);
          const fmt = mapping?.sourceDateFormat || globalSourceDateFormat || 'auto';
          if (fmt !== 'auto') {
            const iso = parseDateWithFormat(raw, fmt);
            if (iso) {
              if (['datetime', 'datetime-local', 'date-time', 'timestamp', 'timestamptz'].includes(type)) {
                if (fmt === 'unix_seconds' || fmt === 'unix_ms') {
                  const n = Number(raw) * (fmt === 'unix_seconds' ? 1000 : 1);
                  if (Number.isFinite(n) && !Number.isNaN(new Date(n).getTime())) return new Date(n).toISOString();
                }
                const tm = String(raw).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
                if (tm) return `${iso}T${pad2(+tm[1])}:${tm[2]}:${tm[3] || '00'}`;
              }
              return iso;
            }
          }
          if (fmt === 'auto' && typeof raw === 'string' && raw.trim()
              && !/^\d{4}-\d{2}-\d{2}/.test(raw.trim())
              && !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(raw.trim())
              && /[a-z]/i.test(raw)) {
            const d = new Date(raw);
            if (!Number.isNaN(d.getTime())) {
              return type === 'date' ? d.toISOString().slice(0, 10) : d.toISOString();
            }
          }
          return raw;
        };
      }

      const coerceForTargetField = (targetFieldId: string, raw: any, mapping?: any): any => {
        const meta = targetFieldMeta[targetFieldId];
        if (!meta) return raw;
        const { type, options, isMulti } = meta;

        // ---- Date / datetime / time normalization ----
        const isDateType = ['date', 'datetime', 'datetime-local', 'time'].includes(type);
        if (isDateType && raw !== null && raw !== undefined && raw !== '') {
          const fmt = mapping?.sourceDateFormat || globalSourceDateFormat || 'auto';
          let iso: string | null = null;

          if (fmt === 'auto') {
            // Try ISO first, then a sensible cascade. Date constructor handles many cases.
            const d = new Date(raw);
            if (!isNaN(d.getTime())) {
              iso = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
            }
          } else {
            iso = parseDateWithFormat(raw, fmt);
          }

          if (!iso) {
            runLog.push({
              type: 'error',
              message: `Date parse failed for field "${mapping?.targetFieldName || targetFieldId}": value "${raw}" does not match format "${fmt}"`,
              timestamp: new Date().toISOString(),
            });
            return undefined; // signal: skip this field
          }

          // datetime fields: keep time portion if present in raw
          if (type === 'datetime' || type === 'datetime-local') {
            const tm = String(raw).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
            if (tm) return `${iso}T${pad2(+tm[1])}:${tm[2]}:${tm[3] || '00'}`;
          }
          if (type === 'time') {
            const tm = String(raw).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
            if (tm) return `${pad2(+tm[1])}:${tm[2]}:${tm[3] || '00'}`;
            return undefined;
          }
          return iso;
        }

        // ---- Selection field coercion (existing behavior) ----
        const isSelection = isMulti || type === 'dropdown' || type === 'radio';
        if (!isSelection || options.length === 0) return raw;

        // Normalize incoming into array of string tokens
        let tokens: string[] = [];
        if (Array.isArray(raw)) {
          tokens = raw.map(v => String(v ?? '').trim()).filter(Boolean);
        } else if (raw === null || raw === undefined || raw === '') {
          tokens = [];
        } else {
          tokens = String(raw).split(',').map(t => t.trim()).filter(Boolean);
        }

        // Match each token by value OR label (case-insensitive) -> canonical option.value
        const matched: string[] = [];
        for (const tok of tokens) {
          const low = tok.toLowerCase();
          const opt = options.find(o =>
            o.value.toLowerCase() === low || o.label.toLowerCase() === low
          );
          if (opt) matched.push(opt.value);
        }

        if (isMulti) return matched;
        return matched[0] ?? '';
      };

      // Build a cache of cross-reference submissions for cross-ref field mappings
      const crossRefCache: Record<string, Record<string, any>> = {};
      
      // Get unique cross-ref field IDs from field mappings
      const crossRefFieldIds = new Set<string>();
      for (const mapping of fieldMappings) {
        if (mapping.sourceType === 'cross_reference' && mapping.crossRefFieldId) {
          crossRefFieldIds.add(mapping.crossRefFieldId);
        }
      }

      // Fetch referenced form data for cross-ref mappings if needed
      if (crossRefFieldIds.size > 0) {
        // Get the cross-ref field configs to find referenced form IDs
        const { data: crossRefFields } = await supabase
          .from('form_fields')
          .select('id, custom_config')
          .in('id', Array.from(crossRefFieldIds));

        if (crossRefFields) {
          for (const field of crossRefFields) {
            const config = field.custom_config as any;
            const referencedFormId = config?.referencedFormId;
            if (referencedFormId) {
              // Fetch all submissions from the referenced form
              const { data: refSubmissions } = await supabase
                .from('form_submissions')
                .select('id, submission_data, submission_ref_id')
                .eq('form_id', referencedFormId);

              if (refSubmissions) {
                for (const sub of refSubmissions) {
                  crossRefCache[sub.id] = sub.submission_data;
                  if (sub.submission_ref_id) {
                    crossRefCache[sub.submission_ref_id] = sub.submission_data;
                  }
                }
              }
            }
          }
        }
        console.log(`📚 Cached ${Object.keys(crossRefCache).length} cross-reference submissions`);
      }

       // OPTIMIZATION: Process source submissions in batches to prevent memory exhaustion
       let sourceOffset = 0;
       let batchNumber = 0;
 
       while (sourceOffset < totalSourceRecords) {
         batchNumber++;
         console.log(`📦 Processing batch ${batchNumber} (offset ${sourceOffset})`);
 
         // Fetch source batch (form_submissions) OR slice from externalRecords
         let sourceBatch: Array<{ id: string; submission_data: any; submission_ref_id: string | null }> | null;
         if (sourceType === 'form') {
           const { data: fetched, error: sourceError } = await supabase
             .from('form_submissions')
              .select(feedFilterContext ? 'id, submission_data, submission_ref_id, submitted_at, submitted_by, approval_status' : 'id, submission_data, submission_ref_id')
             .eq('form_id', feed.source_form_id)
             .range(sourceOffset, sourceOffset + SOURCE_BATCH_SIZE - 1);
           if (sourceError) {
             throw new Error(`Failed to fetch source batch: ${sourceError.message}`);
           }
           sourceBatch = fetched as any;
         } else {
           sourceBatch = externalRecords!.slice(sourceOffset, sourceOffset + SOURCE_BATCH_SIZE);
         }
 
         if (!sourceBatch || sourceBatch.length === 0) break;
 
         // Process each source submission in this batch
         for (const sourceSubmission of sourceBatch) {
           stats.recordsProcessed++;
           const sourceData = sourceSubmission.submission_data as Record<string, any>;
 
           try {
          const filterEvaluation: FeedFilterEvaluation | undefined = feedFilterContext
            ? { context: feedFilterContext, record: sourceSubmission }
            : undefined;
          const deferredTargetFilters = sourceFilters.some(feedFilterUsesTarget);

          // Apply source filters first
          if (!deferredTargetFilters && !passesSourceFilters(sourceData, sourceFilters, sourceFilterLogic || '', filterEvaluation)) {
            stats.recordsFiltered++;
            runLog.push({ 
              type: 'info', 
              message: `Filtered source ${sourceSubmission.submission_ref_id || sourceSubmission.id} - did not match filter criteria`, 
              timestamp: new Date().toISOString() 
            });
            continue;
          }

          // Find matching target submission(s)
          let matchedTargets: any[] = [];

          if (feed.matching_type === 'field_matching' && matchingRules.length > 0) {
            // Field-based matching with logic expression support
            matchedTargets = (targetSubmissions || []).filter(target => {
              const targetData = target.submission_data as Record<string, any>;
              
              // Build context: evaluate each rule and store result by ID
              const ruleResults: Record<string, boolean> = {};
              
              matchingRules.forEach((rule, idx) => {
                const ruleId = rule.id || String(idx + 1);
                // Resolve synthetic system fields → top-level submission columns
                const sourceValue =
                  rule.sourceFieldId === '__submission_id__' ? (sourceSubmission as any).id :
                  rule.sourceFieldId === '__submission_ref_id__' ? (sourceSubmission as any).submission_ref_id :
                  sourceData[rule.sourceFieldId];
                const targetValue =
                  rule.targetFieldId === '__submission_id__' ? (target as any).id :
                  rule.targetFieldId === '__submission_ref_id__' ? (target as any).submission_ref_id :
                  targetData[rule.targetFieldId];
                
                // Skip rule if source value is undefined/null/empty
                if (sourceValue === undefined || sourceValue === null || sourceValue === '') {
                  console.log(`⚠️ Source field ${rule.sourceFieldId} is empty for rule ${ruleId}`);
                  ruleResults[ruleId] = false;
                  return;
                }

                // Try to normalize both sides as dates so a non-ISO source string
                // (e.g. "31/12/2025") can match a target stored as ISO ("2025-12-31").
                // Uses the global source_date_format when set; falls back to raw string compare.
                let sNorm = String(sourceValue).trim().toLowerCase();
                let tNorm = String(targetValue ?? '').trim().toLowerCase();
                try {
                  const sIso =
                    globalSourceDateFormat && globalSourceDateFormat !== 'auto'
                      ? parseDateWithFormat(sourceValue, globalSourceDateFormat)
                      : null;
                  if (sIso) {
                    const td = new Date(targetValue as any);
                    const tIso = !isNaN(td.getTime())
                      ? `${td.getUTCFullYear()}-${pad2(td.getUTCMonth() + 1)}-${pad2(td.getUTCDate())}`
                      : String(targetValue ?? '').trim().slice(0, 10);
                    sNorm = sIso;
                    tNorm = tIso;
                  }
                } catch (_) { /* fall back to raw compare */ }
                const match = sNorm === tNorm;
                console.log(`🔍 Rule ${ruleId}: source[${rule.sourceFieldId}]="${sourceValue}" vs target[${rule.targetFieldId}]="${targetValue}" = ${match}`);
                ruleResults[ruleId] = match;
              });

              // Evaluate using logic expression or default AND
              const result = evaluateLogicExpression(matchingLogic || '', ruleResults);
              console.log(`📐 Logic evaluation (${matchingLogic || 'default AND'}): ${JSON.stringify(ruleResults)} = ${result}`);
              return result;
            });
          } else if (feed.matching_type === 'cross_reference' && feed.cross_reference_field_id) {
            // Cross-reference matching - uses existing linked records
            const crossRefValue = sourceData[feed.cross_reference_field_id];
            console.log(`🔗 Cross-ref field ${feed.cross_reference_field_id} value:`, crossRefValue);
            
            if (crossRefValue) {
              // Handle both single value and array of cross-reference values
              let refIds: string[] = [];
              
              if (Array.isArray(crossRefValue)) {
                // Could be array of IDs or array of objects with id property
                refIds = crossRefValue.map(item => 
                  typeof item === 'object' && item !== null ? (item.id || item.submission_ref_id || String(item)) : String(item)
                );
              } else if (typeof crossRefValue === 'object' && crossRefValue !== null) {
                refIds = [crossRefValue.id || crossRefValue.submission_ref_id || String(crossRefValue)];
              } else {
                refIds = [String(crossRefValue)];
              }
              
              console.log(`🔗 Looking for target records with IDs:`, refIds);
              
              // Get all matching targets first
              let allMatchedTargets = (targetSubmissions || []).filter(target => 
                refIds.includes(target.id) || refIds.includes(target.submission_ref_id)
              );

              // Apply record selection rules
              const recordSelection = feed.cross_ref_record_selection || 'all';
              const matchRules = feed.cross_ref_match_rules || [];
              const matchLogic = feed.cross_ref_match_logic || '';

              if (recordSelection === 'first' && allMatchedTargets.length > 0) {
                // Only use first record
                matchedTargets = [allMatchedTargets[0]];
                console.log(`🔗 Record selection: first - using 1 of ${allMatchedTargets.length}`);
              } else if (recordSelection === 'match_by_field' && matchRules.length > 0) {
                // Filter by field match rules
                matchedTargets = allMatchedTargets.filter(target => {
                  const targetData = target.submission_data as Record<string, any>;
                  
                  const ruleResults: Record<string, boolean> = {};
                  matchRules.forEach((rule, idx) => {
                    const ruleId = rule.id || String(idx + 1);
                    const linkedValue = targetData[rule.linkedFieldId];
                    let compareValue: any;
                    
                    if (rule.matchType === 'static_value') {
                      compareValue = rule.staticValue;
                    } else if (rule.matchType === 'source_field' && rule.sourceFieldId) {
                      compareValue = sourceData[rule.sourceFieldId];
                    }
                    
                    const match = String(linkedValue || '').trim().toLowerCase() === String(compareValue || '').trim().toLowerCase();
                    console.log(`🔍 CrossRef Rule ${ruleId}: linked[${rule.linkedFieldId}]="${linkedValue}" vs "${compareValue}" = ${match}`);
                    ruleResults[ruleId] = match;
                  });

                  return evaluateLogicExpression(matchLogic || '', ruleResults);
                });
                console.log(`🔗 Record selection: match_by_field - ${matchedTargets.length} of ${allMatchedTargets.length} matched rules`);
              } else {
                // Use all records
                matchedTargets = allMatchedTargets;
                console.log(`🔗 Record selection: all - using ${matchedTargets.length} records`);
              }
            }
          }

          if (deferredTargetFilters) {
            const passingTargets = matchedTargets.filter(target =>
              passesSourceFilters(sourceData, sourceFilters, sourceFilterLogic || '', {
                ...filterEvaluation!,
                target,
              }));
            const passesWithoutTarget = matchedTargets.length === 0
              && passesSourceFilters(sourceData, sourceFilters, sourceFilterLogic || '', filterEvaluation);
            if (passingTargets.length === 0 && !passesWithoutTarget) {
              stats.recordsFiltered++;
              runLog.push({
                type: 'info',
                message: `Filtered source ${sourceSubmission.submission_ref_id || sourceSubmission.id} - did not match target comparison filters`,
                timestamp: new Date().toISOString(),
              });
              continue;
            }
            matchedTargets = passingTargets;
          }

          console.log(`📎 Found ${matchedTargets.length} matching target(s) for source ${sourceSubmission.submission_ref_id || sourceSubmission.id}`);

          if (matchedTargets.length > 0) {
            // Determine per-record action (update / delete / conditional)
            const actionMode = feed.action_on_match || 'update';
            let perRecordAction: 'update' | 'delete' = 'update';
            if (actionMode === 'delete') {
              perRecordAction = 'delete';
            } else if (actionMode === 'conditional') {
              // Prefer rich filter builder when configured; fall back to legacy single field/value
              const richFilters = (feed.conditional_delete_filters || []) as SourceFilter[];
              if (richFilters.length > 0) {
                const passes = passesSourceFilters(
                  sourceData,
                  richFilters,
                  feed.conditional_delete_filter_logic || '',
                  filterEvaluation ? { ...filterEvaluation, target: matchedTargets[0] } : undefined,
                );
                perRecordAction = passes ? 'delete' : 'update';
              } else {
                const fid = feed.conditional_delete_field_id;
                const expected = (feed.conditional_delete_value ?? '').toString().trim().toLowerCase();
                if (fid) {
                  const raw = sourceData[fid];
                  const actual = raw === null || raw === undefined ? '' : String(raw).trim().toLowerCase();
                  perRecordAction = actual === expected ? 'delete' : 'update';
                }
              }
            }

            // Multi-match safety: never bulk-delete when matching rules return more than one target
            if (perRecordAction === 'delete' && matchedTargets.length > 1) {
              stats.recordsSkipped++;
              runLog.push({
                type: 'warning',
                message: `Skipped delete: source matched ${matchedTargets.length} target records (ambiguous). Tighten matching rules to enable delete.`,
                timestamp: new Date().toISOString(),
                input: { sourceRef: sourceSubmission.submission_ref_id || sourceSubmission.id, sourceData },
                output: { matchedTargetIds: matchedTargets.map(t => t.id) }
              });
              continue;
            }

            if (perRecordAction === 'delete') {
              const target = matchedTargets[0];
              const snapshot = target.submission_data;
              const { error: delError } = await supabase
                .from('form_submissions')
                .delete()
                .eq('id', target.id);

              if (delError) {
                console.error(`❌ Failed to delete target ${target.id}:`, delError);
                stats.errors++;
                runLog.push({
                  type: 'error',
                  message: `Failed to delete target ${target.id}: ${delError.message}`,
                  timestamp: new Date().toISOString(),
                  input: { sourceRef: sourceSubmission.submission_ref_id || sourceSubmission.id, sourceData },
                  output: { targetId: target.id, error: delError.message }
                });
              } else {
                stats.recordsDeleted++;
                runLog.push({
                  type: 'success',
                  message: `Deleted target record ${target.submission_ref_id || target.id}${actionMode === 'conditional' ? ' (conditional delete matched)' : ''}`,
                  timestamp: new Date().toISOString(),
                  input: { sourceRef: sourceSubmission.submission_ref_id || sourceSubmission.id, sourceData, deletedSnapshot: snapshot },
                  output: { targetId: target.id, targetRef: target.submission_ref_id, action: 'delete', mode: actionMode }
                });
              }
              continue;
            }

            // Update matched target submissions
            for (const target of matchedTargets) {
              const oldData = target.submission_data as Record<string, any>;
              const updatedData = { ...oldData };
              
              for (const mapping of fieldMappings) {
                let sourceValue: any;
                
                if (mapping.sourceType === 'cross_reference' && mapping.crossRefFieldId && mapping.crossRefSourceFieldId) {
                  // Cross-reference field mapping - use matching logic to find the right linked record
                  const crossRefValue = sourceData[mapping.crossRefFieldId];
                  const refId = findMatchingLinkedRecord(crossRefValue, crossRefCache, mapping, sourceData);
                  
                  if (refId && crossRefCache[refId]) {
                    sourceValue = crossRefCache[refId][mapping.crossRefSourceFieldId];
                    console.log(`🔗 Cross-ref mapping: ${mapping.crossRefFieldId}[${refId}].${mapping.crossRefSourceFieldId} = ${sourceValue}`);
                  }
                } else {
                  // Direct field mapping
                  sourceValue = sourceData[mapping.sourceFieldId];
                }
                
                if (sourceValue !== undefined) {
                  const coerced = coerceForTargetField(mapping.targetFieldId, sourceValue, mapping);
                  if (coerced !== undefined) {
                    updatedData[mapping.targetFieldId] = coerced;
                  }
                }
              }

              const { error: updateError } = await supabase
                .from('form_submissions')
                .update({ submission_data: updatedData })
                .eq('id', target.id);

              if (updateError) {
                console.error(`❌ Failed to update target ${target.id}:`, updateError);
                stats.errors++;
                runLog.push({
                  type: 'error',
                  message: `Failed to update target ${target.id}: ${updateError.message}`,
                  timestamp: new Date().toISOString(),
                  input: { sourceRef: sourceSubmission.submission_ref_id || sourceSubmission.id, sourceData, mappedUpdates: updatedData },
                  output: { targetId: target.id, error: updateError.message, details: updateError }
                });
              } else {
                stats.recordsUpdated++;
                runLog.push({
                  type: 'success',
                  message: `Updated target record ${target.submission_ref_id || target.id}`,
                  timestamp: new Date().toISOString(),
                  input: { sourceRef: sourceSubmission.submission_ref_id || sourceSubmission.id, sourceData, previousTargetData: oldData },
                  output: { targetId: target.id, targetRef: target.submission_ref_id, updatedData }
                });

                // Log field changes to record_field_history
                const fieldLabels: Record<string, string> = {};
                for (const mapping of fieldMappings) {
                  fieldLabels[mapping.targetFieldId] = mapping.targetFieldName || mapping.targetFieldId;
                }

                const changes = detectRecordChanges(oldData, updatedData, fieldLabels);
                if (changes.length > 0) {
                  const changedBy = `datafeed:${feed.created_by}`;
                  await logRecordFieldChanges(supabase, target.id, changes, changedBy, 'updated');
                }

                // Process nested cross-reference mappings for this target record
                const nestedMappings = feed.nested_cross_ref_mappings || [];
                if (nestedMappings.length > 0) {
                  const nestedResult = await processNestedCrossRefMappings(
                    supabase,
                    nestedMappings,
                    sourceData,
                    target.id,
                    feed.created_by,
                    runLog,
                    0, // Start at chain depth 0
                    10 // Max chain depth
                  );
                  console.log(`🔗 Nested mappings result for target ${target.id}:`, nestedResult);
                }
              }
            }
          } else if (feed.no_match_behavior === 'create') {
            // Create new target record
            const newData: Record<string, any> = {};
            
            for (const mapping of fieldMappings) {
              let sourceValue: any;
              
              if (mapping.sourceType === 'cross_reference' && mapping.crossRefFieldId && mapping.crossRefSourceFieldId) {
                // Cross-reference field mapping - use matching logic
                const crossRefValue = sourceData[mapping.crossRefFieldId];
                const refId = findMatchingLinkedRecord(crossRefValue, crossRefCache, mapping, sourceData);
                
                if (refId && crossRefCache[refId]) {
                  sourceValue = crossRefCache[refId][mapping.crossRefSourceFieldId];
                }
              } else {
                sourceValue = sourceData[mapping.sourceFieldId];
              }
              
              if (sourceValue !== undefined) {
                const coerced = coerceForTargetField(mapping.targetFieldId, sourceValue, mapping);
                if (coerced !== undefined) {
                  newData[mapping.targetFieldId] = coerced;
                }
              }
            }

            const { data: insertedRecord, error: insertError } = await supabase
              .from('form_submissions')
              .insert({
                form_id: feed.target_form_id,
                submission_data: newData,
                approval_status: 'pending'
              })
              .select('id')
              .single();

            if (insertError) {
              console.error(`❌ Failed to create target record:`, insertError);
              stats.errors++;
              runLog.push({
                type: 'error',
                message: `Failed to create target record: ${insertError.message}`,
                timestamp: new Date().toISOString(),
                input: { sourceRef: sourceSubmission.submission_ref_id || sourceSubmission.id, sourceData, newData },
                output: { error: insertError.message, details: insertError }
              });
            } else {
              stats.recordsCreated++;
              runLog.push({
                type: 'success',
                message: `Created new target record from source ${sourceSubmission.submission_ref_id || sourceSubmission.id}`,
                timestamp: new Date().toISOString(),
                input: { sourceRef: sourceSubmission.submission_ref_id || sourceSubmission.id, sourceData },
                output: { targetId: insertedRecord?.id, newData }
              });

              // Log field changes for created record
              if (insertedRecord?.id) {
                const fieldLabels: Record<string, string> = {};
                for (const mapping of fieldMappings) {
                  fieldLabels[mapping.targetFieldId] = mapping.targetFieldName || mapping.targetFieldId;
                }

                const changes = detectRecordChanges({}, newData, fieldLabels);
                if (changes.length > 0) {
                  const changedBy = `datafeed:${feed.created_by}`;
                  await logRecordFieldChanges(supabase, insertedRecord.id, changes, changedBy, 'created');
                }

                // Process nested cross-reference mappings for this newly created record
                const nestedMappings = feed.nested_cross_ref_mappings || [];
                if (nestedMappings.length > 0) {
                  const nestedResult = await processNestedCrossRefMappings(
                    supabase,
                    nestedMappings,
                    sourceData,
                    insertedRecord.id,
                    feed.created_by,
                    runLog,
                    0, // Start at chain depth 0
                    10 // Max chain depth
                  );
                  console.log(`🔗 Nested mappings result for new record ${insertedRecord.id}:`, nestedResult);
                }
              }
            }
          } else {
            // Even when skipping the main target, still process nested cross-ref mappings
            // if they have standalone operation (create) that doesn't depend on a target record
            const nestedMappings = feed.nested_cross_ref_mappings || [];
            let nestedProcessed = false;
            
            for (const nestedMapping of nestedMappings) {
              // Only process nested mappings that are set to "create" and DON'T require linking to target
              if (nestedMapping.operation === 'create' && !nestedMapping.linkToTarget) {
                const { linkedFormId, fieldMappings } = nestedMapping;
                
                if (!linkedFormId || !fieldMappings || fieldMappings.length === 0) {
                  continue;
                }
                
                // Build the data for the linked form record
                const linkedFormData: Record<string, any> = {};
                for (const fm of fieldMappings) {
                  const sourceValue = sourceData[fm.sourceFieldId];
                  if (sourceValue !== undefined && sourceValue !== null) {
                    linkedFormData[fm.linkedFieldId] = sourceValue;
                  }
                }
                
                if (Object.keys(linkedFormData).length === 0) {
                  console.log(`⚠️ No data to create for nested mapping in form ${linkedFormId}`);
                  continue;
                }
                
                const { data: createdRecord, error: createError } = await supabase
                  .from('form_submissions')
                  .insert({
                    form_id: linkedFormId,
                    submission_data: linkedFormData,
                    approval_status: 'pending'
                  })
                  .select('id')
                  .single();
                
                if (createError) {
                  console.error(`❌ Failed to create standalone nested record:`, createError);
                  runLog.push({ type: 'error', message: `Failed to create nested record in form ${nestedMapping.linkedFormName || linkedFormId}: ${createError.message}`, timestamp: new Date().toISOString() });
                } else {
                  nestedProcessed = true;
                  runLog.push({ type: 'success', message: `Created nested record in ${nestedMapping.linkedFormName || linkedFormId} (standalone, no target match)`, timestamp: new Date().toISOString() });
                  console.log(`✅ Created standalone nested record ${createdRecord.id} in form ${linkedFormId}`);
                  
                  // Process chain mappings for this standalone record
                  if (nestedMapping.chainMappings && nestedMapping.chainMappings.length > 0) {
                    const chainResult = await processNestedCrossRefMappings(
                      supabase,
                      nestedMapping.chainMappings,
                      sourceData,
                      createdRecord.id,
                      feed.created_by,
                      runLog,
                      1, // Start at depth 1 since we're already one level deep
                      10
                    );
                    console.log(`🔗 Chain mappings result for standalone record:`, chainResult);
                  }
                }
              }
            }
            
            if (!nestedProcessed) {
              stats.recordsSkipped++;
              runLog.push({ type: 'info', message: `Skipped source ${sourceSubmission.submission_ref_id || sourceSubmission.id} - no match found`, timestamp: new Date().toISOString() });
            } else {
              stats.recordsProcessed++;
              runLog.push({ type: 'info', message: `Source ${sourceSubmission.submission_ref_id || sourceSubmission.id} - no target match, but nested records created`, timestamp: new Date().toISOString() });
            }
          }
           } catch (processError) {
             console.error(`❌ Error processing source ${sourceSubmission.id}:`, processError);
             stats.errors++;
             runLog.push({
               type: 'error',
               message: `Error processing source ${sourceSubmission.id}: ${String(processError)}`,
               timestamp: new Date().toISOString(),
               input: { sourceRef: sourceSubmission.submission_ref_id || sourceSubmission.id, sourceData: sourceSubmission.submission_data },
               output: { error: String(processError), stack: (processError as any)?.stack }
             });
           }
         }
 
         // Update offset for next batch
         sourceOffset += SOURCE_BATCH_SIZE;
         
         // Log batch progress
         console.log(`📊 Batch ${batchNumber} complete. Processed: ${stats.recordsProcessed}, Updated: ${stats.recordsUpdated}, Created: ${stats.recordsCreated}`);
       }
 
       // Update run record with success
      const runStatus = stats.errors > 0 ? (stats.recordsUpdated > 0 || stats.recordsCreated > 0 || stats.recordsDeleted > 0 ? 'partial' : 'failed') : 'completed';
      
      await supabase
        .from('data_feed_runs')
        .update({
          status: runStatus,
          completed_at: new Date().toISOString(),
          records_processed: stats.recordsProcessed,
          records_updated: stats.recordsUpdated,
          records_created: stats.recordsCreated,
          records_deleted: stats.recordsDeleted,
          records_skipped: stats.recordsSkipped,
          errors_count: stats.errors,
          run_log: runLog
        })
        .eq('id', runId);

      // Update the data feed's last run info
      await supabase
        .from('data_feeds')
        .update({
          last_run_at: new Date().toISOString(),
          last_run_status: runStatus,
          last_run_stats: {
            recordsProcessed: stats.recordsProcessed,
            recordsUpdated: stats.recordsUpdated,
            recordsCreated: stats.recordsCreated,
            recordsDeleted: stats.recordsDeleted,
            recordsSkipped: stats.recordsSkipped,
            recordsFiltered: stats.recordsFiltered,
            errors: stats.errors
          }
        })
        .eq('id', feedId);

      console.log(`✅ Data feed execution completed: ${JSON.stringify(stats)}`);

      // Notify admins on failure/partial failure (fire-and-forget)
      if (runStatus === 'failed' || (runStatus === 'partial' && stats.errors > 0)) {
        try {
          const firstErr = runLog.find((l: any) => l.type === 'error');
          await supabase.functions.invoke('notify-failure', {
            body: {
              entity_type: 'data_feed',
              entity_id: feedId,
              error: firstErr?.message || `Data feed completed with ${stats.errors} error(s)`,
              context: { runId, status: runStatus, stats },
            },
          });
        } catch (notifyErr) {
          console.error('notify-failure invoke failed:', notifyErr);
        }
      }

      return new Response(
        JSON.stringify({ 
          success: true, 
          runId,
          stats,
          status: runStatus
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );

    } catch (execError) {
      console.error('❌ Execution error:', execError);
      
      // Update run record with failure
      await supabase
        .from('data_feed_runs')
        .update({
          status: 'failed',
          completed_at: new Date().toISOString(),
          error_details: { message: String(execError) },
          run_log: runLog
        })
        .eq('id', runId);

      await supabase
        .from('data_feeds')
        .update({
          last_run_at: new Date().toISOString(),
          last_run_status: 'failed'
        })
        .eq('id', feedId);

      try {
        await supabase.functions.invoke('notify-failure', {
          body: {
            entity_type: 'data_feed',
            entity_id: feedId,
            error: String(execError),
            context: { runId, status: 'failed' },
          },
        });
      } catch (notifyErr) {
        console.error('notify-failure invoke failed:', notifyErr);
      }

      return new Response(
        JSON.stringify({ error: String(execError) }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

  } catch (error) {
    console.error('❌ Unexpected error:', error);
    return new Response(
      JSON.stringify({ error: String(error) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
