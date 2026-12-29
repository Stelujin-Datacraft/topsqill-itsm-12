/** Seals messages between Topsqill and a MID server. The shared key never travels with them. */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, timingSafeEqual } from 'crypto';

const WINDOW_MS = 5 * 60_000;

export interface Sealed {
  iv: string;
  tag: string;
  data: string;
  at: number;
}

function keyFor(secret: string, id: string, direction: 'ask' | 'answer'): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(secret), Buffer.from(id), Buffer.from(`topsqill-mid-${direction}`), 32));
}

export function seal(secret: string, id: string, direction: 'ask' | 'answer', payload: unknown, bind = ''): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(secret, id, direction), iv);
  cipher.setAAD(Buffer.from(`${id}:${direction}:${bind}`));
  const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'), data: data.toString('base64url'), at: Date.now() };
}

export function open<T>(secret: string, id: string, direction: 'ask' | 'answer', sealed: Sealed, bind = ''): T {
  if (!sealed || typeof sealed !== 'object') throw new Error('The MID server sent an unreadable message.');
  if (Math.abs(Date.now() - Number(sealed.at)) > WINDOW_MS) throw new Error('The MID server message is too old.');
  const decipher = createDecipheriv('aes-256-gcm', keyFor(secret, id, direction), Buffer.from(sealed.iv, 'base64url'));
  decipher.setAAD(Buffer.from(`${id}:${direction}:${bind}`));
  decipher.setAuthTag(Buffer.from(sealed.tag, 'base64url'));
  const text = Buffer.concat([decipher.update(Buffer.from(sealed.data, 'base64url')), decipher.final()]).toString('utf8');
  return JSON.parse(text) as T;
}

export function sameKey(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function newMidKey(id: string): { key: string; secret: string } {
  const secret = randomBytes(32).toString('base64url');
  return { key: `tmid_${id}_${secret}`, secret };
}

export function parseMidKey(key: string): { id: string; secret: string } | null {
  const match = /^tmid_([a-z0-9]{8,32})_([A-Za-z0-9_-]{20,80})$/.exec(String(key || '').trim());
  return match ? { id: match[1], secret: match[2] } : null;
}
