/* eslint-disable @typescript-eslint/no-explicit-any -- Minimal stand-in for the Supabase client. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const holds = (row: any, part: any) => Object.entries(part).every(([key, value]) => isDeepStrictEqual(row?.[key], value));

/** `canWrite: false` behaves like row-level security: the write succeeds but touches no row. */
export function inMemoryDatabase(
  { tables, keys }: { tables: Record<string, any[]>; keys: Record<string, any> },
  canWrite = true,
): any {
  return {
    rpc: async (name: string, args: any) => {
      assert.equal(name, 'validate_api_key');
      const key = keys[args.key_hash_param];
      return { data: key ? [key] : [], error: null };
    },
    from(table: string) {
      const filters: Array<(row: any) => boolean> = [];
      let operation = 'select';
      let payload: any;
      const run = () => {
        let rows = tables[table].filter((row) => filters.every((f) => f(row)));
        if (operation === 'insert') {
          rows = [payload].flat().map((value: any) => ({ id: randomUUID(), ...value }));
          tables[table].push(...rows);
        } else if (operation !== 'select' && !canWrite) {
          rows = [];
        } else if (operation === 'update') {
          rows.forEach((row) => Object.assign(row, payload));
        } else if (operation === 'delete') {
          tables[table] = tables[table].filter((row) => !rows.includes(row));
        }
        return { data: structuredClone(rows), error: null, count: rows.length };
      };
      const single = async () => {
        const result = run();
        return { ...result, data: result.data[0] ?? null };
      };
      const query: any = {
        select: () => query,
        order: () => query,
        range: () => query,
        limit: () => query,
        eq: (column: string, value: any) => { filters.push((row) => row[column] === value); return query; },
        in: (column: string, values: any[]) => { filters.push((row) => values.includes(row[column])); return query; },
        contains: (column: string, value: any) => { filters.push((row) => holds(row[column], value)); return query; },
        or: (expression: string) => {
          const parts = [...expression.matchAll(/(\w+)\.cs\.("(?:[^"\\]|\\.)*")/g)].map((m) => [m[1], JSON.parse(JSON.parse(m[2]))]);
          assert.ok(parts.length, `unsupported filter ${expression}`);
          filters.push((row) => parts.some(([column, value]) => holds(row[column], value)));
          return query;
        },
        insert: (value: any) => { operation = 'insert'; payload = value; return query; },
        update: (value: any) => { operation = 'update'; payload = value; return query; },
        delete: () => { operation = 'delete'; return query; },
        maybeSingle: single,
        single,
        then: (resolve: any, reject: any) => Promise.resolve().then(run).then(resolve, reject),
      };
      return query;
    },
  };
}
