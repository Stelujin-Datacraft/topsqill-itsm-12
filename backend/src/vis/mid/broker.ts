/** Holds MID servers' open polls and the requests waiting for them. One process is enough. */
import { randomBytes } from 'crypto';
import type { Sealed } from './seal';

export interface MidJob {
  id: string;
  sealed: Sealed;
}

interface Waiting {
  resolve: (sealed: Sealed) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

const ONLINE_MS = 60_000;
const jobs = new Map<string, MidJob[]>();
const waiting = new Map<string, Waiting>();
const polls = new Map<string, { resolve: (jobs: MidJob[]) => void; timer: NodeJS.Timeout }>();
const seen = new Map<string, number>();
const used = new Map<string, number>();

export function remember(iv: string): boolean {
  const now = Date.now();
  for (const [key, at] of used) if (now - at > 10 * 60_000) used.delete(key);
  if (used.has(iv)) return false;
  used.set(iv, now);
  return true;
}

export function markSeen(id: string): void {
  seen.set(id, Date.now());
}

export function online(id: string): boolean {
  return Date.now() - (seen.get(id) || 0) < ONLINE_MS;
}

export function takeJobs(id: string, waitMs: number): Promise<MidJob[]> {
  markSeen(id);
  const ready = jobs.get(id) || [];
  if (ready.length) {
    jobs.set(id, []);
    return Promise.resolve(ready);
  }
  return new Promise((resolve) => {
    const earlier = polls.get(id);
    if (earlier) {
      clearTimeout(earlier.timer);
      earlier.resolve([]);
    }
    const timer = setTimeout(() => {
      polls.delete(id);
      resolve([]);
    }, waitMs);
    polls.set(id, { resolve, timer });
  });
}

export function ask(id: string, sealed: Sealed, timeoutMs: number): Promise<Sealed> {
  const jobId = randomBytes(8).toString('hex');
  const job = { id: jobId, sealed };
  const queue = jobs.get(id) || [];
  queue.push(job);
  jobs.set(id, queue);
  const poll = polls.get(id);
  if (poll) {
    clearTimeout(poll.timer);
    polls.delete(id);
    poll.resolve(jobs.get(id) || []);
    jobs.set(id, []);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(jobId);
      reject(Object.assign(new Error('The MID server did not answer. Check that it is running.'), { status: 503 }));
    }, timeoutMs);
    waiting.set(jobId, { resolve, reject, timer });
  });
}

export function answer(jobId: string, sealed: Sealed): void {
  const pending = waiting.get(jobId);
  if (!pending) return;
  clearTimeout(pending.timer);
  waiting.delete(jobId);
  pending.resolve(sealed);
}
