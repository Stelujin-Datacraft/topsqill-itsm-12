/** Signs in to a catalogue tool and reads its lists. */
import { createHash } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { XMLParser } from 'fast-xml-parser';
import { RefusedAddress } from '../mid/http-request';
import { sampleRecords } from './samples';
import type { BodyPage, ToolDefinition, ToolList, ToolValues } from './tools';

type Row = Record<string, unknown>;

/** A refusal or failure from the tool, worded for the person setting it up. */
export class ToolError extends BadRequestException {
  constructor(message: string, readonly httpStatus?: number) {
    super(message);
  }
}

const TIMEOUT_MS = 30_000;
/** A connection test makes up to three requests, and the browser stops waiting after a minute. */
const TEST_TIMEOUT_MS = 15_000;
const MAX_WAIT_SECONDS = 60;
const DEFAULT_TOKEN_SECONDS = 1800;
const ATTEMPTS = 4;

const tokens = new Map<string, { value: Promise<string>; expires: number }>();

const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Reads `a.b.c`, or a field whose own name contains dots such as `@odata.nextLink`. */
export function at(body: unknown, path: string): unknown {
  if (!path) return body;
  if (isRow(body) && path in body) return body[path];
  return path.split('.').reduce<unknown>((value, key) => (value && typeof value === 'object' ? (value as Row)[key] : undefined), body);
}

/** Fills `{size}`, `{now}`, `{ago30}` and entered values into an address. */
function fill(tool: ToolDefinition, path: string, values: ToolValues, size: number): string {
  return path.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (name === 'size') return String(size);
    if (name === 'now') return new Date().toISOString().slice(0, 19) + 'Z';
    const days = /^ago(\d+)$/.exec(name);
    if (days) return new Date(Date.now() - Number(days[1]) * 86_400_000).toISOString().slice(0, 19) + 'Z';
    if (name in values) return encodeURIComponent(values[name]);
    const missing = tool.fields.find((field) => field.key === name);
    if (missing) throw new ToolError(`Add the ${missing.label} to the connection first. It is needed for this list.`);
    return whole;
  });
}

const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });

function parsed(text: string, contentType: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const looksLikeXml = /^\s*<(\?xml|[A-Z_]+>)/.test(text) || /[/+]xml/.test(contentType);
    if (!looksLikeXml || /<html/i.test(text.slice(0, 500))) return undefined;
    try {
      return xml.parse(text);
    } catch {
      return undefined;
    }
  }
}

/** Checks what was typed into the setup form. */
export function checkValues(tool: ToolDefinition, input: unknown): ToolValues {
  const given = isRow(input) ? input : {};
  const values: ToolValues = {};
  for (const field of tool.fields) {
    if (field.when && !field.when.is.includes(values[field.when.field])) continue;
    const value = typeof given[field.key] === 'string' ? (given[field.key] as string).trim() : '';
    if (!value && field.optional) continue;
    if (!value) throw new BadRequestException(`Enter the ${field.label}.`);
    // Control characters would let a value add its own request headers.
    if (value.length > (field.multiline ? 20_000 : 4000) || /\p{Cc}/u.test(field.multiline ? value.replace(/[\r\n\t]/g, '') : value)) throw new BadRequestException(`The ${field.label} is not valid.`);
    if (field.options && !field.options.some((option) => option.value === value)) {
      throw new BadRequestException(`Choose a ${field.label} from the list.`);
    }
    if (field.pattern && !field.pattern.test(value)) {
      throw new BadRequestException(`The ${field.label} should be ${field.patternHint}.`);
    }
    values[field.key] = value;
  }
  return values;
}

/**
 * Lifts nested values to the top level, because mapping works on field names:
 * `{ status: { name: 'Open' } }` becomes `{ 'status.name': 'Open' }`.
 */
