/**
 * MID server keys, sealing and a request that a MID server answers.
 * Run: npm run test:vis:mid (from backend/)
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.VIS_STORE_MEMORY = '1';
process.env.VIS_PERSISTENCE = 'memory';
process.env.VIS_SECRET_MASTER_KEY = 'test-key';

import { MidService } from '../../src/vis/mid/mid.service';
import { open, parseMidKey, seal } from '../../src/vis/mid/seal';
import { runAsk } from '../../src/vis/mid/local';
import { midFetch } from '../../src/vis/mid/mid-fetch';
import { getVisStore } from '../../src/vis/store/vis.store';

const caller = { organizationId: 'org-a', authorization: 'Bearer a', appHosts: ['app.test'] };

async function main() {
  const mid = new MidService();
  const created = mid.create({ name: 'Office' }, caller);
  assert.ok(created.key.startsWith('tmid_'));
  assert.equal(mid.list(caller).length, 1);
  assert.equal(JSON.stringify(mid.list(caller)).includes(created.key), false);

  const sealed = seal('secret-value-for-test-key-32b', created.id, 'ask', { url: 'https://example.com' });
  assert.deepEqual(open('secret-value-for-test-key-32b', created.id, 'ask', sealed), { url: 'https://example.com' });

  const site = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ items: [{ id: '1', name: 'Inside' }] }));
  });
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
  const port = (site.address() as AddressInfo).port;

  const secret = parseMidKey(created.key)!.secret;
  const waiting = mid.poll(`Bearer ${created.key}`, {});
  await new Promise((resolve) => setTimeout(resolve, 50));
  const pending = midFetch(created.id, 'org-a')(`http://127.0.0.1:${port}/records`);
  const first = await waiting;
  const replies = [];
  for (const job of first.jobs) {
    const ask = open<{ url: string }>(secret, created.id, 'ask', job.sealed);
    const answer = await runAsk({ url: ask.url, timeoutMs: 5000 });
    replies.push({ id: job.id, sealed: seal(secret, created.id, 'answer', { ...answer, iv: job.sealed.iv }, job.sealed.iv) });
  }
  await mid.poll(`Bearer ${created.key}`, { replies });
  const response = await pending;
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { items: [{ id: '1', name: 'Inside' }] });

  const folder = await runAsk({ url: 'mid://files/list', values: { folder: '/tmp' } });
  assert.equal(folder.status, 200);

  assert.throws(() => mid.remove(created.id, { ...caller, organizationId: 'org-b' }), /not found/);
  mid.remove(created.id, caller);
  assert.equal(getVisStore().list('midServers').length, 0);
  site.close();
  console.log('vis-mid: passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
