import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { openSecret, sealSecret } from '../security/secret-provider';
import type { VisCaller } from '../security/vis-caller';
import { getVisStore } from '../store/vis.store';
import { answer, markSeen, online, remember, takeJobs } from './broker';
import { open, parseMidKey, sameKey, seal, newMidKey, type Sealed } from './seal';
import type { HttpAnswer } from './http-request';

@Injectable()
export class MidService {
  private readonly store = getVisStore();

  list(caller: VisCaller) {
    return this.store.list('midServers').filter((row) => row.organizationId === caller.organizationId).map((row) => this.shown(row));
  }

  create(body: { name?: string }, caller: VisCaller) {
    const name = String(body?.name || '').trim().slice(0, 80) || 'MID server';
    const id = randomBytes(8).toString('hex');
    const { key, secret } = newMidKey(id);
    const row = this.store.create('midServers', {
      id, organizationId: caller.organizationId, name, secret: sealSecret(secret), createdAt: new Date().toISOString(),
    });
    return { ...this.shown(row), key };
  }

  rotate(id: string, caller: VisCaller) {
    const row = this.owned(id, caller);
    const { key, secret } = newMidKey(id);
    this.store.update('midServers', id, { secret: sealSecret(secret), updatedAt: new Date().toISOString() });
    return { ...this.shown({ ...row, secret: sealSecret(secret) }), key };
  }

  remove(id: string, caller: VisCaller) {
    this.owned(id, caller);
    const used = this.store.list('connections').some((conn) => (conn.config as { mid?: string } | undefined)?.mid === id);
    if (used) throw new BadRequestException('A connection still uses this MID server. Change or delete that connection first.');
    this.store.remove('midServers', id);
    return { ok: true };
  }

  async poll(authorization: string | undefined, body: { replies?: Array<{ id: string; sealed: Sealed }> }) {
    const parsed = parseMidKey(String(authorization || '').replace(/^Bearer\s+/i, ''));
    if (!parsed) throw new UnauthorizedException('The MID server key is not valid.');
    const row = this.store.get('midServers', parsed.id);
    if (!row || !sameKey(openSecret(String(row.secret)), parsed.secret)) throw new UnauthorizedException('The MID server key is not valid.');
    markSeen(parsed.id);
    for (const reply of body?.replies || []) {
      if (!remember(reply.sealed.iv)) continue;
      answer(reply.id, reply.sealed);
    }
    const jobs = await takeJobs(parsed.id, 25_000);
    return { jobs };
  }

  program(): { name: string; body: string } {
    const paths = [
      resolve(__dirname, '../../mid-server/topsqill-mid-server.cjs'),
      resolve(process.cwd(), 'dist/mid-server/topsqill-mid-server.cjs'),
      resolve(process.cwd(), 'backend/dist/mid-server/topsqill-mid-server.cjs'),
    ];
    const file = paths.find((path) => existsSync(path));
    if (!file) throw new NotFoundException('The MID server program has not been built yet.');
    return { name: 'topsqill-mid-server.cjs', body: readFileSync(file, 'utf8') };
  }

  /** Used by tests to open a sealed request without a running poller. */
  openAsk(id: string, sealed: Sealed) {
    const row = this.store.get('midServers', id);
    if (!row) throw new NotFoundException('MID server not found');
    return open(openSecret(String(row.secret)), id, 'ask', sealed);
  }

  sealAnswer(id: string, payload: HttpAnswer, requestIv: string) {
    const row = this.store.get('midServers', id)!;
    return seal(openSecret(String(row.secret)), id, 'answer', { ...payload, iv: requestIv }, requestIv);
  }

  private owned(id: string, caller: VisCaller) {
    const row = this.store.get('midServers', id);
    if (!row || row.organizationId !== caller.organizationId) throw new NotFoundException('MID server not found');
    return row;
  }

  private shown(row: Record<string, unknown>) {
    return { id: row.id, name: row.name, online: online(String(row.id)), createdAt: row.createdAt };
  }
}