export function flatten(record: Row, tool: ToolDefinition, list: ToolList): Row {
  const flat: Row = {};
  const add = (value: unknown, name: string, depth: number) => {
    if (Array.isArray(value)) {
      if (value.some((entry) => entry && typeof entry === 'object')) return;
      flat[name] = value.length ? value.join(', ') : null;
    } else if (isRow(value)) {
      if (depth < 3) each(value, `${name}.`, depth + 1);
    } else {
      flat[name] = value;
    }
  };
  const each = (row: Row, prefix: string, depth: number) => {
    for (const [key, value] of Object.entries(row)) {
      if (!tool.omit?.includes(key) && !key.startsWith('@odata.')) add(value, prefix + key, depth);
    }
  };
  const { [list.unwrap ?? '']: inner, ...outer } = record;
  if (isRow(inner)) each(inner, '', 0);
  each(outer, '', 0);
  return flat;
}

function messageFrom(body: unknown): string {
  if (typeof body === 'string') return body.split(/[\r\n]/)[0].slice(0, 240);
  if (!isRow(body)) return '';
  const candidates = [
    'error_description', 'error.message', 'errors.0.message', 'errors.0.detail', 'errors.0.title', 'errors.0', 'errorMessages.0', 'message', 'Message',
    'msg', 'detail', 'error_msg', 'error.data', 'error.description', 'fault.faultstring', 'title', 'error', '0.message', 'errors.message',
  ].map((path) => at(body, path));
  const text = candidates.find((value) => typeof value === 'string' && value) as string | undefined;
  return (text || '').split(/[\r\n]/)[0].slice(0, 240);
}

/** The next address in a `Link` header. Sentry always gives one, and says apart whether it has results. */
function nextLink(header: string | null): string | null {
  for (const part of (header || '').split(/,\s*(?=<)/)) {
    const [, address, rest] = /<([^>]*)>(.*)/.exec(part) || [];
    if (address && /rel="?next"?/i.test(rest) && !/results="false"/.test(rest)) return address;
  }
  return null;
}

/** A list that is asked for with a POST has no position in its address, so it is kept behind the `#`. */
const bodyState = (address: string, page: number, size: number, cursor = '') => `${address.split('#')[0]}#${page}|${size}|${encodeURIComponent(cursor)}`;
function readBodyState(url: string): { page: number; size: number; cursor: string } {
  const [page, size, cursor] = (url.split('#')[1] || '').split('|');
  return { page: Number(page) || 1, size: Number(size) || 100, cursor: decodeURIComponent(cursor || '') };
}

export interface ToolPage {
  records: Row[];
  next: string | null;
}

export interface ToolClientOptions {
  /** Runs wait and try again when the tool is busy. A person setting it up gets the answer straight away. */
  patient?: boolean;
  fetcher?: typeof fetch;
  /** Gives made-up records and contacts nobody. */
  sample?: boolean;
  /** Saves values that change with each sign-in. */
  save?: (values: ToolValues) => void;
}

const SAMPLE_PAGE = 5;

export class ToolClient {
  private readonly fetcher: typeof fetch;

  constructor(private readonly tool: ToolDefinition, private values: ToolValues, private readonly options: ToolClientOptions = {}) {
    this.fetcher = options.fetcher ?? tool.fetcher?.(values) ?? ((input, init) => fetch(input, init));
  }

  /** What has to be saved to sign in again. */
  get current(): ToolValues {
    return this.values;
  }

  /** Swaps a one-time code for values that can be saved. */
  async exchange(): Promise<void> {
    const { auth } = this.tool;
    if (auth.kind !== 'token' || !auth.exchange) return;
    const answer = await this.tokenRequest(auth.exchange.body(this.values));
    const values = { ...this.values };
    for (const field of this.tool.fields) if (field.oneTime) delete values[field.key];
    for (const [from, to] of Object.entries(auth.exchange.keep)) {
      if (typeof at(answer, from) !== 'string') throw new ToolError(`${this.tool.name} did not return a sign-in that can be saved.`);
      values[to] = at(answer, from) as string;
    }
    this.values = values;
  }

  /** Signs in again rather than relying on an earlier token, so that a withdrawn sign-in is noticed. */
  async check(): Promise<void> {
    if (this.options.sample) return;
    tokens.delete(this.tokenKey());
    if (this.tool.checkPath) await this.get(this.address(this.tool.checkPath), 'your account');
  }

