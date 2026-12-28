
import { backend as supabase } from '@/services/api';
import { cachedRead, canCalculate, invalidateRecords, loadSelectRecords, previewCalculation, writeChanges } from '@/lib/calculations/runtime';
import { tryAnalyze } from '@/lib/calculations/core/engine';
import { sameValue } from '@/lib/calculations/core/values';
import { 
  createLoopContext, 
  executeDeclare, 
  executeSet, 
  executeIfElse,
  executeWhileLoop, 
  replaceVariables,
  type LoopContext 
} from './sqlLoops';
import { userFunctionRegistry } from './sqlUserFunctions';
import {
  evaluateCaseExpression,
  evaluateSelectExpression,
  evaluateUpdateFormula,
  evaluateWhereCondition,
  serializeFieldValue,
  evaluateSubqueryValue,
} from './sqlRowExpressions';
import { parseUpdateFormQuery } from './sqlUpdateFormParser';
import { findSubqueries, substituteSubqueries, usesUpdateSubqueries } from '@/lib/update-subqueries';
import { normalizeOptionValue, optionFieldIds, queryOptions, resolveMultiValueConditions, resolveValueRefs, type QueryOption } from '@/lib/query-field-values';
import {
  crossRefIds, currentKey, currentRecordRefs, currentValue, linkedKey,
  rewriteCurrentRecordRefs, rowIsReferenced, usesCurrentRecord,
} from '@/lib/field-query-scope';

export { parseUpdateFormQuery };

/** 
 * The shape of our parse result 
 */
export interface ParseResult {
  sql?: string
  errors: string[]
}

/** 
 * The shape of our execution result 
 */
export interface QueryResult {
  columns: string[]
  rows: any[][]
  errors: string[]
  /** Values an UPDATE FORM query calculated for the open record. */
  assignments?: UpdateAssignment[]
}

// List of allowed system tables
const ALLOWED_SYSTEM_TABLES = [
  'user_profiles',
  'organizations', 
  'projects',
  'forms',
  'form_fields',
  'form_submissions',
  'workflows',
  'reports',
  'project_users',
  'asset_permissions',
  'project_permissions'
];

/**
 * Parse custom UPDATE FORM syntax or SELECT queries
 * 1. Handle UPDATE FORM syntax for form field updates
 * 2. Handle SELECT queries with FIELD() syntax and SQL functions
 * 3. Handle SELECT queries against system tables
 * 4. Handle CREATE FUNCTION statements
 * 5. Handle DECLARE, SET, and WHILE loop statements
 */
