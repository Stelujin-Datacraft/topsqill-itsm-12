/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/query-field-values.test.ts
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { evaluateWhereCondition } from '@/services/sqlRowExpressions';
import {
  addWhereCondition, groupRef, normalizeOptionValue, optionRef, queryOptions, queryValueKind,
  resolveMultiValueConditions, resolveValueRefs, userRef, valueCondition,
} from '@/lib/query-field-values';

const form = randomUUID();
const field = randomUUID();
const F = `FIELD("${field}")`;

assert.equal(queryValueKind('select'), 'option');
assert.equal(queryValueKind('submission-access'), 'access');
assert.equal(queryValueKind('user-picker'), 'user');
assert.equal(queryValueKind('text'), null);

const options = queryOptions(JSON.stringify([{ id: 'a', value: 'Prod', label: 'Production' }, { id: 'a', value: 'Dev', label: 'Dev' }, 'Test']));
assert.deepEqual(options.map(o => o.id), ['a', 'a-2', 'opt-Test']);
assert.equal(normalizeOptionValue('Production', options), 'Prod');

const run = (cond: string, value: unknown) => {
  const row = { [field]: value };
  const resolved = resolveMultiValueConditions(resolveValueRefs(cond, { [field]: options }), row);
  return evaluateWhereCondition(resolved, row, true);
};

const one = valueCondition(F, [optionRef(field, 'a')]);
assert.equal(run(one, 'Prod'), true);
assert.equal(run(one, 'Dev'), false);
const many = valueCondition(F, [optionRef(field, 'a'), optionRef(field, 'a-2')]);
assert.equal(run(many, 'Dev'), true);
assert.equal(run(many, ['Test', 'Dev']), true);
assert.equal(run(valueCondition(F, [optionRef(field, 'a'), optionRef(field, 'a-2')], 'none'), 'Test'), true);

const access = { users: ['u1'], groups: ['g1'] };
assert.equal(run(valueCondition(F, [userRef('u1')]), access), true);
assert.equal(run(valueCondition(F, [groupRef('g2')]), access), false);
assert.equal(run(valueCondition(F, [userRef('u9'), groupRef('g1')]), access), true);
assert.equal(run(valueCondition(F, [userRef('u1'), groupRef('g1')], 'all'), access), true);
assert.equal(run(valueCondition(F, [userRef('u1')], 'none'), access), false);
assert.throws(() => resolveValueRefs(optionRef(field, 'missing'), { [field]: options }));

assert.equal(addWhereCondition('', one, form, field), `SELECT ${F}\nFROM "${form}"\nWHERE ${one}`);
assert.equal(addWhereCondition(`SELECT * FROM "${form}" LIMIT 5`, one, form, field), `SELECT * FROM "${form}"\nWHERE ${one}\nLIMIT 5`);
assert.equal(addWhereCondition(`SELECT * FROM "${form}" WHERE x = 1 OR y = 2`, one, form, field), `SELECT * FROM "${form}" WHERE (x = 1 OR y = 2)\nAND ${one}`);

console.log('query-field-values tests passed');