  start(list: ToolList, size = this.resolved(list).pageSize): string {
    const use = this.resolved(list);
    const address = this.address(fill(this.tool, use.path, this.values, size));
    return use.body ? bodyState(address, 1, size) : address;
  }

  /** One page of a list. `read` is how many records came before it. */
  async page(given: ToolList, url: string, read: number): Promise<ToolPage> {
    const list = this.resolved(given);
    if (this.options.sample) return this.samplePage(list, url, read);
    const what = list.label.toLowerCase();
    let answer: { body: unknown; headers: Headers };
    try {
      answer = await this.get(url, what, list, read);
    } catch (error) {
      // Some tools answer "not found" for the page after the last one.
      if (read && list.paging.kind === 'page' && error instanceof ToolError && error.httpStatus === 404) return { records: [], next: null };
      throw error;
    }
    const { body } = answer;
    const found = body === null ? [] : list.rows ? list.rows(body, this.values) : at(body, list.items);
    const rows = Array.isArray(found) ? found.filter(isRow)
      // XML has no lists, so a single record looks like one object.
      : isRow(found) && list.items && !list.rows ? [found]
        : found === '' || (list.omitsEmpty && (found === undefined || found === null)) ? [] : null;
    if (!rows) {
      const reason = this.redact(messageFrom(body));
      throw new ToolError(`${this.tool.name} did not return a list of ${what}.${reason ? ` ${this.tool.name} said: "${reason}"` : ''}`);
    }
    const count = Array.isArray(found) ? found.length : rows.length;
    return {
      records: rows.map((row) => flatten(list.shape ? list.shape(row) : row, this.tool, list)),
      next: (list.more && !at(body, list.more)) || (list.max && read + count >= list.max) ? null : this.next(list, url, answer, read + count, count, rows.at(-1)),
    };
  }

  private samplePage(list: ToolList, url: string, read: number): ToolPage {
    const all = sampleRecords(this.tool, list);
    const next = read + SAMPLE_PAGE;
    return {
      records: all.slice(read, next).map((row) => flatten(row, this.tool, list)),
      next: next < all.length ? `${url.split('#')[0]}#sample${next}` : null,
    };
  }

  private resolved(list: ToolList): ToolList {
    return this.tool.resolve && !this.options.sample ? this.tool.resolve(list, this.values) : list;
  }

  private address(path: string): string {
    return /^[a-z]+:\/\//i.test(path) ? path : `${this.tool.baseUrl(this.values).replace(/\/+$/, '')}${path}`;
  }

  private next(list: ToolList, url: string, { body, headers }: { body: unknown; headers: Headers }, read: number, count: number, last?: Row): string | null {
    const { paging } = list;
    if (paging.kind === 'none' || !count) return null;
    if (paging.kind === 'body') {
      const cursor = paging.at ? at(body, paging.at) : '';
      if (paging.at && !['string', 'number'].includes(typeof cursor)) return null;
      if (paging.at && !cursor) return null;
      const { page, size } = readBodyState(url);
      return bodyState(paging.path ? this.address(paging.path) : url, page + 1, size, String(cursor ?? ''));
    }
    const next = new URL(url);
    const turn = (param: string, value: string | number) => {
      next.searchParams.set(param, String(value));
      return next.href;
    };
    if (paging.kind === 'offset') return turn(paging.param, read);
    if (paging.kind === 'page') return turn(paging.param, Number(next.searchParams.get(paging.param) ?? paging.first ?? 1) + 1);
    if (paging.kind === 'custom') return paging.next(next, body, read, count);
    if (paging.kind === 'last') {
      const id = at(last, paging.field);
      return id === undefined || id === null ? null : turn(paging.param, String(id));
    }
    const value = paging.kind === 'header' ? nextLink(headers.get('link')) : at(body, paging.at);
    if (paging.kind === 'token') return value === undefined || value === null || value === '' || value === false ? null : turn(paging.param, String(value));
    if (typeof value !== 'string' || !value) return null;
    const link = new URL(value, url);
    if (paging.kind === 'link' && paging.carry) {
      const carried = link.searchParams.get(paging.carry);
      return carried === null ? null : turn(paging.carry, carried);
    }
    // Tools behind a proxy often write http in their own addresses.
    if (link.host === next.host) link.protocol = next.protocol;
    // The sign-in must not be sent to another server.
    if (link.origin !== next.origin) throw new ToolError(`${this.tool.name} gave a next page on another server, so reading stopped.`);
    return link.href;
  }

