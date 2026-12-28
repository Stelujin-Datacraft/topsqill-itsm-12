/** Run: npx tsx --tsconfig tsconfig.app.json src/lib/recordChanges.test.ts */
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { createChangeBatcher, createRecordChanges, formsReadByQuery } from './recordChanges';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

assert.deepEqual(formsReadByQuery(`SELECT COUNT(*) FROM "${A}" a INNER JOIN '${B}' b ON a.x = b.y`), [A, B]);
assert.deepEqual(formsReadByQuery(`select FIELD("${B}") from ${A.toUpperCase()}`), [A], 'field IDs are not forms');
assert.deepEqual(formsReadByQuery(`UPDATE FORM "${A}" SET FIELD("${B}") = (SELECT 1 FROM "${A}")`), [], 'a query that writes never reruns by itself');
assert.deepEqual(formsReadByQuery(undefined), []);

mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000 });
let runs = 0;
let hidden = false;
const batch = createChangeBatcher(() => { runs += 1; }, () => hidden);
for (let i = 0; i < 5; i += 1) { batch.changed(); mock.timers.tick(100); }
assert.equal(runs, 0);
mock.timers.tick(500);
assert.equal(runs, 1, 'a burst updates once');
for (let i = 0; i < 60; i += 1) { batch.changed(); mock.timers.tick(200); }
assert.ok(runs >= 3 && runs <= 4, `a steady stream still updates, but not on every change (${runs})`);
mock.timers.tick(1000);
runs = 0;
hidden = true;
batch.changed(); mock.timers.tick(1000); batch.changed(); mock.timers.tick(1000);
assert.equal(runs, 0, 'nothing runs in a hidden tab');
hidden = false;
batch.shown(); batch.shown();
assert.equal(runs, 1, 'it catches up once when shown');
batch.changed(); batch.stop(); mock.timers.tick(1000);
assert.equal(runs, 1, 'nothing runs after stopping');
mock.timers.reset();

type Fake = { name: string; on: (type: string, filter: { event: string; filter?: string }, cb: () => void) => Fake; subscribe: (cb: (s: string) => void) => Fake; fire: (event: string) => void; status: (s: string) => void; filters: Record<string, string | undefined> };
const open: Fake[] = [];
const subscribe = createRecordChanges({
  channel(name) {
    const handlers: Record<string, () => void> = {};
    const channel: Fake = {
      name,
      filters: {},
      on(_type, filter, cb) { handlers[filter.event] = cb; channel.filters[filter.event] = filter.filter; return channel; },
      subscribe(cb) { channel.status = cb; open.push(channel); return channel; },
      fire: event => handlers[event](),
      status: () => undefined,
    };
    return channel;
  },
  removeChannel(channel) { open.splice(open.indexOf(channel), 1); },
});
const seen = { chart: 0, table: 0, other: 0 };
const stopChart = subscribe(A, () => { seen.chart += 1; });
const stopTable = subscribe(A, () => { seen.table += 1; });
const stopOther = subscribe(B, () => { seen.other += 1; });
assert.equal(open.length, 2, 'one connection per form');
assert.deepEqual(open[0].filters, { INSERT: `form_id=eq.${A}`, UPDATE: `form_id=eq.${A}`, DELETE: undefined });
open[0].fire('INSERT'); open[0].fire('UPDATE'); open[0].fire('DELETE');
assert.deepEqual(seen, { chart: 3, table: 3, other: 0 });
open[0].status('SUBSCRIBED');
assert.equal(seen.chart, 3, 'the first connection is not a change');
open[0].status('CHANNEL_ERROR'); open[0].status('SUBSCRIBED');
assert.equal(seen.chart, 4, 'reconnecting catches up');
stopChart(); stopChart();
open[0].fire('INSERT');
assert.deepEqual(seen, { chart: 4, table: 5, other: 0 });
stopTable();
assert.deepEqual(open.map(c => c.name.includes(B)), [true], 'closed with the last user');
stopOther();
assert.equal(open.length, 0);

console.log('recordChanges: all passed');
process.exit(0);