export function parseUserQuery(input: string): ParseResult {
  const errors: string[] = []
  const cleaned = input.trim().replace(/;$/, '') // drop trailing semicolon

  // Check if this is a CREATE FUNCTION statement
  if (/^CREATE\s+FUNCTION\s+/i.test(cleaned)) {
    return { sql: `-- CREATE_FUNCTION\n${cleaned}`, errors: [] };
  }

  // Check if this is a DECLARE statement
  if (/^DECLARE\s+@/i.test(cleaned)) {
    return { sql: `-- DECLARE\n${cleaned}`, errors: [] };
  }

  // Check if this is a SET statement
  if (/^SET\s+@/i.test(cleaned)) {
    return { sql: `-- SET\n${cleaned}`, errors: [] };
  }

  // Check if this is an IF statement
  if (/^IF\s+/i.test(cleaned)) {
    return { sql: `-- IF_ELSE\n${cleaned}`, errors: [] };
  }

  // Check if this is a WHILE loop
  if (/^WHILE\s+/i.test(cleaned)) {
    return { sql: `-- WHILE_LOOP\n${cleaned}`, errors: [] };
  }

  // Check if this is an UPDATE FORM query
  if (/^UPDATE\s+FORM\s+/i.test(cleaned)) {
    return parseUpdateFormQuery(cleaned)
  }

  // Check if this is an INSERT query (with or without FORM keyword)
  if (/^INSERT\s+(?:INTO\s+)?(?:FORM\s+)?/i.test(cleaned)) {
    return parseInsertQuery(cleaned)
  }

  // Check if this is a CTE query (WITH ... AS ...)
  if (/^WITH\s+/i.test(cleaned)) {
    // Parse CTEs using iterative balanced parenthesis counting (avoids catastrophic regex backtracking)
    const ctes: Array<{name: string, query: string}> = [];
    let currentPos = 4; // Skip "WITH"
    let loopCount = 0;
    const maxIterations = 50; // Safety limit
    
    while (loopCount < maxIterations) {
      loopCount++;
      
      // Look for CTE name followed by AS (
      const asMatch = cleaned.substring(currentPos).match(/^\s*(\w+)\s+AS\s+\(/i);
      if (!asMatch) break;
      
      const name = asMatch[1];
      const openParenIndex = currentPos + asMatch[0].length - 1;
      
      // Find matching closing parenthesis using balanced counting
      let parenCount = 1;
      let closeParenIndex = -1;
      for (let i = openParenIndex + 1; i < cleaned.length && parenCount > 0; i++) {
        if (cleaned[i] === '(') parenCount++;
        else if (cleaned[i] === ')') parenCount--;
        if (parenCount === 0) {
          closeParenIndex = i;
          break;
        }
      }
      
      if (closeParenIndex === -1) break; // Unbalanced parentheses
      
      const query = cleaned.substring(openParenIndex + 1, closeParenIndex).trim();
      ctes.push({ name, query });
      
      // Check if there's another CTE after a comma
      currentPos = closeParenIndex + 1;
      const commaMatch = cleaned.substring(currentPos).match(/^\s*,\s*/);
      if (commaMatch) {
        currentPos += commaMatch[0].length;
      } else {
        break; // No more CTEs
      }
    }
    
    // Find the main SELECT query after all CTEs
    const mainSelectMatch = cleaned.substring(currentPos).match(/^\s*(SELECT[\s\S]+)$/i);
    const mainQuery = mainSelectMatch ? mainSelectMatch[1].trim() : '';
    
    if (ctes.length > 0 && mainQuery) {
      return {
        sql: `-- CTE_QUERY\n${JSON.stringify({ctes, mainQuery})}`,
        errors: []
      };
    }
  }

  // 1. Only allow SELECT for non-UPDATE queries
  if (!/^SELECT\s+/i.test(cleaned) && !/^WITH\s+/i.test(cleaned)) {
    errors.push('Only SELECT, INSERT, and UPDATE FORM queries are allowed.')
    return { errors }
  }

  // Check if this is a system table query (not a form UUID)
  const systemTableMatch = cleaned.match(/FROM\s+(\w+)/i);
  if (systemTableMatch) {
    const tableName = systemTableMatch[1];
    if (ALLOWED_SYSTEM_TABLES.includes(tableName)) {
      // This is a system table query - pass through with metadata
      const sql = `-- SYSTEM_TABLE_QUERY\n${cleaned}`;
      return { sql, errors: [] };
    }
  }

  // 2. Extract main parts: SELECT … FROM "formUuid" [JOIN ...] [WHERE …] [GROUP BY …] [HAVING …] [ORDER BY …] [LIMIT …] [OFFSET …]
  // Normalize whitespace and newlines for multi-line queries - preserve structure but collapse whitespace
  const normalized = cleaned.replace(/\s+/g, ' ').trim();
  
  // PERFORMANCE FIX: First check if FROM exists before running expensive regex
  // This prevents catastrophic backtracking when typing incomplete queries
  const fromIndex = normalized.toUpperCase().indexOf(' FROM ');
  if (fromIndex === -1) {
    errors.push('Invalid syntax. Expected: SELECT [DISTINCT] … FROM "form_uuid" [JOIN ...] [WHERE …] [GROUP BY …] [ORDER BY …] [LIMIT …]')
    return { errors }
  }
  
  // Extract SELECT clause and rest of query using simple substring (avoids regex backtracking)
  const selectPart = normalized.substring(0, fromIndex).trim();
  const afterFrom = normalized.substring(fromIndex + 6).trim(); // Skip " FROM "
  
  // Parse DISTINCT from select part
  const distinctMatch = selectPart.match(/^SELECT\s+(DISTINCT\s+)?(.+)$/i);
  if (!distinctMatch) {
    errors.push('Invalid syntax. Expected: SELECT [DISTINCT] … FROM "form_uuid" [JOIN ...] [WHERE …] [GROUP BY …] [ORDER BY …] [LIMIT …]')
    return { errors }
  }
  
  const isDistinct = Boolean(distinctMatch[1]);
  const selectExpr = distinctMatch[2].trim();
  
  // Extract form UUID from afterFrom using simple pattern (non-greedy is safe here since it's anchored)
  const formUuidMatch = afterFrom.match(/^['""]?([0-9a-fA-F\-]{36})['""]?(?:\s+(?:AS\s+)?(?!(?:WHERE|GROUP|HAVING|ORDER|LIMIT|OFFSET|JOIN|INNER|LEFT|RIGHT|FULL|CROSS|OUTER)\b)(\w+))?(.*)$/is);
  if (!formUuidMatch) {
    errors.push('Invalid syntax. Expected: SELECT [DISTINCT] … FROM "form_uuid" [JOIN ...] [WHERE …] [GROUP BY …] [ORDER BY …] [LIMIT …]')
    return { errors }
  }
  
  const formUuid = formUuidMatch[1];
  const tableAlias = formUuidMatch[2] || null;
  const restOfQuery = formUuidMatch[3] || '';
  
  
  // Parse optional clauses
  let whereExpr = ''
  let groupByExpr = ''
  let havingExpr = ''
  let orderByExpr = ''
  let limitExpr = ''
  let offsetExpr = ''
  let joins: Array<{ joinType: string; formUuid: string; alias?: string; onCondition: string }> = []
  
  // Helper function: Find keyword index outside of parentheses (avoids regex catastrophic backtracking)
  const findKeywordOutsideParens = (str: string, keyword: string, startPos: number = 0): number => {
    let parenDepth = 0;
    const upperStr = str.toUpperCase();
    const upperKeyword = keyword.toUpperCase();
    for (let i = startPos; i <= str.length - keyword.length; i++) {
      if (str[i] === '(') parenDepth++;
      else if (str[i] === ')') parenDepth--;
      else if (parenDepth === 0) {
        // Check for keyword preceded by whitespace (or start) and followed by whitespace
        const isStart = i === 0 || /\s/.test(str[i - 1]);
        const isKeyword = upperStr.substring(i, i + keyword.length) === upperKeyword;
        const isEnd = i + keyword.length >= str.length || /\s/.test(str[i + keyword.length]);
        if (isStart && isKeyword && isEnd) {
          return i;
        }
      }
    }
    return -1;
  };

  // PERFORMANCE FIX: Single-pass scanner to find all clause positions
  // Instead of scanning 14 times (once per keyword), scan once and find all keywords
  const findClausePositions = (str: string) => {
    const positions: { keyword: string; index: number }[] = [];
    const keywords = ['INNER JOIN', 'LEFT OUTER JOIN', 'LEFT JOIN', 'RIGHT OUTER JOIN', 'RIGHT JOIN', 
                      'FULL OUTER JOIN', 'FULL JOIN', 'JOIN', 'WHERE', 'GROUP BY', 'HAVING', 'ORDER BY', 'LIMIT', 'OFFSET'];
    
    const upperStr = str.toUpperCase();
    let parenDepth = 0;
    
    // Single pass through the string
    for (let i = 0; i < str.length; i++) {
      const char = str[i];
      if (char === '(') {
        parenDepth++;
        continue;
      } else if (char === ')') {
        parenDepth--;
        continue;
      }
      
      // Only check for keywords when outside parentheses
      if (parenDepth !== 0) continue;
      
      // Check if we're at a word boundary (start of string or after whitespace)
      if (i > 0 && !/\s/.test(str[i - 1])) continue;
      
      // Try to match each keyword at this position (check longer keywords first to avoid partial matches)
      for (const kw of keywords) {
        if (i + kw.length > str.length) continue;
        
        const slice = upperStr.substring(i, i + kw.length);
        if (slice === kw) {
          // Check for word boundary after keyword
          const afterIdx = i + kw.length;
          if (afterIdx >= str.length || /\s/.test(str[afterIdx])) {
            positions.push({ keyword: kw, index: i });
            i += kw.length - 1; // Skip ahead (the loop will add 1 more)
            break; // Found a match, stop checking other keywords
          }
        }
      }
    }
    
    // Sort by position (should already be sorted since we scan left to right, but ensure it)
    return positions;
  };

  const clausePositions = findClausePositions(restOfQuery);
  
  // Extract JOIN clauses iteratively
  for (let i = 0; i < clausePositions.length; i++) {
    const pos = clausePositions[i];
    if (!pos.keyword.includes('JOIN')) continue;
    
    // Determine join type
    let joinType = 'inner';
    if (pos.keyword.includes('LEFT')) joinType = 'left';
    else if (pos.keyword.includes('RIGHT')) joinType = 'right';
    else if (pos.keyword.includes('FULL')) joinType = 'full';
    
    // Find the next clause position for boundary
    const nextClausePos = clausePositions[i + 1]?.index ?? restOfQuery.length;
    const joinClauseText = restOfQuery.substring(pos.index + pos.keyword.length, nextClausePos).trim();
    
    // Parse: "form-uuid" [AS alias] ON condition
    const joinDetailMatch = joinClauseText.match(/^['""]?([0-9a-fA-F\-]{36})['""]?(?:\s+(?:AS\s+)?(\w+))?\s+ON\s+(.+)$/is);
    if (joinDetailMatch) {
      joins.push({
        joinType,
        formUuid: joinDetailMatch[1],
        alias: joinDetailMatch[3] ? joinDetailMatch[2] : undefined,
        onCondition: joinDetailMatch[3]?.trim() || joinDetailMatch[2]?.trim() || ''
      });
    }
  }
  
  // Build cleanedRestOfQuery by removing JOIN clauses
  let cleanedRestOfQuery = '';
  let cursor = 0;
  clausePositions.forEach((pos, i) => {
    if (!pos.keyword.includes('JOIN')) return;
    cleanedRestOfQuery += restOfQuery.substring(cursor, pos.index) + ' ';
    cursor = clausePositions[i + 1]?.index ?? restOfQuery.length;
  });
  cleanedRestOfQuery += restOfQuery.substring(cursor);
  
  // Re-find clause positions in cleaned query
  const cleanedPositions = findClausePositions(cleanedRestOfQuery);
  
  // Helper to extract clause content between current keyword and next
  const extractClause = (keyword: string, nextKeywords: string[]): string => {
    const pos = cleanedPositions.find(p => p.keyword.toUpperCase() === keyword.toUpperCase());
    if (!pos) return '';
    
    const startIdx = pos.index + pos.keyword.length;
    let endIdx = cleanedRestOfQuery.length;
    
    for (const nk of nextKeywords) {
      const nextPos = cleanedPositions.find(p => p.keyword.toUpperCase() === nk.toUpperCase() && p.index > pos.index);
      if (nextPos && nextPos.index < endIdx) {
        endIdx = nextPos.index;
      }
    }
    
    return cleanedRestOfQuery.substring(startIdx, endIdx).trim();
  };
  
  // Extract clauses using safe iterative method
  whereExpr = extractClause('WHERE', ['GROUP BY', 'HAVING', 'ORDER BY', 'LIMIT', 'OFFSET']);
  groupByExpr = extractClause('GROUP BY', ['HAVING', 'ORDER BY', 'LIMIT', 'OFFSET']);
  havingExpr = extractClause('HAVING', ['ORDER BY', 'LIMIT', 'OFFSET']);
  orderByExpr = extractClause('ORDER BY', ['LIMIT', 'OFFSET']);
  
  // Extract LIMIT clause
  const limitPos = cleanedPositions.find(p => p.keyword === 'LIMIT');
  if (limitPos) {
    const limitText = cleanedRestOfQuery.substring(limitPos.index + 5).trim();
    const limitNum = limitText.match(/^(\d+)/);
    if (limitNum) limitExpr = limitNum[1];
  }
  
  // Extract OFFSET clause  
  const offsetPos = cleanedPositions.find(p => p.keyword === 'OFFSET');
  if (offsetPos) {
    const offsetText = cleanedRestOfQuery.substring(offsetPos.index + 6).trim();
    const offsetNum = offsetText.match(/^(\d+)/);
    if (offsetNum) offsetExpr = offsetNum[1];
  }

  // Store all parsed clauses for client-side execution
  const queryMetadata = {
    formUuid,
    tableAlias: tableAlias || null,
    selectExpr,
    whereExpr,
    groupByExpr,
    havingExpr,
    orderByExpr,
    limitExpr,
    offsetExpr,
    isDistinct,
    joins: joins.length > 0 ? joins : undefined
  };

  // Encode metadata in SQL comment for client-side execution
  const sql = `-- QUERY_METADATA: ${JSON.stringify(queryMetadata)}\nSELECT ${selectExpr} FROM form_submissions WHERE form_id = '${formUuid}';`;

  return { sql, errors }
}

/**
 * Parse INSERT query syntax (with or without FORM keyword)
 * Supports:
 * 1. INSERT INTO form_id (columns) VALUES (values)
 * 2. INSERT INTO form_id SELECT ...
 * 3. INSERT form_id (columns) VALUES (values) - without INTO
 * 4. INSERT INTO "form_id" (columns) VALUES (values) - with quotes
 * 5. Columns can be field names, field IDs (UUIDs), or FIELD("field-id") syntax
 */
export function parseInsertQuery(input: string): ParseResult {
  const errors: string[] = []
  
  // PERFORMANCE FIX: Early exit checks before expensive regex
  const upperInput = input.toUpperCase();
  if (!upperInput.includes('VALUES') && !upperInput.includes('SELECT')) {
    errors.push('Invalid INSERT syntax. Use: INSERT INTO form_id (columns) VALUES (values) or INSERT INTO form_id SELECT ...');
    return { errors };
  }
  
  // Simple pattern to extract just the form ID (avoid nested group catastrophic backtracking)
  // First, find the UUID after INSERT [INTO] [FORM]
  const formIdMatch = input.match(/^INSERT\s+(?:INTO\s+)?(?:FORM\s+)?['""]?([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})['""]?/i);
  
  if (!formIdMatch) {
    errors.push('Invalid INSERT syntax. Form ID must be a valid UUID. Use: INSERT INTO form_id (columns) VALUES (values)');
    return { errors };
  }
  
  const formId = formIdMatch[1];
  
  console.log('parseInsertQuery Success:', { formId });
  
  // Return the original query for execution
  // The executeInsertQuery function will handle the actual parsing and execution
  // including FIELD() syntax in column names
  return { sql: input, errors };
}

import { evaluateExpression, evaluateFunction, aggregateFunctions } from './sqlFunctions';

/**
 * Execute CTE (Common Table Expression) query
 */
async function executeCTEQuery(metadataJson: string): Promise<QueryResult> {
  try {
    const { ctes, mainQuery } = JSON.parse(metadataJson);
    console.log('🔄 Executing CTE query with', ctes.length, 'CTEs');
    
    // Execute CTEs in order and store results
    const cteResults: Record<string, any[]> = {};
    
    for (const cte of ctes) {
      console.log(`📋 Executing CTE: ${cte.name}`);
      
      // Parse and execute the CTE query
      const cteQuery = cte.query;
      
      // Handle jsonb_array_elements
      if (cteQuery.includes('jsonb_array_elements')) {
        const elementsMatch = cteQuery.match(/jsonb_array_elements\s*\(\s*FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)::jsonb\s*\)\s*AS\s*(\w+)/i);
        const fromMatch = cteQuery.match(/FROM\s+['""]([0-9a-fA-F\-]{36})['"\"]/i);
        const whereMatch = cteQuery.match(/WHERE\s+submission_id\s*=\s*['""]([^'"\"]+)['"\"]/i);
        const selectMatch = cteQuery.match(/SELECT\s+(\w+)\s*->>\s*['""](\w+)['"\"]\s*AS\s*(\w+)/i);
        
        if (elementsMatch && fromMatch && whereMatch && selectMatch) {
          const fieldId = elementsMatch[1];
          const elemAlias = elementsMatch[2];
          const formId = fromMatch[1];
          const submissionId = whereMatch[1];
          const jsonKey = selectMatch[2];
          const resultAlias = selectMatch[3];
          
          // Fetch the submission
          const { data: submission } = await supabase
            .from('form_submissions')
            .select('submission_data')
            .eq('form_id', formId)
            .or(`submission_ref_id.eq.${submissionId},id.eq.${submissionId}`)
            .single();
          
          if (submission) {
            const fieldValue = submission.submission_data[fieldId];
            if (Array.isArray(fieldValue)) {
              cteResults[cte.name] = fieldValue.map(elem => ({
                [resultAlias]: elem[jsonKey]
              }));
            } else {
              cteResults[cte.name] = [];
            }
          } else {
            cteResults[cte.name] = [];
          }
        }
      } 
      // Handle regular SELECT from form with IN subquery
      else if (cteQuery.includes('WHERE submission_id IN')) {
        const fieldMatch = cteQuery.match(/FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)\s*AS\s*(\w+)/i);
        const fromMatch = cteQuery.match(/FROM\s+['""]([0-9a-fA-F\-]{36})['"\"]/i);
        const inSubqueryMatch = cteQuery.match(/WHERE\s+submission_id\s+IN\s+\(\s*SELECT\s+(\w+)\s+FROM\s+(\w+)\s*\)/i);
        
        if (fieldMatch && fromMatch && inSubqueryMatch) {
          const fieldId = fieldMatch[1];
          const fieldAlias = fieldMatch[2];
          const formId = fromMatch[1];
          const subqueryColumn = inSubqueryMatch[1];
          const subqueryCTE = inSubqueryMatch[2];
          
          // Get submission IDs from previous CTE
          const submissionIds = cteResults[subqueryCTE]?.map(row => row[subqueryColumn]) || [];
          
          if (submissionIds.length > 0) {
            // Fetch submissions matching the IDs
            const { data: submissions } = await supabase
              .from('form_submissions')
              .select('submission_data, submission_ref_id, id')
              .eq('form_id', formId)
              .in('submission_ref_id', submissionIds);
            
            if (submissions) {
              cteResults[cte.name] = submissions.map(sub => ({
                [fieldAlias]: sub.submission_data[fieldId]
              }));
            } else {
              cteResults[cte.name] = [];
            }
          } else {
            cteResults[cte.name] = [];
          }
        }
      }
    }
    
    // Execute main query using CTE results
    console.log('📊 Executing main query:', mainQuery);
    
    // Parse the main query for CASE WHEN with COUNT FILTER aggregations
    const caseMatch = mainQuery.match(/SELECT\s+(CASE[\s\S]+?END)\s+AS\s+(\w+)\s+FROM\s+(\w+)/i);
    
    if (caseMatch) {
      const caseExpr = caseMatch[1];
      const resultAlias = caseMatch[2];
      const fromCTE = caseMatch[3];
      
      const rows = cteResults[fromCTE] || [];
      
      // Parse CASE WHEN conditions
      const whenClauses = [];
      const whenRegex = /WHEN\s+(COUNT\(\*\)\s+FILTER\s+\(WHERE\s+(.+?)\)\s*([><=!]+)\s*(.+?))\s+THEN\s+['""]([^'"\"]+)["'"]/gi;
      let whenMatch;
      
      while ((whenMatch = whenRegex.exec(caseExpr)) !== null) {
        whenClauses.push({
          condition: whenMatch[1],
          filterWhere: whenMatch[2],
          operator: whenMatch[3],
          value: whenMatch[4].trim(),
          thenValue: whenMatch[5]
        });
      }
      
      // Get ELSE value - support both string literals and JSON object literals
      let elseValue = null;
      const elseStringMatch = caseExpr.match(/ELSE\s+['""]([^'"\"]+)["'"]/i);
      const elseJsonMatch = caseExpr.match(/ELSE\s+(\{[^}]+\})/i);
      
      if (elseStringMatch) {
        elseValue = elseStringMatch[1];
      } else if (elseJsonMatch) {
        // Try to parse JSON object literal
        try {
          // Clean up the JSON string (remove single quotes, fix format)
          let jsonStr = elseJsonMatch[1]
            .replace(/'/g, '"')  // Replace single quotes with double quotes
            .replace(/(\w+):/g, '"$1":')  // Quote property names
            .replace(/\[([^\]]+)\]/g, (match, content) => {
              // Quote array elements if they're UUIDs
              const elements = content.split(',').map((el: string) => {
                el = el.trim();
                // If it's a UUID, quote it
                if (/^[0-9a-fA-F\-]{36}$/.test(el)) {
                  return `"${el}"`;
                }
                return el;
              });
              return `[${elements.join(', ')}]`;
            });
          
          elseValue = JSON.parse(jsonStr);
        } catch (e) {
          console.error('Failed to parse ELSE JSON:', e);
          elseValue = elseJsonMatch[1];
        }
      }
      
      // Evaluate each WHEN clause
      let result = elseValue;
      
      for (const clause of whenClauses) {
        // Parse the filter condition
        const filterMatch = clause.filterWhere.match(/(\w+)\s+(IN|=)\s+\(([^)]+)\)/i);
        
        if (filterMatch) {
          const fieldName = filterMatch[1];
          const operator = filterMatch[2];
          const values = filterMatch[3].split(',').map(v => v.trim().replace(/['"]/g, ''));
          
          // Count rows matching the filter
          let count = 0;
          if (operator === 'IN') {
            count = rows.filter(row => values.includes(row[fieldName])).length;
          } else if (operator === '=') {
            count = rows.filter(row => row[fieldName] === values[0]).length;
          }
          
          // Evaluate the condition
          const compareValue = clause.value === 'COUNT(*)' ? rows.length : parseInt(clause.value);
          let conditionMet = false;
          
          if (clause.operator === '>') {
            conditionMet = count > compareValue;
          } else if (clause.operator === '=') {
            conditionMet = count === compareValue;
          }
          
          if (conditionMet) {
            result = clause.thenValue;
            break;
          }
        }
      }
      
      return {
        columns: [resultAlias],
        rows: [[result]],
        errors: []
      };
    }
    
    return {
      columns: [],
      rows: [],
      errors: ['Failed to parse main query']
    };
    
  } catch (error) {
    console.error('❌ CTE execution error:', error);
    return {
      columns: [],
      rows: [],
      errors: [error instanceof Error ? error.message : 'Unknown error executing CTE query']
    };
  }
}

/**
 * Execute a query against a system table
 */
async function executeSystemTableQuery(query: string): Promise<QueryResult> {
  try {
    // Parse the query to extract table name and clauses
    const tableMatch = query.match(/FROM\s+(\w+)/i);
    if (!tableMatch) {
      return { columns: [], rows: [], errors: ['Invalid query: could not identify table'] };
    }
    
    const tableName = tableMatch[1];
    
    // Security check: only allow whitelisted tables
    if (!ALLOWED_SYSTEM_TABLES.includes(tableName)) {
      return { columns: [], rows: [], errors: [`Table '${tableName}' is not accessible`] };
    }

    // Extract SELECT clause - use 's' flag to handle multiline queries
    const selectMatch = query.match(/SELECT\s+(.+?)\s+FROM/is);
    const selectClause = selectMatch ? selectMatch[1].replace(/\s+/g, ' ').trim() : '*';
    
    // Check for JSONB operations in SELECT - we'll need to handle these specially
    const hasJsonbOperations = /->>|->/.test(selectClause);
    
    // Build the actual Supabase select clause (without JSONB operations)
    let supabaseSelectClause = selectClause;
    const jsonbExtractions: Array<{expr: string, alias: string, column: string, key: string}> = [];
    
    if (hasJsonbOperations) {
      // Extract JSONB operations and replace with base column names
      const columns: string[] = [];
      selectClause.split(',').forEach(col => {
        const trimmed = col.trim();
        
        // Match: column->>'key' as alias OR column->>'key'
        const jsonbMatch = trimmed.match(/(\w+)->>'(\w+)'(?:\s+(?:as\s+)?(\w+))?/i);
        if (jsonbMatch) {
          const [, columnName, key, alias] = jsonbMatch;
          const finalAlias = alias || trimmed;
          jsonbExtractions.push({ expr: trimmed, alias: finalAlias, column: columnName, key });
          // Add the base column if not already included
          if (!columns.includes(columnName)) {
            columns.push(columnName);
          }
        } else {
          columns.push(trimmed);
        }
      });
      supabaseSelectClause = columns.join(', ');
    }
    
    // Extract WHERE clause if present - use 's' flag to handle multiline queries
    const whereMatch = query.match(/WHERE\s+(.+?)(?:\s+ORDER BY|\s+LIMIT|\s+OFFSET|$)/is);
    const whereClause = whereMatch ? whereMatch[1].replace(/\s+/g, ' ').trim() : null;
    
    // Extract ORDER BY clause if present - use 's' flag to handle multiline queries
    const orderMatch = query.match(/ORDER BY\s+(.+?)(?:\s+LIMIT|\s+OFFSET|$)/is);
    const orderClause = orderMatch ? orderMatch[1].replace(/\s+/g, ' ').trim() : null;
    
    // Extract LIMIT clause if present
    const limitMatch = query.match(/LIMIT\s+(\d+)/i);
    const limitValue = limitMatch ? parseInt(limitMatch[1]) : 100; // Default limit for safety
    
    // Extract OFFSET clause if present
    const offsetMatch = query.match(/OFFSET\s+(\d+)/i);
    const offsetValue = offsetMatch ? parseInt(offsetMatch[1]) : 0;

    // Build the Supabase query - use any to bypass type checking for dynamic table names
    let supabaseQuery = (supabase as any).from(tableName).select(supabaseSelectClause);
    
    // Add WHERE conditions with support for AND/OR operators
    if (whereClause) {
      // Parse complex WHERE conditions with AND/OR logic
      const parseCondition = (conditionStr: string) => {
        // Handle equality with quotes: column = 'value'
        let match = conditionStr.trim().match(/(\w+)\s*=\s*'([^']+)'/);
        if (match) {
          return { column: match[1], operator: 'eq', value: match[2] };
        }
        
        // Handle equality without quotes (for UUIDs): column = value or column = value::uuid
        match = conditionStr.trim().match(/(\w+)\s*=\s*'?([0-9a-fA-F\-]{36})'?(?:::uuid)?/i);
        if (match) {
          return { column: match[1], operator: 'eq', value: match[2] };
        }
        
        // Handle other operators
        match = conditionStr.trim().match(/(\w+)\s*(!=|<>|>|<|>=|<=)\s*'?([^']+?)'?$/);
        if (match) {
          const operatorMap: Record<string, string> = {
            '!=': 'neq',
            '<>': 'neq',
            '>': 'gt',
            '<': 'lt',
            '>=': 'gte',
            '<=': 'lte'
          };
          return { column: match[1], operator: operatorMap[match[2]] || 'eq', value: match[3].replace(/::uuid$/i, '') };
        }
        
        return null;
      };
      
      // Check if we have OR conditions
      if (/\s+OR\s+/i.test(whereClause)) {
        // Split by OR and process each OR group
        const orGroups = whereClause.split(/\s+OR\s+/i);
        const orConditions = orGroups.map(group => {
          // Each OR group might have AND conditions
          if (/\s+AND\s+/i.test(group)) {
            const andConditions = group.split(/\s+AND\s+/i);
            const parsedConditions = andConditions.map(parseCondition).filter(c => c !== null);
            return parsedConditions;
          } else {
            const parsed = parseCondition(group);
            return parsed ? [parsed] : [];
          }
        }).filter(g => g.length > 0);
        
        // Apply OR filter - Supabase doesn't have direct OR support, so we need to use .or()
        if (orConditions.length > 0) {
          const orString = orConditions.map(andGroup => {
            if (andGroup.length === 1) {
              const cond = andGroup[0];
              return `${cond.column}.${cond.operator}.${cond.value}`;
            } else {
              // Multiple AND conditions in this OR group
              return `and(${andGroup.map(c => `${c.column}.${c.operator}.${c.value}`).join(',')})`;
            }
          }).join(',');
          
          supabaseQuery = supabaseQuery.or(orString);
        }
      } else {
        // Only AND conditions - apply each one
        const andConditions = whereClause.split(/\s+AND\s+/i);
        andConditions.forEach(condition => {
          const parsed = parseCondition(condition);
          if (parsed) {
            supabaseQuery = (supabaseQuery as any)[parsed.operator](parsed.column, parsed.value);
          }
        });
      }
    }
    
    // Add ORDER BY
    if (orderClause) {
      const [column, direction] = orderClause.split(/\s+/);
      supabaseQuery = supabaseQuery.order(column, { 
        ascending: !direction || direction.toUpperCase() === 'ASC' 
      });
    }
    
    // Add pagination
    supabaseQuery = supabaseQuery.range(offsetValue, offsetValue + limitValue - 1);

    const { data, error } = await supabaseQuery;
    
    if (error) {
      return { columns: [], rows: [], errors: [error.message] };
    }
    
    if (!data || data.length === 0) {
      return { columns: [], rows: [], errors: [] };
    }

    // Extract columns - respect the SELECT clause including JSONB extractions
    let columns: string[];
    if (selectClause === '*') {
      // Select all columns
      columns = Object.keys(data[0]);
    } else {
      // Parse the SELECT clause to get exact column names/aliases
      columns = selectClause.split(',').map(col => {
        const trimmed = col.trim();
        // Handle JSONB with alias: custom_config->>'weightage' as weight
        const jsonbAliasMatch = trimmed.match(/\w+->>'?\w+'?\s+(?:as\s+)?(\w+)/i);
        if (jsonbAliasMatch) {
          return jsonbAliasMatch[1]; // Return the alias
        }
        // Handle regular aliases: column as alias
        const aliasMatch = trimmed.match(/^(.+?)\s+(?:as\s+)?(\w+)$/i);
        if (aliasMatch) {
          return aliasMatch[2]; // Return the alias
        }
        // Handle JSONB without alias: custom_config->>'weightage'
        const jsonbMatch = trimmed.match(/(\w+)->>'(\w+)'/);
        if (jsonbMatch) {
          return trimmed; // Keep the full expression as column name
        }
        return trimmed;
      });
    }
    
    // Convert data to rows format - handle JSONB extractions client-side
    const rows = data.map(row => {
      if (selectClause === '*') {
        return columns.map(col => row[col]);
      } else {
        // For specific columns, evaluate each expression
        return columns.map((col, idx) => {
          const selectExpr = selectClause.split(',')[idx].trim();
          
          // Check for JSONB extraction with or without alias
          const jsonbMatch = selectExpr.match(/(\w+)->>'(\w+)'(?:\s+(?:as\s+)?(\w+))?/i);
          if (jsonbMatch) {
            const [, columnName, key] = jsonbMatch;
            // Extract from the JSONB object
            const jsonbValue = row[columnName];
            if (jsonbValue && typeof jsonbValue === 'object') {
              return jsonbValue[key];
            }
            return null;
          }
          
          // Check for regular aliases
          const aliasMatch = selectExpr.match(/^(.+?)\s+(?:as\s+)?(\w+)$/i);
          if (aliasMatch && !/->>/.test(selectExpr)) {
            const columnName = aliasMatch[1].trim();
            return row[columnName];
          }
          
          // Simple column (no alias, no JSONB operation)
          return row[col];
        });
      }
    });
    
    return { columns, rows, errors: [] };
    
  } catch (error) {
    console.error('System table query error:', error);
    return { 
      columns: [], 
      rows: [], 
      errors: [error instanceof Error ? error.message : 'Unknown error executing system table query'] 
    };
  }
}

/**
 * Execute the user query using Supabase and client-side processing
 */
export async function executeUserQuery(
  userInput: string,
  loopContext?: LoopContext,
  options: { currentRecord?: CurrentRecordContext; dryRun?: boolean } = {},
): Promise<QueryResult> {
  const open = options.currentRecord;
  if (open && canCalculate(userInput) && tryAnalyze(userInput)!.calc.formId === open.formId) {
    try {
      const calc = await previewCalculation(userInput, open.formId, open.submissionId, open.values);
      if (calc.record.id && !options.dryRun && !sameValue(calc.record.submission_data[calc.fieldId], calc.value)) {
        await writeChanges(calc.record.id, open.formId, { [calc.fieldId]: calc.value }, calc.record.submission_data);
      }
      return { columns: ['Calculated value'], rows: [[calc.display]], errors: [], assignments: [{ fieldId: calc.fieldId, value: calc.value }] };
    } catch (err) {
      return { columns: [], rows: [], errors: [err instanceof Error ? err.message : String(err)] };
    }
  }

  // Initialize loop context if not provided
  if (!loopContext) {
    loopContext = createLoopContext();
  }

  let updateOptions: Record<string, QueryOption[]> = {};
  if (/^\s*UPDATE\s+FORM\s/i.test(userInput) && /\b(OPTION|USER|GROUP)\s*\(/i.test(userInput)) {
    const ids = optionFieldIds(userInput);
    const optionsByField: Record<string, QueryOption[]> = {};
    if (ids.length) {
      const { data } = await supabase.from('form_fields').select('id, options').in('id', ids);
      (data || []).forEach(f => { optionsByField[f.id] = queryOptions(f.options); });
    }
    try {
      const resolved = resolveValueRefs(userInput, optionsByField);
      if (usesUpdateSubqueries(userInput)) updateOptions = optionsByField;
      else userInput = resolved;
    } catch (err) {
      return { columns: [], rows: [], errors: [err instanceof Error ? err.message : String(err)] };
    }
  }

  const { sql, errors: parseErrors } = parseUserQuery(userInput)
  if (parseErrors.length) {
    return { columns: [], rows: [], errors: parseErrors }
  }

  try {
    console.log('Executing SQL:', sql);

    // Handle CREATE FUNCTION
    if (sql?.startsWith('-- CREATE_FUNCTION')) {
      try {
        const functionDef = sql.replace('-- CREATE_FUNCTION\n', '');
        userFunctionRegistry.createFunction(functionDef);
        return {
          columns: ['Status'],
          rows: [['Function created successfully']],
          errors: []
        };
      } catch (error) {
        return {
          columns: [],
          rows: [],
          errors: [error instanceof Error ? error.message : 'Failed to create function']
        };
      }
    }

    // Handle DECLARE statements
    if (sql?.startsWith('-- DECLARE')) {
      try {
        const declareStmt = sql.replace('-- DECLARE\n', '');
        executeDeclare(declareStmt, loopContext);
        return {
          columns: ['Status'],
          rows: [['Variable declared']],
          errors: []
        };
      } catch (error) {
        return {
          columns: [],
          rows: [],
          errors: [error instanceof Error ? error.message : 'Failed to declare variable']
        };
      }
    }

    // Handle SET statements
    if (sql?.startsWith('-- SET')) {
      try {
        const setStmt = sql.replace('-- SET\n', '');
        executeSet(setStmt, loopContext);
        const varMatch = setStmt.match(/@(\w+)/);
        const varName = varMatch ? varMatch[1] : 'variable';
        const value = loopContext.variables.get(varName);
        return {
          columns: ['Variable', 'Value'],
          rows: [[`@${varName}`, String(value)]],
          errors: []
        };
      } catch (error) {
        return {
          columns: [],
          rows: [],
          errors: [error instanceof Error ? error.message : 'Failed to set variable']
        };
      }
    }

    // Handle IF-ELSE statements
    if (sql?.startsWith('-- IF_ELSE')) {
      try {
        const ifStmt = sql.replace('-- IF_ELSE\n', '');
        const results = executeIfElse(ifStmt, loopContext, (statements, ctx) => {
          const blockResults: any[] = [];
          for (const stmt of statements) {
            // Handle SET in IF block
            if (/^SET\s+@/i.test(stmt)) {
              executeSet(stmt, ctx);
            }
          }
          return blockResults;
        });
        
        // Return loop context variables as result
        const varColumns = ['Variable', 'Value'];
        const varRows = Array.from(loopContext.variables.entries()).map(([key, value]) => [
          `@${key}`,
          String(value)
        ]);
        
        return {
          columns: varColumns,
          rows: varRows,
          errors: []
        };
      } catch (error) {
        return {
          columns: [],
          rows: [],
          errors: [error instanceof Error ? error.message : 'Failed to execute IF statement']
        };
      }
    }

    // Handle WHILE loops
    if (sql?.startsWith('-- WHILE_LOOP')) {
      try {
        const whileStmt = sql.replace('-- WHILE_LOOP\n', '');
        const results = executeWhileLoop(whileStmt, loopContext, (statements, ctx) => {
          const blockResults: any[] = [];
          for (const stmt of statements) {
            // Handle SET in loop body
            if (/^SET\s+@/i.test(stmt)) {
              executeSet(stmt, ctx);
            }
          }
          return blockResults;
        });
        
        // Return loop context variables as result
        const varColumns = ['Variable', 'Final Value'];
        const varRows = Array.from(loopContext.variables.entries()).map(([key, value]) => [
          `@${key}`,
          String(value)
        ]);
        
        return {
          columns: varColumns,
          rows: varRows,
          errors: []
        };
      } catch (error) {
        return {
          columns: [],
          rows: [],
          errors: [error instanceof Error ? error.message : 'Failed to execute loop']
        };
      }
    }
    
    // Handle INSERT queries (with or without INTO/FORM keywords)
    if (sql?.match(/^INSERT\s+(?:INTO\s+)?(?:FORM\s+)?/i)) {
      return await executeInsertQuery(sql, loopContext);
    }

    // Handle UPDATE queries differently
    if (sql?.startsWith('UPDATE')) {
      return await executeUpdateQuery(sql, options.currentRecord, updateOptions)
    }

    // Check if this is a CTE query
    if (sql?.includes('-- CTE_QUERY')) {
      return await executeCTEQuery(sql.replace('-- CTE_QUERY\n', ''));
    }

    // Check if this is a system table query
    if (sql?.includes('-- SYSTEM_TABLE_QUERY')) {
      return await executeSystemTableQuery(sql.replace('-- SYSTEM_TABLE_QUERY\n', ''));
    }
    
    // Extract query metadata from SQL comment
    const metadataMatch = sql.match(/-- QUERY_METADATA: (.+)\n/);
    if (!metadataMatch) {
      return { columns: [], rows: [], errors: ['Failed to parse query metadata'] };
    }
    
    const metadata = JSON.parse(metadataMatch[1]);
    const { formUuid, tableAlias, limitExpr, offsetExpr, isDistinct, joins } = metadata;
    let { selectExpr, whereExpr, groupByExpr, havingExpr, orderByExpr } = metadata;

    const recordRefs = currentRecordRefs(userInput);
    let recordContext: Awaited<ReturnType<typeof loadCurrentRecordRow>> | null = null;
    const linkedFields: Record<string, { reverseFieldId?: string; ids: Set<string> }> = {};
    if (usesCurrentRecord(userInput)) {
      if (!options.currentRecord) {
        return { columns: [], rows: [], errors: ['CURRENT() and LINKED() can only be used in a form\'s SQL Query Field.'] };
      }
      recordContext = await loadCurrentRecordRow(options.currentRecord);
      if (recordRefs.linked.length) {
        const { data: refFields } = await supabase
          .from('form_fields')
          .select('id, field_type, custom_config')
          .in('id', recordRefs.linked);
        for (const id of recordRefs.linked) {
          const ref = (refFields || []).find(f => f.id === id);
          let cfg: any = ref?.custom_config || {};
          if (typeof cfg === 'string') { try { cfg = JSON.parse(cfg); } catch { cfg = {}; } }
          linkedFields[id] = {
            reverseFieldId: ref?.field_type === 'child-cross-reference' ? cfg.parentFieldId : undefined,
            ids: crossRefIds(recordContext.submission_data[id]),
          };
        }
      }
      selectExpr = rewriteCurrentRecordRefs(selectExpr);
      whereExpr = rewriteCurrentRecordRefs(whereExpr);
      groupByExpr = rewriteCurrentRecordRefs(groupByExpr);
      havingExpr = rewriteCurrentRecordRefs(havingExpr);
      orderByExpr = rewriteCurrentRecordRefs(orderByExpr);
    }

    // submission_id in rows is the readable reference, so map a stored record UUID onto it.
    if (options.currentRecord?.submissionId && whereExpr.includes(options.currentRecord.submissionId)) {
      recordContext = recordContext || await loadCurrentRecordRow(options.currentRecord);
      if (recordContext.submission_ref_id) {
        whereExpr = whereExpr.split(`'${options.currentRecord.submissionId}'`).join(`'${recordContext.submission_ref_id}'`);
      }
    }
    
    // Fetch only the submissions this query can match.
    const { data: submissions, error: submissionsError } = await loadSelectRecords(
      userInput,
      formUuid,
      recordContext && options.currentRecord ? { ...recordContext, form_id: options.currentRecord.formId } : undefined,
    );
    
    if (submissionsError) {
      return { columns: [], rows: [], errors: [submissionsError.message] };
    }
    
    if (!submissions || submissions.length === 0) {
      return { columns: [], rows: [], errors: [] };
    }
    
    // Fetch form fields to get weightage values for WEIGHTED_VALUE function
    const formFields: any[] = await cachedRead(`fields:${formUuid}`, async () => {
      const { data } = await supabase
        .from('form_fields')
        .select('id, label, custom_config, field_type')
        .eq('form_id', formUuid)
        .order('field_order', { ascending: true });
      return data || [];
    }, 30_000);
    
    // Build field metadata for WEIGHTED_VALUE support
    const fieldMetadata: Record<string, any> = {};
    if (formFields) {
      formFields.forEach(field => {
        // Parse custom_config if it's a string
        let customConfig: Record<string, any> | null = null;
        if (field.custom_config) {
          if (typeof field.custom_config === 'string') {
            try {
              customConfig = JSON.parse(field.custom_config);
            } catch (e) {
              console.error('Failed to parse custom_config:', field.custom_config);
            }
          } else {
            customConfig = field.custom_config as Record<string, any>;
          }
        }
        
        const weightage = customConfig?.weightage || 1;
        // Map by both field ID and label for flexible lookup
        fieldMetadata[field.id] = { label: field.label, weightage };
        fieldMetadata[field.label] = { id: field.id, weightage };
      });
    }
    
    // Resolve submitted_by UUIDs to user emails / names
    const submitterIds = Array.from(new Set(
      submissions.map(s => s.submitted_by).filter((v): v is string => !!v)
    ));
    const submitterMap: Record<string, string> = {};
    if (submitterIds.length > 0) {
      const profiles: any[] = await cachedRead(`users:${submitterIds.sort().join(',')}`, async () => {
        const { data } = await supabase
          .from('user_profiles')
          .select('id, email, first_name, last_name')
          .in('id', submitterIds);
        return data || [];
      }, 30_000);
      (profiles || []).forEach(p => {
        const name = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
        submitterMap[p.id] = name || p.email || p.id;
      });
    }
    
    // Expand SELECT * to all form fields
    let expandedSelectExpr = selectExpr;
    if (selectExpr.trim() === '*') {
      if (formFields && formFields.length > 0) {
        // Filter to only include actual input fields (exclude display-only fields)
        const nonInputFieldTypes = ['label', 'divider', 'heading', 'paragraph', 'html', 'image'];
        const inputFields = formFields.filter(field => !nonInputFieldTypes.includes(field.field_type));
        
        if (inputFields.length > 0) {
          // Create SELECT expression with all input field IDs
          expandedSelectExpr = inputFields.map(field => `FIELD("${field.id}")`).join(', ');
        } else {
          // No input fields - just show system columns
          expandedSelectExpr = 'submission_id, submission_ref_id, submitted_by, submitted_at';
        }
      } else {
        // No fields defined - just show system columns
        expandedSelectExpr = 'submission_id, submission_ref_id, submitted_by, submitted_at';
      }
    }
    
    // Debug logging removed for production
    
    // Transform submissions into rows with flattened field access
    // Apply optional table alias prefix
    const primaryAlias = tableAlias || null;
    let rows = submissions.map(sub => {
      const baseRow: Record<string, any> = {
        // Stable aliases for identifiers
        submission_id: sub.submission_ref_id || sub.id,
        submission_ref_id: sub.submission_ref_id,
        id: sub.id,
        submitted_by: sub.submitted_by ? (submitterMap[sub.submitted_by] || sub.submitted_by) : null,
        submitted_at: sub.submitted_at,
        ...(sub.submission_data as Record<string, any>)
      };
      
      // If there's a table alias, also add prefixed versions
      if (primaryAlias) {
        Object.keys(sub.submission_data as Record<string, any>).forEach(key => {
          baseRow[`${primaryAlias}.${key}`] = (sub.submission_data as Record<string, any>)[key];
        });
        baseRow[`${primaryAlias}.submission_id`] = sub.submission_ref_id || sub.id;
        baseRow[`${primaryAlias}.submission_ref_id`] = sub.submission_ref_id;
      }
      
      return baseRow;
    });
    
    // Apply JOINs if present
    if (joins && Array.isArray(joins) && joins.length > 0) {
      for (const join of joins) {
        try {
          // Fetch submissions from the joined form
          const { data: joinedSubmissions, error: joinError } = await supabase
            .from('form_submissions')
            .select('*')
            .eq('form_id', join.formUuid);
          
          if (joinError) {
            console.error('JOIN fetch error:', joinError);
            continue;
          }
          
          if (!joinedSubmissions || joinedSubmissions.length === 0) {
            // For INNER JOIN, no results means empty result set
            if (join.joinType === 'inner') {
              rows = [];
            }
            continue;
          }
          
          const { data: joinedFields } = await supabase
            .from('form_fields')
            .select('id, label')
            .eq('form_id', join.formUuid);
          (joinedFields || []).forEach(field => {
            if (!fieldMetadata[field.id]) fieldMetadata[field.id] = { label: field.label, weightage: 1 };
          });

          // Transform joined submissions
          const joinAlias = join.alias || join.formUuid.substring(0, 8);
          const joinedRows = joinedSubmissions.map(sub => ({
            submission_id: sub.submission_ref_id || sub.id,
            submission_ref_id: sub.submission_ref_id,
            id: sub.id,
            submitted_by: sub.submitted_by,
            submitted_at: sub.submitted_at,
            ...(sub.submission_data as Record<string, any>)
          }));
          
          // Parse ON condition to extract field references
          // Expected format: FIELD("field1") = alias.FIELD("field2") or similar
          const onCondition = join.onCondition;
          
          // Execute the join based on type
          rows = executeJoin(rows, joinedRows, join.joinType, onCondition, joinAlias, fieldMetadata, join.formUuid !== formUuid);
          
        } catch (err) {
          console.error('Error executing JOIN:', err);
        }
      }
    }
    
    if (recordContext && usesCurrentRecord(userInput)) {
      const ctx = recordContext;
      rows = rows.map(row => {
        const next = { ...row };
        for (const id of recordRefs.current) {
          next[currentKey(id)] = currentValue(ctx.submission_data[id]);
          if (fieldMetadata[id]) fieldMetadata[currentKey(id)] = fieldMetadata[id];
        }
        for (const id of recordRefs.linked) {
          const link = linkedFields[id];
          const matched = link.reverseFieldId
            ? rowIsReferenced(crossRefIds(row[link.reverseFieldId]), { id: ctx.id, submission_ref_id: ctx.submission_ref_id })
            : rowIsReferenced(link.ids, row);
          next[linkedKey(id)] = matched ? 'true' : 'false';
        }
        return next;
      });
      const missing = recordRefs.current.filter(id => !fieldMetadata[id]);
      if (missing.length) {
        const { data: labels } = await supabase.from('form_fields').select('id, label').in('id', missing);
        (labels || []).forEach(f => { fieldMetadata[currentKey(f.id)] = { label: f.label, weightage: 1 }; });
      }
    }

    if (joins?.length) {
      const aliases = new Set<string>([...joins.map((j: any) => j.alias || j.formUuid.substring(0, 8)), ...(tableAlias ? [tableAlias] : [])]);
      const qualify = (expr: string) => expr.replace(/\b(\w+)\.FIELD\s*\(\s*['"]([^'"]+)['"]\s*\)/gi, (match, alias, id) => {
        if (!aliases.has(alias)) return match;
        const key = `${alias}__${id}`;
        if (fieldMetadata[id]) fieldMetadata[key] = fieldMetadata[id];
        return `FIELD("${key}")`;
      });
      expandedSelectExpr = qualify(expandedSelectExpr);
      whereExpr = qualify(whereExpr);
      groupByExpr = qualify(groupByExpr);
      havingExpr = qualify(havingExpr);
      orderByExpr = qualify(orderByExpr);
      rows = rows.map(row => {
        const next = { ...row };
        for (const key of Object.keys(row)) {
          const dot = key.indexOf('.');
          if (dot > 0 && aliases.has(key.slice(0, dot))) next[`${key.slice(0, dot)}__${key.slice(dot + 1)}`] = row[key];
        }
        return next;
      });
    }

    const optionIds = optionFieldIds(userInput);
    const optionsByField: Record<string, QueryOption[]> = {};
    if (optionIds.length) {
      const { data: optionFields } = await supabase.from('form_fields').select('id, options').in('id', optionIds);
      (optionFields || []).forEach(f => { optionsByField[f.id] = queryOptions(f.options); });
    }
    expandedSelectExpr = resolveValueRefs(expandedSelectExpr, optionsByField);
    whereExpr = resolveValueRefs(whereExpr, optionsByField);
    havingExpr = resolveValueRefs(havingExpr, optionsByField);

    // Apply WHERE filter
    if (whereExpr) {
      // Check if WHERE contains a subquery
      if (whereExpr.includes('SELECT')) {
        // Handle subquery - extract and execute it first
        const subqueryMatch = whereExpr.match(/submission_id\s*=\s*\(([\s\S]+)\)/i);
        if (subqueryMatch) {
          try {
            const subqueryResult = await executeSubquery(subqueryMatch[1], loopContext);
            if (subqueryResult && subqueryResult.rows.length > 0 && subqueryResult.rows[0].length > 0) {
              const targetRefId = subqueryResult.rows[0][0];
              rows = rows.filter(row => row.submission_id === targetRefId);
            } else {
              rows = []; // No matching subquery result
            }
          } catch (e) {
            console.error('Subquery execution error:', e);
            return { columns: [], rows: [], errors: ['Failed to execute subquery: ' + (e instanceof Error ? e.message : String(e))] };
          }
        }
      } else {
        // Regular WHERE evaluation
        const comparedFields = [...whereExpr.matchAll(/FIELD\s*\(\s*['"]([^'"]+)['"]\s*\)/gi)].map(m => m[1]);
        rows = rows.filter(row => {
          try {
            let subject = row;
            let whereCondition = whereExpr;
            if (comparedFields.length) {
              subject = { ...row };
              for (const id of comparedFields) {
                const baseId = id.slice(-36);
                if (optionsByField[baseId]) subject[id] = normalizeOptionValue(row[id], optionsByField[baseId]);
              }
              whereCondition = resolveMultiValueConditions(whereExpr, subject);
              for (const id of comparedFields) {
                const raw = subject[id];
                const v = raw !== null && typeof raw === 'object' ? currentValue(raw) : raw ?? null;
                // An empty current value should not equal other empty values.
                const emptyCheck = new RegExp(`FIELD\\("${id}"\\)\\s+IS\\s`, 'i').test(whereExpr);
                subject[id] = v === null && id.startsWith('__current_') && !emptyCheck ? '__no_current_value__' : v;
              }
            }
            const condition = evaluateWhereCondition(whereCondition, subject, true);
            return Boolean(condition);
          } catch (e) {
            console.error('WHERE evaluation error:', e);
            return false;
          }
        });
      }
    }
    
    // Parse SELECT expressions
    const selectParts = parseSelectExpressions(expandedSelectExpr);
    const isAggregateQuery = selectParts.some(p => p.isAggregate);
    
    // Generate column headers - replace field IDs with labels
    const columns = selectParts.map(part => {
      // Check if the alias is a field ID (UUID format)
      const isFieldId = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(part.alias);
      
      if ((isFieldId || part.alias.includes('__')) && fieldMetadata[part.alias]) {
        // Replace field ID with field label
        return fieldMetadata[part.alias].label;
      }
      
      return part.alias;
    });
    
    // Apply GROUP BY if present
    let groupedRows: any[] = [];
    if (groupByExpr) {
      const groupByFields = groupByExpr.split(',').map(f => f.trim());
      const groups = new Map<string, any[]>();
      
      rows.forEach(row => {
        const groupKey = groupByFields.map(field => {
          const fieldValue = evaluateFieldReference(field, row);
          return String(fieldValue ?? '');
        }).join('|||');
        
        if (!groups.has(groupKey)) {
          groups.set(groupKey, []);
        }
        groups.get(groupKey)!.push(row);
      });
      
      // Create grouped rows
      groups.forEach(groupRows => {
        groupedRows.push(groupRows);
      });
    } else if (isAggregateQuery) {
      // Treat entire dataset as one group for aggregates without GROUP BY
      groupedRows = [rows];
    } else {
      // No grouping
      groupedRows = rows.map(r => [r]);
    }
    
    // Evaluate SELECT expressions for each group
    const resultRows: any[][] = [];
    
    groupedRows.forEach(groupRows => {
      const row: any[] = [];
      selectParts.forEach(part => {
        if (part.isAggregate) {
          // Evaluate aggregate function
          let values: any[];
          
          if (part.fieldRef === '*') {
            // COUNT(*) - count all rows
            values = groupRows;
          } else {
            // Extract field values from each row
            values = groupRows.map(r => evaluateFieldReference(part.fieldRef, r));
          }
          
          const result = (aggregateFunctions as any)[part.func.toUpperCase()](values);
          row.push(result);
        } else if (part.jsonPath && part.fieldRef) {
          // Handle JSON path extraction
          const firstRow = groupRows[0];
          const fieldValue = firstRow[part.fieldRef];
          
          try {
            // Parse the field value as JSON if it's a string
            let jsonData = typeof fieldValue === 'string' ? JSON.parse(fieldValue) : fieldValue;
            
            // Process the JSON path: -> 0 ->> 'submission_ref_id'
            const pathMatch = part.jsonPath.match(/->?\s*(\d+)\s*-?>>\s*['""]([^'"\"]+)['"\"]/);
            if (pathMatch) {
              const arrayIndex = parseInt(pathMatch[1], 10);
              const key = pathMatch[2];
              
              if (Array.isArray(jsonData) && jsonData[arrayIndex]) {
                row.push(jsonData[arrayIndex][key] || null);
              } else {
                row.push(null);
              }
            } else {
              row.push(null);
            }
          } catch (e) {
            console.error('Failed to parse JSON path:', e);
            row.push(null);
          }
        } else {
          // Evaluate expression for first row in group
          const firstRow = groupRows[0];
          const result = evaluateSelectExpression(part.expr, firstRow, fieldMetadata);
          row.push(result);
        }
      });
      resultRows.push(row);
    });
    
    // Apply HAVING filter (after GROUP BY)
    let filteredResults = resultRows;
    if (havingExpr && groupByExpr) {
      filteredResults = resultRows.filter((row, idx) => {
        try {
          const rowObj: any = {};
          columns.forEach((col, i) => {
            rowObj[col] = row[i];
          });
          return evaluateWhereCondition(havingExpr, rowObj);
        } catch (e) {
          console.error('HAVING evaluation error:', e);
          return false;
        }
      });
    }
    
    // Apply ORDER BY
    if (orderByExpr) {
      // Create a mapping from aliases/field refs to column indices
      const aliasToColIndex: Map<string, number> = new Map();
      selectParts.forEach((part, idx) => {
        // Map by alias (e.g., 'total', 'count', 'avg_score')
        aliasToColIndex.set(part.alias.toLowerCase(), idx);
        // Map by original expression if different
        aliasToColIndex.set(part.expr.toLowerCase(), idx);
        // Map by column name (which might be a label)
        aliasToColIndex.set(columns[idx].toLowerCase(), idx);
      });
      
      const orderParts = orderByExpr.split(',').map(part => {
        const trimmed = part.trim();
        const descMatch = trimmed.match(/^(.+?)\s+(ASC|DESC)$/i);
        if (descMatch) {
          return { field: descMatch[1].trim(), direction: descMatch[2].toUpperCase() };
        }
        return { field: trimmed, direction: 'ASC' };
      });
      
      filteredResults.sort((a, b) => {
        for (const { field, direction } of orderParts) {
          // Try to find column by alias mapping first (case-insensitive)
          let colIndex = aliasToColIndex.get(field.toLowerCase());
          
          // If not found, try exact match with columns array
          if (colIndex === undefined) {
            colIndex = columns.indexOf(field);
            if (colIndex === -1) colIndex = undefined;
          }
          
          // If still not found, try to match FIELD() reference
          if (colIndex === undefined) {
            const fieldMatch = field.match(/FIELD\s*\(\s*['""]?([^'"\"]+)['""]?\s*\)/i);
            if (fieldMatch) {
              const fieldId = fieldMatch[1];
              colIndex = aliasToColIndex.get(fieldId.toLowerCase());
            }
          }
          
          if (colIndex === undefined) continue;
          
          const aVal = a[colIndex];
          const bVal = b[colIndex];
          
          // Improved comparison logic for different types
          let comparison = 0;
          
          // Handle null/undefined values - push them to the end
          if (aVal === null || aVal === undefined) {
            if (bVal !== null && bVal !== undefined) comparison = 1;
          } else if (bVal === null || bVal === undefined) {
            comparison = -1;
          } else if (typeof aVal === 'number' && typeof bVal === 'number') {
            // Numeric comparison
            comparison = aVal - bVal;
          } else {
            // String comparison
            const aStr = String(aVal);
            const bStr = String(bVal);
            comparison = aStr.localeCompare(bStr, undefined, { numeric: true });
          }
          
          if (comparison !== 0) {
            return direction === 'DESC' ? -comparison : comparison;
          }
        }
        return 0;
      });
    }
    
    // Apply DISTINCT
    let distinctResults = filteredResults;
    if (isDistinct) {
      const seen = new Set<string>();
      distinctResults = filteredResults.filter(row => {
        const rowKey = JSON.stringify(row);
        if (seen.has(rowKey)) {
          return false;
        }
        seen.add(rowKey);
        return true;
      });
    }
    
    // Apply LIMIT and OFFSET
    let finalResults = distinctResults;
    const offset = offsetExpr ? parseInt(offsetExpr) : 0;
    const limit = limitExpr ? parseInt(limitExpr) : undefined;
    
    if (offset > 0) {
      finalResults = finalResults.slice(offset);
    }
    if (limit !== undefined) {
      finalResults = finalResults.slice(0, limit);
    }
    
    // Post-process: Replace field IDs with labels in cross-reference data
    let processedResults = await replaceFieldIdsWithLabels(finalResults);
    
    // Post-process: Replace user/group IDs with names in submission-access data
    processedResults = await replaceSubmissionAccessIdsWithNames(processedResults);
    
    return { columns, rows: processedResults, errors: [] };
    
  } catch (err) {
    console.error('Unexpected error:', err);
    const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred';
    return { columns: [], rows: [], errors: [errorMessage] };
  }
}

/**
 * Parse SELECT expressions into structured format
 */
function parseSelectExpressions(selectExpr: string): Array<{
  expr: string;
  alias: string;
  isAggregate: boolean;
  func?: string;
  fieldRef?: string;
  jsonPath?: string;
}> {
  const parts: Array<any> = [];
  const expressions = splitTopLevelCommas(selectExpr);
  
  expressions.forEach(expr => {
    const trimmed = expr.trim();
    
    // Check for alias
    const aliasMatch = trimmed.match(/^(.+?)\s+as\s+(\w+)$/i);
    const actualExpr = aliasMatch ? aliasMatch[1].trim() : trimmed;
    const alias = aliasMatch ? aliasMatch[2] : generateAlias(actualExpr);
    
    // Check for JSON path expressions: (FIELD(...)::jsonb -> 0 ->> 'key') or FIELD(...)::jsonb -> 0 ->> 'key'
    const jsonPathMatch = actualExpr.match(/^\(?\s*FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)\s*::jsonb\s*(.+?)\s*\)?$/i);
    if (jsonPathMatch) {
      parts.push({
        expr: actualExpr,
        alias,
        isAggregate: false,
        fieldRef: jsonPathMatch[1],
        jsonPath: jsonPathMatch[2].trim()
      });
      return;
    }
    
    // Check for aggregate functions - Pattern 1: AGG(FIELD("field-id"))
    const aggFieldMatch = actualExpr.match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)\s*\)$/i);
    if (aggFieldMatch) {
      parts.push({
        expr: actualExpr,
        alias,
        isAggregate: true,
        func: aggFieldMatch[1],
        fieldRef: aggFieldMatch[2]
      });
      return;
    }
    
    // Check for aggregate functions - Pattern 2: COUNT(*)
    const countStarMatch = actualExpr.match(/^COUNT\s*\(\s*\*\s*\)$/i);
    if (countStarMatch) {
      parts.push({
        expr: actualExpr,
        alias,
        isAggregate: true,
        func: 'COUNT',
        fieldRef: '*'
      });
      return;
    }
    
    // Check for aggregate functions - Pattern 3: AGG(field_name) - direct field reference
    const aggDirectMatch = actualExpr.match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*([a-zA-Z0-9_-]+)\s*\)$/i);
    if (aggDirectMatch) {
      parts.push({
        expr: actualExpr,
        alias,
        isAggregate: true,
        func: aggDirectMatch[1],
        fieldRef: aggDirectMatch[2]
      });
      return;
    }
    
    // Non-aggregate expression
    parts.push({
      expr: actualExpr,
      alias,
      isAggregate: false
    });
  });
  
  return parts;
}


/**
 * Execute a JOIN operation between two row sets
 */
function executeJoin(
  leftRows: any[],
  rightRows: any[],
  joinType: string,
  onCondition: string,
  rightAlias: string,
  fieldMetadata: Record<string, any>,
  exposeFields = false
): any[] {
  const result: any[] = [];
  
  // Parse ON condition to extract field references
  // Expected formats: 
  // - FIELD("left-field") = FIELD("right-field")
  // - alias.FIELD("field") = alias2.FIELD("field2")
  // - left-field = right-field
  const parseConditionFields = (condition: string): { leftField: string; rightField: string } | null => {
    // Try FIELD() = FIELD() pattern
    const fieldMatch = condition.match(/FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)\s*=\s*(?:\w+\.)?FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)/i);
    if (fieldMatch) {
      return { leftField: fieldMatch[1], rightField: fieldMatch[2] };
    }
    
    // Try simple field = field pattern
    const simpleMatch = condition.match(/(\w+)\s*=\s*(?:\w+\.)?(\w+)/i);
    if (simpleMatch) {
      return { leftField: simpleMatch[1], rightField: simpleMatch[2] };
    }
    
    return null;
  };
  
  // Cross-reference joins: FIELD("xref") = alias.submission_id or submission_id = alias.FIELD("xref")
  const refField = `FIELD\\s*\\(\\s*['"]([^'"]+)['"]\\s*\\)`;
  const refId = `(?:\\w+\\.)?submission(?:_ref)?_id`;
  const forwardRef = onCondition.match(new RegExp(`^(?:\\w+\\.)?${refField}\\s*=\\s*${refId}$`, 'i'));
  const reverseRef = onCondition.match(new RegExp(`^${refId}\\s*=\\s*(?:\\w+\\.)?${refField}$`, 'i'));
  const isUuid = (key: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(key);
  const mergeRow = (leftRow: any, rightRow: any) => {
    const merged = { ...leftRow };
    Object.keys(rightRow).forEach(key => {
      merged[`${rightAlias}.${key}`] = rightRow[key];
      if (exposeFields && isUuid(key) && !(key in leftRow)) merged[key] = rightRow[key];
    });
    return merged;
  };

  const fields = forwardRef || reverseRef ? { leftField: '', rightField: '' } : parseConditionFields(onCondition);
  if (!fields) {
    console.error('Could not parse JOIN ON condition:', onCondition);
    return leftRows; // Return original rows if can't parse condition
  }
  
  const { leftField, rightField } = fields;
  const matchedRightIds = new Set<string>();
  
  // For each left row, find matching right rows
  leftRows.forEach(leftRow => {
    const leftValue = String(leftRow[leftField] ?? '').toLowerCase();
    const leftRefs = forwardRef ? crossRefIds(leftRow[forwardRef[1]]) : null;
    const matchingRight = rightRows.filter(rightRow => {
      if (leftRefs) return rowIsReferenced(leftRefs, rightRow);
      if (reverseRef) return rowIsReferenced(crossRefIds(rightRow[reverseRef[1]]), leftRow);
      const rightValue = String(rightRow[rightField] ?? '').toLowerCase();
      return leftValue === rightValue && leftValue !== '';
    });
    
    if (matchingRight.length > 0) {
      matchingRight.forEach(rightRow => {
        matchedRightIds.add(rightRow.id);
        // Merge rows with alias prefix for right table
        result.push(mergeRow(leftRow, rightRow));
      });
    } else if (joinType === 'left' || joinType === 'full') {
      // LEFT/FULL JOIN: include left row even without match
      result.push(leftRow);
    }
  });
  
  // For RIGHT/FULL JOIN, add unmatched right rows
  if (joinType === 'right' || joinType === 'full') {
    rightRows.forEach(rightRow => {
      if (!matchedRightIds.has(rightRow.id)) {
        const merged: any = {};
        Object.keys(rightRow).forEach(key => {
          merged[`${rightAlias}.${key}`] = rightRow[key];
        });
        result.push(merged);
      }
    });
  }
  
  return result;
}

/**
 * Evaluate field reference from FIELD() syntax
 */
function evaluateFieldReference(fieldRef: string, row: any): any {
  if (!fieldRef) return null;
  
  // Extract field ID from FIELD('uuid') syntax
  const fieldMatch = fieldRef.match(/FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)/i);
  if (fieldMatch) {
    const value = row[fieldMatch[1]] ?? null;
    return serializeFieldValue(value);
  }
  
  // Handle submission_id alias
  if (fieldRef === 'submission_id') {
    return row.submission_id ?? null;
  }
  
  // Direct field reference
  const value = row[fieldRef] ?? null;
  return serializeFieldValue(value);
}

/**
 * Execute a subquery and return its result
 */
async function executeSubquery(subqueryStr: string, loopContext?: LoopContext): Promise<QueryResult> {
  const subquery = subqueryStr.trim();
  
  // Parse the subquery to extract form_id and WHERE clause
  const subqueryMatch = subquery.match(/SELECT\s+(.+?)\s+FROM\s+['""]?([0-9a-fA-F\-]{36})['""]?\s+WHERE\s+(.+)/is);
  if (!subqueryMatch) {
    throw new Error('Invalid subquery syntax');
  }
  
  const [, selectExpr, formId, whereClause] = subqueryMatch;
  
  // Fetch submissions from the subquery form
  const { data: submissions, error } = await supabase
    .from('form_submissions')
    .select('*')
    .eq('form_id', formId);
  
  if (error) {
    throw new Error(`Subquery failed: ${error.message}`);
  }
  
  if (!submissions || submissions.length === 0) {
    return { columns: [], rows: [], errors: [] };
  }
  
  // Transform to rows with helpful aliases
  let rows = submissions.map(sub => ({
    // Keep a stable "submission_id" alias used by the query engine
    submission_id: sub.submission_ref_id || sub.id,
    // Also expose both raw identifiers for WHERE clauses
    submission_ref_id: sub.submission_ref_id,
    id: sub.id,
    submitted_by: sub.submitted_by,
    submitted_at: sub.submitted_at,
    ...(sub.submission_data as Record<string, any>)
  }));
  
  // Apply WHERE filter - replace submission_id with actual check
  const normalizedWhere = whereClause.replace(/submission_id/g, 'submission_id');
  rows = rows.filter(row => {
    try {
      return evaluateWhereCondition(normalizedWhere, row);
    } catch (e) {
      console.error('Subquery WHERE evaluation error:', e);
      return false;
    }
  });
  
  if (rows.length === 0) {
    return { columns: [], rows: [], errors: [] };
  }
  
  // Evaluate the SELECT expression
  // Handle FIELD() with JSONB operators like: FIELD("uuid")::jsonb -> 0 ->> 'submission_ref_id'
  const fieldMatch = selectExpr.match(/FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)::jsonb\s*(.+)/i);
  
  if (fieldMatch) {
    const [, fieldId, jsonPath] = fieldMatch;
    let fieldValue = rows[0][fieldId];
    
    // If fieldValue is null or undefined, return empty result
    if (fieldValue == null) {
      return { columns: [], rows: [], errors: [] };
    }
    
    // Parse field value if it's a JSON string
    if (typeof fieldValue === 'string') {
      try {
        fieldValue = JSON.parse(fieldValue);
      } catch (e) {
        console.error('Failed to parse field value as JSON:', e);
        return { columns: [], rows: [], errors: ['Failed to parse field value'] };
      }
    }
    
    // Parse JSONB path like: -> 0 ->> 'submission_ref_id'
    let result = fieldValue;
    
    if (jsonPath) {
      const pathParts = jsonPath.trim().match(/(->>?)\s*(\d+|'[^']+')/g);
      if (pathParts) {
        for (const part of pathParts) {
          const [, operator, key] = part.match(/(->>?)\s*(\d+|'([^']+)')/) || [];
          
          if (operator === '->') {
            // Array/object access
            const index = key.replace(/'/g, '');
            result = Array.isArray(result) ? result[parseInt(index)] : result[index];
          } else if (operator === '->>') {
            // Text extraction
            const keyName = key.replace(/'/g, '');
            result = result?.[keyName];
          }
        }
      }
    }
    
    return {
      columns: ['result'],
      rows: [[result]],
      errors: []
    };
  }
  
  // Simple field selection
  const value = evaluateFieldReference(selectExpr.trim(), rows[0]);
  return {
    columns: ['result'],
    rows: [[value]],
    errors: []
  };
}


/**
 * Replace field IDs with their labels in cross-reference data
 */
async function replaceFieldIdsWithLabels(results: any[][]): Promise<any[][]> {
  try {
    // Collect all unique field IDs from cross-reference data in results
    const fieldIds = new Set<string>();
    
    results.forEach(row => {
      row.forEach(cell => {
        if (typeof cell === 'string' && cell.startsWith('[')) {
          try {
            const parsed = JSON.parse(cell);
            if (Array.isArray(parsed)) {
              parsed.forEach(item => {
                if (item && typeof item === 'object') {
                  // Extract field IDs from the object (excluding submission_ref_id and other metadata)
                  Object.keys(item).forEach(key => {
                    // UUID pattern check (8-4-4-4-12 format)
                    if (key.match(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i)) {
                      fieldIds.add(key);
                    }
                  });
                }
              });
            }
          } catch (e) {
            // Not JSON or not cross-reference data, skip
          }
        }
      });
    });
    
    // If no field IDs found, return results as-is
    if (fieldIds.size === 0) {
      return results;
    }
    
    // Fetch field labels from database
    const { data: fields, error } = await supabase
      .from('form_fields')
      .select('id, label')
      .in('id', Array.from(fieldIds));
    
    if (error) {
      console.error('Error fetching field labels:', error);
      return results;
    }
    
    // Create field ID to label mapping
    const fieldIdToLabel = new Map<string, string>();
    fields?.forEach(field => {
      fieldIdToLabel.set(field.id, field.label);
    });
    
    // Replace field IDs with labels in results
    return results.map(row => 
      row.map(cell => {
        if (typeof cell === 'string' && cell.startsWith('[')) {
          try {
            const parsed = JSON.parse(cell);
            if (Array.isArray(parsed)) {
              const updated = parsed.map(item => {
                if (item && typeof item === 'object') {
                  const newItem: any = {};
                  
                  // Add submission_ref_id first if exists
                  if (item.submission_ref_id) {
                    newItem.submission_ref_id = item.submission_ref_id;
                  }
                  
                  // Replace field IDs with labels for other properties
                  Object.keys(item).forEach(key => {
                    if (key !== 'submission_ref_id') {
                      const label = fieldIdToLabel.get(key) || key;
                      newItem[label] = item[key];
                    }
                  });
                  
                  return newItem;
                }
                return item;
              });
              
              return JSON.stringify(updated, null, 2);
            }
          } catch (e) {
            // Not JSON or parsing error, return as-is
          }
        }
        return cell;
      })
    );
  } catch (error) {
    console.error('Error in replaceFieldIdsWithLabels:', error);
    return results;
  }
}

/**
 * Replace user and group IDs with names in submission-access data
 */
async function replaceSubmissionAccessIdsWithNames(results: any[][]): Promise<any[][]> {
  try {
    const userIds = new Set<string>();
    const groupIds = new Set<string>();
    
    // Collect all user and group IDs from submission-access data
    results.forEach(row => {
      row.forEach(cell => {
        if (typeof cell === 'string' && cell.startsWith('{')) {
          try {
            const parsed = JSON.parse(cell);
            if (parsed && typeof parsed === 'object') {
              // Check for users array
              if (Array.isArray(parsed.users)) {
                parsed.users.forEach((id: string) => {
                  if (typeof id === 'string' && id.match(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i)) {
                    userIds.add(id);
                  }
                });
              }
              // Check for groups array
              if (Array.isArray(parsed.groups)) {
                parsed.groups.forEach((id: string) => {
                  if (typeof id === 'string' && id.match(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i)) {
                    groupIds.add(id);
                  }
                });
              }
            }
          } catch (e) {
            // Not JSON or not submission-access data, skip
          }
        }
      });
    });
    
    // If no IDs found, return results as-is
    if (userIds.size === 0 && groupIds.size === 0) {
      return results;
    }
    
    // Fetch user names
    const userIdToName = new Map<string, string>();
    if (userIds.size > 0) {
      const { data: users, error: userError } = await supabase
        .from('user_profiles')
        .select('id, first_name, last_name, email')
        .in('id', Array.from(userIds));
      
      if (!userError && users) {
        users.forEach(user => {
          userIdToName.set(user.id, user.email);
        });
      }
    }
    
    // Fetch group names
    const groupIdToName = new Map<string, string>();
    if (groupIds.size > 0) {
      const { data: groups, error: groupError } = await supabase
        .from('groups')
        .select('id, name')
        .in('id', Array.from(groupIds));
      
      if (!groupError && groups) {
        groups.forEach(group => {
          groupIdToName.set(group.id, group.name);
        });
      }
    }
    
    // Replace IDs with names in results
    return results.map(row => 
      row.map(cell => {
        if (typeof cell === 'string' && cell.startsWith('{')) {
          try {
            const parsed = JSON.parse(cell);
            if (parsed && typeof parsed === 'object') {
              const updated: any = { ...parsed };
              
              // Replace user IDs with names
              if (Array.isArray(updated.users)) {
                updated.users = updated.users.map((id: string) => 
                  userIdToName.get(id) || id
                );
              }
              
              // Replace group IDs with names
              if (Array.isArray(updated.groups)) {
                updated.groups = updated.groups.map((id: string) => 
                  groupIdToName.get(id) || id
                );
              }
              
              return JSON.stringify(updated, null, 2);
            }
          } catch (e) {
            // Not JSON or parsing error, return as-is
          }
        }
        return cell;
      })
    );
  } catch (error) {
    console.error('Error in replaceSubmissionAccessIdsWithNames:', error);
    return results;
  }
}

/**
 * Split comma-separated expressions respecting parentheses
 */
function splitTopLevelCommas(expr: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inQuotes = false;
  let quoteChar = '';
  
  for (let i = 0; i < expr.length; i++) {
    const char = expr[i];
    
    if ((char === "'" || char === '"') && (i === 0 || expr[i - 1] !== '\\')) {
      if (!inQuotes) {
        inQuotes = true;
        quoteChar = char;
      } else if (char === quoteChar) {
        inQuotes = false;
      }
    }
    
    if (!inQuotes) {
      if (char === '(') depth++;
      if (char === ')') depth--;
      
      if (char === ',' && depth === 0) {
        parts.push(current.trim());
        current = '';
        continue;
      }
    }
    
    current += char;
  }
  
  if (current.trim()) {
    parts.push(current.trim());
  }
  
  return parts;
}

/**
 * Generate alias from expression
 */
function generateAlias(expr: string): string {
  // For aggregates, use function name + field
  const aggMatch = expr.match(/^(COUNT|SUM|AVG|MIN|MAX)/i);
  if (aggMatch) {
    return aggMatch[1].toLowerCase();
  }
  
  // For FIELD() references, use the field ID
  const fieldMatch = expr.match(/FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)/i);
  if (fieldMatch) {
    return fieldMatch[1];
  }
  
  // For simple identifiers
  if (/^[a-zA-Z0-9_-]+$/.test(expr)) {
    return expr;
  }
  
  return 'column';
}

/**
 * Execute INSERT query with support for complex operations
 */
async function executeInsertQuery(sql: string, loopContext?: LoopContext): Promise<QueryResult> {
  try {
    // Parse INSERT statement - handle nested parentheses in FIELD() syntax
    // First, find the form ID
    const formIdMatch = sql.match(/INSERT\s+(?:INTO\s+)?(?:FORM\s+)?(['""]?[0-9a-fA-F\-]{36}['""]?)/i);
    
    if (!formIdMatch) {
      return {
        columns: [],
        rows: [],
        errors: ['Invalid INSERT syntax. Form ID not found. Use: INSERT INTO form_id (field1, field2) VALUES (value1, value2)']
      };
    }

    const formId = formIdMatch[1].replace(/['"]/g, ''); // Remove quotes from form ID
    
    // Find columns part - handle nested parentheses
    let columnsPart = '';
    let columnsMatch = sql.match(/\(([^)]*(?:\([^)]*\)[^)]*)*)\)\s+(?:VALUES|SELECT)/i);
    if (columnsMatch) {
      columnsPart = columnsMatch[1];
    }
    
    console.log('INSERT Query Debug:', { formId, columnsPart });
    
    // Check if this is VALUES or SELECT
    const isSelect = /SELECT/i.test(sql);
    let valuesPart = '';
    let selectPart = '';
    
    if (isSelect) {
      const selectMatch = sql.match(/SELECT\s+(.+)$/is);
      if (selectMatch) {
        selectPart = selectMatch[1];
      }
    } else {
      // Extract VALUES part - handle nested parentheses
      const valuesMatch = sql.match(/VALUES\s*\(([^)]*(?:\([^)]*\)[^)]*)*)\)/i);
      if (valuesMatch) {
        valuesPart = valuesMatch[1];
      }
      console.log('VALUES Debug:', { valuesPart });
    }

    // Get form fields for validation
    const { data: formFields, error: fieldsError } = await supabase
      .from('form_fields')
      .select('*')
      .eq('form_id', formId);

    if (fieldsError || !formFields) {
      return {
        columns: [],
        rows: [],
        errors: [`Form not found or error loading fields: ${fieldsError?.message}`]
      };
    }

    // Create field mapping (support both labels and IDs)
    const fieldMap = new Map<string, string>(formFields.map(f => [String(f.label).toLowerCase(), String(f.id)]));
    const fieldIdSet = new Set(formFields.map(f => f.id));
    
    // Helper function to resolve field ID from name, ID, or FIELD() syntax
    const resolveFieldId = (columnName: string): string | undefined => {
      // Check if it uses FIELD() syntax
      const fieldMatch = columnName.match(/FIELD\s*\(\s*['""]([0-9a-fA-F\-]{36})['"\"]\s*\)/i);
      if (fieldMatch) {
        return fieldMatch[1]; // Return the UUID directly
      }
      
      // Check if it's already a valid UUID (field ID)
      if (fieldIdSet.has(columnName)) {
        return columnName;
      }
      // Otherwise, treat it as a field label
      return fieldMap.get(columnName.toLowerCase());
    };
    
    let insertData: any[] = [];

    if (selectPart) {
      // INSERT with SELECT - execute the SELECT query first
      const selectResult = await executeUserQuery(`SELECT ${selectPart}`, loopContext);
      
      if (selectResult.errors && selectResult.errors.length > 0) {
        return {
          columns: [],
          rows: [],
          errors: [`Error in SELECT clause: ${selectResult.errors.join(', ')}`]
        };
      }

      // Map SELECT results to insert data
      const columns = columnsPart ? columnsPart.split(',').map(c => c.trim()) : selectResult.columns;
      
      for (const row of selectResult.rows) {
        const submissionData: Record<string, any> = {};
        
        columns.forEach((col, idx) => {
          const fieldId = resolveFieldId(col);
          if (fieldId) {
            submissionData[fieldId] = Array.isArray(row) ? row[idx] : Object.values(row)[idx];
          }
        });
        
        insertData.push(submissionData);
      }
    } else if (valuesPart) {
      // INSERT with VALUES
      const columns = columnsPart ? columnsPart.split(',').map(c => c.trim()) : [];
      const values = splitTopLevelCommas(valuesPart);

      if (columns.length === 0) {
        return {
          columns: [],
          rows: [],
          errors: ['Column names are required for INSERT with VALUES']
        };
      }

      const submissionData: Record<string, any> = {};

      for (let i = 0; i < columns.length; i++) {
        const column = columns[i];
        let value = values[i] ? values[i].trim() : '';

        // Handle FIELD() references
        if (value.match(/FIELD\s*\(/i)) {
          const fieldMatch = value.match(/FIELD\s*\(\s*['"]([^'"]+)['"]\s*(?:,\s*['"]([^'"]+)['"]\s*)?\)/i);
          if (fieldMatch) {
            const sourceFormId = fieldMatch[2] || formId;
            const sourceFieldLabel = fieldMatch[1];
            
            // Fetch the latest submission value
            const { data: submissions } = await supabase
              .from('form_submissions')
              .select('submission_data')
              .eq('form_id', sourceFormId)
              .order('submitted_at', { ascending: false })
              .limit(1);

            if (submissions && submissions.length > 0) {
              const sourceField = formFields.find(f => f.label.toLowerCase() === sourceFieldLabel.toLowerCase());
              if (sourceField) {
                value = submissions[0].submission_data[sourceField.id] || '';
              }
            }
          }
        } else {
          // Remove quotes and evaluate expressions
          value = value.replace(/^['"]|['"]$/g, '');
          
          // Handle loop variables
          if (loopContext && value.startsWith('@')) {
            const varName = value.substring(1);
            value = loopContext.variables.get(varName) || value;
          }
          
          // Handle arithmetic expressions
          if (value.match(/[\+\-\*\/]/) && !isNaN(eval(value.replace(/@/g, '')))) {
            try {
              value = eval(value.replace(/@/g, '')).toString();
            } catch (e) {
              // Keep original value if eval fails
            }
          }
        }

        const fieldId = resolveFieldId(column);
        if (fieldId) {
          submissionData[fieldId] = value;
        }
      }

      insertData.push(submissionData);
    }

    // Insert all records
    const results = [];
    for (const data of insertData) {
      const { data: submission, error: insertError } = await supabase
        .from('form_submissions')
        .insert({
          form_id: formId,
          submission_data: data,
          submitted_by: (await supabase.auth.getUser()).data.user?.id || 'system'
        })
        .select()
        .single();

      if (insertError) {
        results.push({ status: 'error', error: insertError.message });
      } else {
        results.push({ status: 'success', id: submission.id });
      }
    }

    const successCount = results.filter(r => r.status === 'success').length;
    const errorCount = results.filter(r => r.status === 'error').length;

    return {
      columns: ['Status', 'Records Inserted', 'Errors'],
      rows: [[
        'Completed',
        successCount.toString(),
        errorCount.toString()
      ]],
      errors: errorCount > 0 ? results.filter(r => r.status === 'error').map(r => r.error) : []
    };

  } catch (error) {
    return {
      columns: [],
      rows: [],
      errors: [`INSERT failed: ${error instanceof Error ? error.message : String(error)}`]
    };
  }
}

interface UpdateTargetRow {
  id?: string;
  submission_ref_id?: string;
  submission_data: Record<string, any>;
  isCurrentRecord?: boolean;
}

/**
 * The record open in the form. UPDATE FORM queries that use @submission_id are evaluated
 * against these values, so unsaved edits and new records are calculated too.
 */
export interface CurrentRecordContext {
  formId: string;
  submissionId?: string;
  values: Record<string, any>;
}

export interface UpdateAssignment {
  fieldId: string;
  value: any;
}

async function loadCurrentRecordRow(current: CurrentRecordContext): Promise<UpdateTargetRow> {
  let stored: { id: string; submission_ref_id?: string; submission_data: Record<string, any> } | null = null;
  if (current.submissionId) {
    const { data } = await supabase
      .from('form_submissions')
      .select('id, submission_data, submission_ref_id')
      .eq('id', current.submissionId)
      .eq('form_id', current.formId)
      .maybeSingle();
    stored = data || null;
  }
  return {
    id: stored?.id,
    submission_ref_id: stored?.submission_ref_id,
    submission_data: { ...(stored?.submission_data || {}), ...current.values },
    isCurrentRecord: true,
  };
}

function sameStoredValue(a: unknown, b: unknown): boolean {
  const normalize = (value: unknown) => (value === null || value === undefined ? '' : JSON.stringify(value));
  return normalize(a) === normalize(b) || String(a ?? '') === String(b ?? '');
}

/** Rows an UPDATE FORM statement applies to when it does not target the open record. */
async function selectUpdateTargets(
  formId: string,
  whereClause: string,
): Promise<{ rows: UpdateTargetRow[] } | { error: string }> {
  // Fetch all matching submissions based on WHERE clause
  let query = supabase
    .from('form_submissions')
    .select('id, submission_data, submission_ref_id')
    .eq('form_id', formId);

  // Apply WHERE filter for submission_ref_id or submission_id (both map to submission_ref_id column)
  const submissionIdMatch = whereClause.match(/(?:submission_ref_id|submission_id)\s+(=|!=)\s+'([^']+)'/i);
  console.log('  - Regex match result:', submissionIdMatch);
  
  if (submissionIdMatch) {
    const operator = submissionIdMatch[1];
    const submissionId = submissionIdMatch[2];
    console.log('  - Matched operator:', operator);
    console.log('  - Matched submission ID:', submissionId);
    if (operator === '=') {
      query = query.eq('submission_ref_id', submissionId);
    } else {
      query = query.neq('submission_ref_id', submissionId);
    }
  } else {
    console.log('  - ⚠️ WHERE clause did not match submission_id pattern');
  }

  const { data: submissions, error: fetchError } = await query;

  console.log('  - Query result:');
  console.log('    - Error:', fetchError);
  console.log('    - Submissions found:', submissions?.length || 0);
  if (submissions && submissions.length > 0) {
    console.log('    - First submission ref_id:', submissions[0].submission_ref_id);
  }

  if (fetchError) {
    return { error: fetchError.message };
  }

  if (!submissions || submissions.length === 0) {
    return { error: 'No submissions found matching the WHERE clause' };
  }

  // Filter submissions based on FIELD() conditions or boolean literals
  let filteredSubmissions = submissions;
  
  // Check for boolean literals (TRUE/FALSE)
  if (whereClause === 'TRUE') {
    // Keep all submissions
    filteredSubmissions = submissions;
  } else if (whereClause === 'FALSE') {
    // Filter out all submissions
    filteredSubmissions = [];
  } else if (!submissionIdMatch) {
    const fieldConditionMatch = whereClause.match(
      /submission_data ->> '([^']+)' (=|!=|>|<|>=|<=|LIKE|ILIKE) '?([^']+)'?$/i
    );
    
    if (fieldConditionMatch) {
      const conditionFieldId = fieldConditionMatch[1];
      const operator = fieldConditionMatch[2];
      const conditionValue = fieldConditionMatch[3];

      filteredSubmissions = submissions.filter(sub => {
        const fieldValue = sub.submission_data[conditionFieldId];
        
        switch (operator) {
          case '=':
            return fieldValue == conditionValue;
          case '!=':
            return fieldValue != conditionValue;
          case '>':
            return parseFloat(fieldValue) > parseFloat(conditionValue);
          case '<':
            return parseFloat(fieldValue) < parseFloat(conditionValue);
          case '>=':
            return parseFloat(fieldValue) >= parseFloat(conditionValue);
          case '<=':
            return parseFloat(fieldValue) <= parseFloat(conditionValue);
          case 'LIKE':
          case 'ILIKE':
            const pattern = conditionValue.replace(/%/g, '.*');
            const regex = new RegExp(pattern, operator === 'ILIKE' ? 'i' : '');
            return regex.test(String(fieldValue || ''));
          default:
            return false;
        }
      });
    }
  }

  if (filteredSubmissions.length === 0) {
    return { error: 'No submissions matched the filter criteria' };
  }

  return { rows: filteredSubmissions };
}

/**
 * Execute UPDATE queries using Supabase client with support for SQL functions
 */
async function executeUpdateQuery(sql: string, currentRecord?: CurrentRecordContext, updateOptions: Record<string, QueryOption[]> = {}): Promise<QueryResult> {
  try {
    // Parse the batch update metadata using unique delimiter
    if (!sql.startsWith('UPDATE||BATCH||')) {
      return { columns: [], rows: [], errors: ['Invalid UPDATE query format'] };
    }

    const parts = sql.split('||');
    if (parts.length !== 6) {
      return { columns: [], rows: [], errors: ['Failed to parse UPDATE query parameters'] };
    }

    const formId = parts[2];
    const fieldId = parts[3];
    const valueExpression = parts[4];
    const whereClause = parts[5];

    console.log('🔍 UPDATE Executor - WHERE clause debug:');
    console.log('  - Form ID:', formId);
    console.log('  - WHERE clause:', whereClause);
    console.log('  - WHERE clause length:', whereClause.length);

    const currentRow = currentRecord && currentRecord.formId === formId
      ? await loadCurrentRecordRow(currentRecord)
      : null;
    const targets = currentRow ? { rows: [currentRow] } : await selectUpdateTargets(formId, whereClause);
    if ('error' in targets) {
      return { columns: [], rows: [], errors: [targets.error] };
    }
    const filteredSubmissions = targets.rows;
    const assignments: UpdateAssignment[] = [];
    let subqueryError = '';

    // Update each matching submission
    const updatePromises = filteredSubmissions.map(async (submission) => {
      let newValue: any;
      
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      console.log('🔄 UPDATE Executor - Processing submission:', submission.id);
      console.log('🔄 UPDATE Executor - Value expression received:', valueExpression);
      console.log('🔄 UPDATE Executor - Expression type check:');
      console.log('  - Starts with FUNC::?', valueExpression.startsWith('FUNC::'));
      console.log('  - Starts with FIELD_REF::?', valueExpression.startsWith('FIELD_REF::'));
      console.log('  - Is static value?', !valueExpression.startsWith('FUNC::') && !valueExpression.startsWith('FIELD_REF::'));
      
      try {
        // Check if value expression contains a subquery, function, CASE WHEN, or arithmetic
        if (valueExpression.startsWith('SUBQUERIES::')) {
          const expr = valueExpression.substring(12);
          const subqueries = findSubqueries(expr);
          const context: CurrentRecordContext = { formId, submissionId: submission.id, values: submission.submission_data };
          const results = await Promise.all(subqueries.map(sub => executeUserQuery(sub.query, undefined, { currentRecord: context })));
          const failed = results.find(r => r.errors.length);
          if (failed) {
            subqueryError = failed.errors[0];
            throw new Error(subqueryError);
          }
          const substituted = substituteSubqueries(expr, subqueries, results);
          const row: Record<string, any> = {
            submission_id: submission.submission_ref_id || submission.id,
            submission_ref_id: submission.submission_ref_id,
            ...(submission.submission_data as Record<string, any>),
            ...substituted.values,
          };
          for (const [id, opts] of Object.entries(updateOptions)) {
            if (id in row) row[id] = normalizeOptionValue(row[id], opts);
          }
          const resolved = resolveValueRefs(substituted.expr, updateOptions)
            .replace(/\bCURRENT\s*\(/gi, 'FIELD(');
          newValue = /CASE\s+WHEN/i.test(resolved)
            ? evaluateUpdateFormula(resolved, row, true)
            : evaluateSubqueryValue(resolved, row);
        } else if (valueExpression.startsWith('SUBQUERY::')) {
          console.log('🔍 UPDATE Executor - Evaluating SUBQUERY expression');
          const subqueryExpr = valueExpression.substring(10).trim();
          console.log('🔍 Subquery expression:', subqueryExpr);
          
          // Parse the subquery: (SELECT FIELD("field-id") FROM "form-id" WHERE condition)
          // Use a helper function to properly extract the WHERE clause handling nested parentheses
          const extractWhereClause = (query: string): { selectFieldId: string; sourceFormId: string; whereClause: string } | null => {
            const selectMatch = query.match(/^\s*\(\s*SELECT\s+FIELD\s*\(\s*['""]([0-9a-fA-F\-]{36})['"\"]\s*\)\s+FROM\s+['""]([0-9a-fA-F\-]{36})['"\"]\s+WHERE\s+/i);
            if (!selectMatch) return null;
            
            const selectFieldId = selectMatch[1];
            const sourceFormId = selectMatch[2];
            const whereStartIndex = selectMatch[0].length;
            
            // Find the matching closing parenthesis for the subquery
            let parenCount = 1; // We already have the opening '(' from the start
            let whereEndIndex = whereStartIndex;
            for (let i = whereStartIndex; i < query.length; i++) {
              if (query[i] === '(') parenCount++;
              if (query[i] === ')') {
                parenCount--;
                if (parenCount === 0) {
                  whereEndIndex = i;
                  break;
                }
              }
            }
            
            const whereClause = query.substring(whereStartIndex, whereEndIndex).trim();
            return { selectFieldId, sourceFormId, whereClause };
          };
          
          const subqueryMatch = extractWhereClause(subqueryExpr);
          
          if (!subqueryMatch) {
            console.error('Failed to parse subquery');
            newValue = null;
          } else {
            const { selectFieldId, sourceFormId, whereClause: subWhereClause } = subqueryMatch;
            console.log('🔍 Subquery parsed:');
            console.log('  - Select field:', selectFieldId);
            console.log('  - Source form:', sourceFormId);
            console.log('  - WHERE clause:', subWhereClause);
            
            // Parse WHERE clause: supports both JSON_EXTRACT and nested subqueries
            // Pattern 1: submission_ref_id = JSON_UNQUOTE(JSON_EXTRACT(FIELD("field-id"), '$[0].submission_ref_id'))
            const jsonExtractMatch = subWhereClause.match(
              /submission_ref_id\s*=\s*JSON_UNQUOTE\s*\(\s*JSON_EXTRACT\s*\(\s*FIELD\s*\(\s*['""]([0-9a-fA-F\-]{36})['"\"]\s*\)\s*,\s*['"](\$\[0\]\.submission_ref_id)['"]\s*\)\s*\)/i
            );
            
            // Pattern 2: submission_id = (SELECT (FIELD("field")::jsonb -> 0 ->> 'submission_ref_id') FROM "form" WHERE ...)
            const nestedSubqueryMatch = subWhereClause.match(
              /submission_(?:ref_)?id\s*=\s*\(\s*SELECT\s+\(\s*FIELD\s*\(\s*['""]([0-9a-fA-F\-]{36})['"\"]\s*\)::jsonb\s*->\s*0\s*->>\s*['"]submission_ref_id['"]\s*\)\s+FROM\s+['""]([0-9a-fA-F\-]{36})['"\"]\s+WHERE\s+(.+?)\s*\)/i
            );
            
            console.log('🔍 WHERE clause parsing:');
            console.log('  - jsonExtractMatch:', jsonExtractMatch);
            console.log('  - nestedSubqueryMatch:', nestedSubqueryMatch);
            
            if (nestedSubqueryMatch) {
              // Handle nested subquery pattern
              const [, crossRefFieldId, nestedFormId, nestedWhereClause] = nestedSubqueryMatch;
              console.log('🔍 Nested subquery parsed:');
              console.log('  - Cross-ref field:', crossRefFieldId);
              console.log('  - Nested form:', nestedFormId);
              console.log('  - Nested WHERE:', nestedWhereClause);
              
              // Parse the nested WHERE clause (e.g., submission_ref_id = 'NT0251123002')
              const nestedWhereMatch = nestedWhereClause.match(/submission_ref_id\s*=\s*['""]([^'"\"]+)['"\"]/i);
              
              if (!nestedWhereMatch) {
                console.error('Failed to parse nested WHERE clause');
                newValue = null;
              } else {
                const nestedSubmissionRefId = nestedWhereMatch[1];
                console.log('🔍 Nested submission ref ID:', nestedSubmissionRefId);
                
                // First, get the cross-reference value from the nested form
                const { data: nestedSubmission, error: nestedError } = await supabase
                  .from('form_submissions')
                  .select('submission_data')
                  .eq('form_id', nestedFormId)
                  .eq('submission_ref_id', nestedSubmissionRefId)
                  .single();
                
                if (nestedError) {
                  console.error('Error fetching nested submission:', nestedError);
                  newValue = null;
                } else if (nestedSubmission) {
                  const crossRefValue = nestedSubmission.submission_data[crossRefFieldId];
                  console.log('🔍 Cross-reference field value:', crossRefValue);
                  
                  if (Array.isArray(crossRefValue) && crossRefValue.length > 0) {
                    const linkedSubmissionRefId = crossRefValue[0]?.submission_ref_id;
                    console.log('🔍 Linked submission ref ID:', linkedSubmissionRefId);
                    
                    if (linkedSubmissionRefId) {
                      // Now query the source form with the linked submission ref ID
                      const { data: linkedSubmissions, error: linkedError } = await supabase
                        .from('form_submissions')
                        .select('submission_data')
                        .eq('form_id', sourceFormId)
                        .eq('submission_ref_id', linkedSubmissionRefId)
                        .single();
                      
                      if (linkedError) {
                        console.error('Error fetching linked submission:', linkedError);
                        newValue = null;
                      } else if (linkedSubmissions) {
                        newValue = linkedSubmissions.submission_data[selectFieldId];
                        console.log('✅ Fetched value from linked submission:', newValue);
                      } else {
                        console.log('⚠️ No linked submission found');
                        newValue = null;
                      }
                    } else {
                      console.log('⚠️ No submission_ref_id in cross-reference data');
                      newValue = null;
                    }
                  } else {
                    console.log('⚠️ Cross-reference field is empty or not an array');
                    newValue = null;
                  }
                } else {
                  console.log('⚠️ No nested submission found');
                  newValue = null;
                }
              }
            } else if (!jsonExtractMatch) {
              console.error('Failed to parse WHERE clause - neither JSON_EXTRACT nor nested subquery pattern matched');
              newValue = null;
            } else {
              const [, crossRefFieldId, jsonPath] = jsonExtractMatch;
              console.log('🔍 JSON_EXTRACT parsed:');
              console.log('  - Cross-ref field:', crossRefFieldId);
              console.log('  - JSON path:', jsonPath);
              
              // Get the cross-reference value from current submission
              const crossRefValue = submission.submission_data[crossRefFieldId];
              console.log('🔍 Cross-reference field value:', crossRefValue);
              
              if (Array.isArray(crossRefValue) && crossRefValue.length > 0) {
                const linkedSubmissionRefId = crossRefValue[0]?.submission_ref_id;
                console.log('🔍 Linked submission ref ID:', linkedSubmissionRefId);
                
                if (linkedSubmissionRefId) {
                  // Query the source form to get the field value
                  const { data: linkedSubmissions, error: linkedError } = await supabase
                    .from('form_submissions')
                    .select('submission_data')
                    .eq('form_id', sourceFormId)
                    .eq('submission_ref_id', linkedSubmissionRefId)
                    .single();
                  
                  if (linkedError) {
                    console.error('Error fetching linked submission:', linkedError);
                    newValue = null;
                  } else if (linkedSubmissions) {
                    newValue = linkedSubmissions.submission_data[selectFieldId];
                    console.log('✅ Fetched value from linked submission:', newValue);
                  } else {
                    console.log('⚠️ No linked submission found');
                    newValue = null;
                  }
                } else {
                  console.log('⚠️ No submission_ref_id in cross-reference data');
                  newValue = null;
                }
              } else {
                console.log('⚠️ Cross-reference field is empty or not an array');
                newValue = null;
              }
            }
          }
        } else if (valueExpression.startsWith('FUNC::')) {
          console.log('📝 UPDATE Executor - Evaluating FUNC expression');
          const funcExpr = valueExpression.substring(6);
          console.log('📝 Function expression:', funcExpr);
          const row = {
            submission_id: submission.submission_ref_id || submission.id,
            ...(submission.submission_data as Record<string, any>)
          };
          
          // Handle CASE WHEN expressions
          if (/CASE\s+WHEN/i.test(funcExpr)) {
            newValue = evaluateUpdateFormula(funcExpr, row);
          } else if (/[+\-*\/]/.test(funcExpr)) {
            // Handle arithmetic expressions
            const arithmeticExpr = funcExpr.replace(/FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)/gi, (_, fieldId) => {
              return String(row[fieldId] ?? 0);
            });
            try {
              newValue = new Function('return ' + arithmeticExpr)();
            } catch (e) {
              console.error('Arithmetic evaluation error:', e);
              newValue = funcExpr;
            }
          } else {
            // Regular function evaluation
            newValue = evaluateExpression(funcExpr.replace(/FIELD\s*\(\s*['""]([^'"\"]+)['"\"]\s*\)/gi, '$1'), row);
          }
          console.log('📝 Function result:', newValue);
        } else if (valueExpression.startsWith('FIELD_REF::')) {
          console.log('📋 UPDATE Executor - COPYING VALUE FROM FIELD');
          const sourceFieldId = valueExpression.substring(11); // Remove "FIELD_REF::" prefix
          console.log('📋 Source field ID:', sourceFieldId);
          console.log('📋 Current submission data:', JSON.stringify(submission.submission_data, null, 2));
          console.log('📋 Source field value:', submission.submission_data[sourceFieldId]);
          
          // Get the actual value from the source field
          const sourceValue = submission.submission_data[sourceFieldId];
          newValue = sourceValue !== undefined && sourceValue !== null ? sourceValue : '';
          
          console.log('📋 Value to copy:', newValue);
          console.log('📋 Value type:', typeof newValue);
        } else {
          console.log('💾 UPDATE Executor - Using STATIC VALUE (not copying from field)');
          console.log('💾 Raw expression:', valueExpression);
          // Remove surrounding quotes if present
          newValue = valueExpression.replace(/^['"]|['"]$/g, '');
          console.log('💾 Static value after quote removal:', newValue);
        }

        console.log('✅ UPDATE Executor - Final value to store:', newValue);
        console.log('✅ Value type:', typeof newValue);
        
        // Special handling for submission-access field
        // Check if this is a submission-access field by fetching field config
        const { data: fieldConfig } = await supabase
          .from('form_fields')
          .select('field_type')
          .eq('id', fieldId)
          .single();
        
        let finalValue = newValue;
        
        if (fieldConfig?.field_type === 'submission-access' && newValue) {
          console.log('🔐 Processing submission-access field');
          
          // Parse JSON string if needed
          let accessData = newValue;
          if (typeof newValue === 'string') {
            try {
              // Try to parse as JSON
              accessData = JSON.parse(newValue);
            } catch {
              // If it's a plain string that looks like an email, wrap it in the proper format
              if (newValue.includes('@')) {
                accessData = {
                  users: [newValue.trim()],
                  groups: []
                };
              }
            }
          }
          
          // If accessData has users/groups structure, convert emails to UUIDs
          if (accessData && typeof accessData === 'object' && ('users' in accessData || 'groups' in accessData)) {
            // Convert emails to user IDs
            if (accessData.users && Array.isArray(accessData.users)) {
              const convertedUsers = [];
              
              for (const userIdentifier of accessData.users) {
                // Check if it's an email (contains @)
                if (typeof userIdentifier === 'string' && userIdentifier.includes('@')) {
                  const { data: userProfile, error: userError } = await supabase
                    .from('user_profiles')
                    .select('id')
                    .eq('email', userIdentifier.trim())
                    .single();
                  
                  if (userProfile && !userError) {
                    convertedUsers.push(userProfile.id);
                  } else {
                    // Keep the original value if user not found
                    convertedUsers.push(userIdentifier);
                  }
                } else {
                  // Already a UUID, keep as is
                  convertedUsers.push(userIdentifier);
                }
              }
              
              accessData.users = convertedUsers;
            }
            
            // Convert group names to group IDs
            if (accessData.groups && Array.isArray(accessData.groups)) {
              const convertedGroups = [];
              
              for (const groupIdentifier of accessData.groups) {
                // Check if it's a group name (not a UUID format)
                if (typeof groupIdentifier === 'string' && !/^[0-9a-fA-F-]{36}$/.test(groupIdentifier)) {
                  const { data: groupData, error: groupError } = await supabase
                    .from('groups')
                    .select('id')
                    .eq('name', groupIdentifier.trim())
                    .single();
                  
                  if (groupData && !groupError) {
                    convertedGroups.push(groupData.id);
                  } else {
                    // Keep the original value if group not found
                    convertedGroups.push(groupIdentifier);
                  }
                } else {
                  // Already a UUID, keep as is
                  convertedGroups.push(groupIdentifier);
                }
              }
              
              accessData.groups = convertedGroups;
            }
            
            finalValue = accessData;
          }
        }

        if (submission.isCurrentRecord) {
          const previous = submission.submission_data[fieldId];
          assignments.push({ fieldId, value: finalValue });
          if (!submission.id || sameStoredValue(previous, finalValue)) return true;
        }

        // Update the submission
        const updatedSubmissionData = {
          ...(submission.submission_data as Record<string, any>),
          [fieldId]: finalValue
        };

        const { error: updateError } = await supabase
          .from('form_submissions')
          .update({ submission_data: updatedSubmissionData })
          .eq('id', submission.id)
          .eq('form_id', formId);

        if (updateError) {
          throw updateError;
        }
        invalidateRecords();

        return true;
      } catch (error) {
        console.error(`Failed to update submission ${submission.id}:`, error);
        return false;
      }
    });

    const results = await Promise.all(updatePromises);
    const successCount = results.filter(r => r).length;
    const failureCount = results.filter(r => !r).length;

    if (subqueryError) {
      return { columns: [], rows: [], errors: [subqueryError] };
    }

    if (currentRow) {
      if (failureCount > 0) {
        return { columns: [], rows: [], errors: ['The calculated value could not be saved to this record'] };
      }
      return {
        columns: ['Calculated value'],
        rows: assignments.map((item) => [serializeFieldValue(item.value)]),
        errors: [],
        assignments,
      };
    }

    if (failureCount > 0) {
      return {
        columns: ['message', 'updated_rows', 'failed_rows'],
        rows: [[`${successCount} record(s) updated successfully, ${failureCount} failed`, successCount, failureCount]],
        errors: []
      };
    }

    return {
      columns: ['message', 'updated_rows'],
      rows: [[`${successCount} record(s) updated successfully`, successCount]],
      errors: []
    };

  } catch (error) {
    console.error('UPDATE execution error:', error);
    const errorMessage = error instanceof Error ? error.message : 'An unexpected error occurred';
    return { columns: [], rows: [], errors: [errorMessage] };
  }
}

// Legacy exports for backward compatibility
export interface ParseError {
  message: string;
  position: number;
  type: 'syntax' | 'validation' | 'unknown_field' | 'unknown_form';
}

export interface LegacyParseResult {
  sql?: string;
  errors: ParseError[];
  ast?: any;
}

// Legacy function that converts new format to old format
export function parseUserQueryLegacy(input: string, schemaCache: any): LegacyParseResult {
  const result = parseUserQuery(input);
  const legacyErrors: ParseError[] = result.errors.map(error => ({
    message: error,
    position: 0,
    type: 'syntax' as const
  }));
  
  return {
    sql: result.sql,
    errors: legacyErrors
  };
}