  private async request(url: string, list: ToolList | undefined, read: number): Promise<Response> {
    const address = new URL(url.split('#')[0]);
    const headers = { ...await this.signedHeaders(address), ...list?.headers?.(this.values) };
    if (this.tool.auth.kind === 'query') {
      for (const [name, value] of Object.entries(this.tool.auth.query(this.values))) address.searchParams.set(name, value);
    }
    if (!list?.body) return this.send(address.href, { headers });
    const position: BodyPage = { ...readBodyState(url), read, token: this.tool.auth.kind === 'token' ? await this.token() : '' };
    const content = list.body(this.values, position);
    const type = typeof content === 'string' ? (content.startsWith('<') ? 'text/xml; charset=utf-8' : 'text/plain') : list.form ? 'application/x-www-form-urlencoded' : 'application/json';
    const body = typeof content === 'string' ? content : list.form ? new URLSearchParams(content as Record<string, string>).toString() : JSON.stringify(content);
    return this.send(address.href, { method: 'POST', headers: { 'Content-Type': type, ...headers }, body });
  }

  private async get(url: string, what: string, list?: ToolList, read = 0): Promise<{ body: unknown; headers: Headers }> {
    let res = await this.request(url, list, read);
    if (res.status === 401 && this.tool.auth.kind === 'token') {
      tokens.delete(this.tokenKey());
      res = await this.request(url, list, read);
    }
    if (res.status === 204) return { body: null, headers: res.headers };
    const body = parsed(await res.text().catch(() => ''), res.headers.get('content-type') || '');
    if (res.ok && body !== undefined) return { body, headers: res.headers };

    const { name } = this.tool;
    const reason = this.redact(messageFrom(body));
    const said = reason ? ` ${name} said: "${reason}"` : '';
    if (res.status === 401) throw new ToolError(`${name} did not accept the sign-in. Check the details and try again.${said}`, 401);
    if (res.status === 403) {
      throw new ToolError(`The sign-in works, but it may not read ${what}.${list?.access ? ` It needs: ${list.access}` : ''}${said}`, 403);
    }
    if (res.status === 429) throw new ToolError(`${name} is getting too many requests. Try again in a few minutes.`, 429);
    if (res.ok || (res.status >= 300 && res.status < 400)) {
      throw new ToolError(`${new URL(url).host} answered, but not with ${name} data. Check the address and that ${name} is running.`, res.status);
    }
    throw new ToolError(`Could not read ${what} from ${name} (HTTP ${res.status}).${said}`, res.status);
  }

