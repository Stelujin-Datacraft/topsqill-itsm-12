export interface UpdateSubquery {
  start: number;
  end: number;
  query: string;
  exists?: 'exists' | 'not-exists';
}

/** Find the outermost parenthesized SELECT statements in an expression. */
export function findSubqueries(expr: string): UpdateSubquery[] {
  const found: UpdateSubquery[] = [];
  let quote = '';
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c !== '(' || !/^\(\s*SELECT\s/i.test(expr.slice(i, i + 40))) continue;
    let depth = 0;
    let inner = '';
    let j = i;
    for (; j < expr.length; j++) {
      const d = expr[j];
      if (inner) {
        if (d === '\\') j++;
        else if (d === inner) inner = '';
        continue;
      }
      if (d === '"' || d === "'") inner = d;
      else if (d === '(') depth++;
      else if (d === ')' && --depth === 0) break;
    }
    if (j >= expr.length) break;
    const prefix = /\b(NOT\s+)?EXISTS\s*$/i.exec(expr.slice(0, i));
    found.push({
      start: prefix ? prefix.index : i,
      end: j + 1,
      query: expr.slice(i + 1, j).trim(),
      exists: prefix ? (prefix[1] ? 'not-exists' : 'exists') : undefined,
    });
    i = j;
  }
  return found;
}

/** Older UPDATE FORM subqueries that copy one linked value keep their original handling. */
export function isLegacySubquery(expr: string): boolean {
  return /^\s*\(\s*SELECT\s/i.test(expr) && /JSON_EXTRACT\s*\(|::\s*jsonb/i.test(expr);
}

export function usesUpdateSubqueries(expr: string): boolean {
  return !isLegacySubquery(expr) && findSubqueries(expr).length > 0;
}

export const subqueryKey = (n: number) => `__subquery_${n}`;

/** Replace each subquery with a row lookup, or with true/false for EXISTS. */
export function substituteSubqueries(
  expr: string,
  subqueries: UpdateSubquery[],
  results: Array<{ rows: unknown[][] }>,
): { expr: string; values: Record<string, unknown> } {
  let out = '';
  let cursor = 0;
  const values: Record<string, unknown> = {};
  subqueries.forEach((sub, n) => {
    out += expr.slice(cursor, sub.start);
    const rows = results[n].rows;
    if (sub.exists) {
      const hit = rows.length > 0;
      out += String(sub.exists === 'exists' ? hit : !hit);
    } else {
      let value = rows[0]?.[0] ?? null;
      if (!rows.length && /^SELECT\s+COUNT\s*\(/i.test(sub.query) && !/\bGROUP\s+BY\b/i.test(sub.query)) value = 0;
      values[subqueryKey(n)] = value;
      out += `FIELD("${subqueryKey(n)}")`;
    }
    cursor = sub.end;
  });
  out += expr.slice(cursor);
  return { expr: out.replace(/\s+/g, ' ').trim(), values };
}
