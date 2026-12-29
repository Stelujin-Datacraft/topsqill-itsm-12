/**
 * Topsqill MID server. Run it on a computer that can reach the systems Topsqill cannot:
 *   node topsqill-mid-server.cjs --url https://your-topsqill --key tmid_...
 */
import { open, seal, type Sealed } from '../src/vis/mid/seal';
import { runAsk, type MidAsk } from '../src/vis/mid/local';

const arg = (name: string) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : '';
};

const base = (arg('--url') || process.env.TOPSQILL_URL || '').replace(/\/+$/, '');
const key = arg('--key') || process.env.TOPSQILL_MID_KEY || '';
const parsed = /^tmid_([a-z0-9]+)_([A-Za-z0-9_-]+)$/.exec(key);
if (!base || !parsed) {
  console.error('Start it with --url and --key, using the key shown when the MID server was added.');
  process.exit(1);
}
const id = parsed[1];
const secret = parsed[2];

async function once(replies: Array<{ id: string; sealed: Sealed }>) {
  const res = await fetch(`${base}/api/vis/mid/poll`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ replies }),
  });
  if (!res.ok) throw new Error(`Topsqill answered HTTP ${res.status}`);
  return res.json() as Promise<{ jobs: Array<{ id: string; sealed: Sealed }> }>;
}

async function loop() {
  let replies: Array<{ id: string; sealed: Sealed }> = [];
  for (;;) {
    try {
      const { jobs } = await once(replies);
      replies = [];
      for (const job of jobs || []) {
        try {
          const ask = open<MidAsk>(secret, id, 'ask', job.sealed);
          const answer = await runAsk(ask);
          replies.push({ id: job.id, sealed: seal(secret, id, 'answer', { ...answer, iv: job.sealed.iv }, job.sealed.iv) });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          replies.push({ id: job.id, sealed: seal(secret, id, 'answer', { status: 502, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: message }), iv: job.sealed.iv }, job.sealed.iv) });
        }
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

console.log(`MID server is asking ${base} for work.`);
void loop();