  private async send(url: string, init: RequestInit): Promise<Response> {
    const { name } = this.tool;
    const { patient } = this.options;
    for (let attempt = 1; ; attempt += 1) {
      const last = !patient || attempt >= ATTEMPTS;
      let wait = 2 ** attempt;
      try {
        const res = await this.fetcher(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(patient ? TIMEOUT_MS : TEST_TIMEOUT_MS) });
        if (last || ![429, 502, 503, 504].includes(res.status)) return res;
        const asked = res.headers.get('retry-after');
        if (asked !== null && Number.isFinite(Number(asked))) wait = Number(asked);
        await res.body?.cancel();
      } catch (error) {
        const { host } = new URL(url);
        if (error instanceof RefusedAddress) {
          throw new ToolError(`${host} is inside a private network, so Topsqill cannot reach it from the internet. Choose a MID server to reach it.`);
        }
        // A MID server that is starting again can still answer the next attempt.
        if (error instanceof ToolError && (last || error.httpStatus !== 503)) throw error;
        if (last) {
          const slow = (error as Error)?.name === 'TimeoutError';
          throw new ToolError(slow
            ? `${name} took too long to answer. Try again.`
            : `Could not reach ${host}. Check what you entered.`);
        }
      }
      await new Promise((resolve) => { setTimeout(resolve, Math.min(wait, MAX_WAIT_SECONDS) * 1000); });
    }
  }

  private async signedHeaders(url: URL): Promise<Record<string, string>> {
    const { auth } = this.tool;
    // Without a language, some tools pick one themselves and translate values such as statuses.
    const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': 'en' };
    if (auth.kind === 'headers') return { ...headers, ...auth.headers(this.values, url) };
    if (auth.kind === 'query') return headers;
    if (auth.kind === 'basic') {
      const pair = `${this.values[auth.username]}:${this.values[auth.password]}`;
      return { ...headers, Authorization: `Basic ${Buffer.from(pair).toString('base64')}` };
    }
    const token = await this.token();
    return { ...headers, ...(auth.send ? auth.send(token, this.values) : { Authorization: `${auth.scheme || 'Bearer'} ${token}` }) };
  }

  private tokenKey(): string {
    const { auth } = this.tool;
    // A value that changes with each sign-in would otherwise lose the token that came with it.
    const changing = new Set(auth.kind === 'token' ? Object.values(auth.rotates || {}) : []);
    return createHash('sha256').update(JSON.stringify([this.tool.key, Object.entries(this.values).filter(([key]) => !changing.has(key))])).digest('hex');
  }

  /** Access tokens are kept in memory only, and shared so that several runs do not each ask for one. */
  private token(): Promise<string> {
    const { auth } = this.tool;
    if (auth.kind !== 'token') throw new Error('This tool does not use tokens');
    const key = this.tokenKey();
    const now = Date.now();
    for (const [other, saved] of tokens) if (saved.expires <= now) tokens.delete(other);
    const current = tokens.get(key);
    if (current) return current.value;

    const entry = { value: null as unknown as Promise<string>, expires: Infinity };
    entry.value = this.tokenRequest(auth.body(this.values)).then((answer) => {
      const seconds = Number(at(answer, 'expires_in')) || DEFAULT_TOKEN_SECONDS;
      entry.expires = Date.now() + Math.max(seconds - 60, 0) * 1000;
      const changed = Object.entries(auth.rotates || {}).filter(([from]) => typeof at(answer, from) === 'string');
      if (changed.length) {
        this.values = { ...this.values, ...Object.fromEntries(changed.map(([from, to]) => [to, at(answer, from) as string])) };
        this.options.save?.(this.values);
      }
      return String(at(answer, auth.at ?? 'access_token'));
    });
    tokens.set(key, entry);
    entry.value.catch(() => { if (tokens.get(key) === entry) tokens.delete(key); });
    return entry.value;
  }

  private async tokenRequest(content: Record<string, unknown>): Promise<unknown> {
    const { auth, name } = this.tool;
    if (auth.kind !== 'token') throw new Error('This tool does not use tokens');
    const headers = { Accept: 'application/json', ...auth.headers?.(this.values) };
    const res = await this.send(auth.url(this.values), auth.method === 'GET' ? { headers } : {
      method: 'POST',
      headers: { 'Content-Type': auth.json ? 'application/json' : 'application/x-www-form-urlencoded', ...headers },
      body: auth.json ? JSON.stringify(content) : new URLSearchParams(content as Record<string, string>).toString(),
    });
    const text = await res.text().catch(() => '');
    // Some tools answer with the token itself, without quotes.
    const body = parsed(text, res.headers.get('content-type') || '') ?? (auth.at === '' && !/[\s<]/.test(text) ? text : undefined);
    const token = at(body, auth.at ?? 'access_token');
    if (res.ok && ((typeof token === 'string' && token) || (typeof token === 'number' && token))) return body;
    if (res.status === 429 || res.status >= 500) throw new ToolError(`${name} could not sign in right now (HTTP ${res.status}). Try again in a few minutes.`, res.status);
    const reason = this.redact(messageFrom(body));
    throw new ToolError(`${name} did not accept the sign-in. Check the details and try again.${reason ? ` ${name} said: "${reason}"` : ''}`, 401);
  }

  private redact(text: string): string {
    const secrets = this.tool.fields.filter((field) => field.secret).map((field) => this.values[field.key]).filter((value) => value?.length > 3);
    return secrets.reduce((shown, secret) => shown.split(secret).join('***'), text);
  }
}
