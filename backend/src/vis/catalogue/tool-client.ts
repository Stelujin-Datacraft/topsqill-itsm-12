/** Signs in to a catalogue tool and reads its lists. */
import { createHash } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import type { ToolDefinition, ToolList, ToolValues } from './tools';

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
function at(body: unknown, path: string): unknown {
  if (!path) return body;
  if (isRow(body) && path in body) return body[path];
  return path.split('.').reduce<unknown>((value, key) => (isRow(value) ? value[key] : undefined), body);
}

/** Checks what was typed into the setup form. */
export function checkValues(tool: ToolDefinition, input: unknown): ToolValues {
  const given = isRow(input) ? input : {};
  const values: ToolValues = {};
  for (const field of tool.fields) {
    const value = typeof given[field.key] === 'string' ? (given[field.key] as string).trim() : '';
    if (!value) throw new BadRequestException(`Enter the ${field.label}.`);
    // Control characters would let a value add its own request headers.
    if (value.length > 4000 || /\p{Cc}/u.test(value)) throw new BadRequestException(`The ${field.label} is not valid.`);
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
  if (!isRow(body)) return '';
  const first = (value: unknown) => (Array.isArray(value) ? value[0] : undefined);
  const candidates = [
    body.error_description, at(body, 'error.message'), at(first(body.errors), 'message'), first(body.errorMessages), body.message, body.error,
  ];
  const text = candidates.find((value) => typeof value === 'string' && value) as string | undefined;
  return (text || '').split(/[\r\n]/)[0].slice(0, 240);
}

export interface ToolPage {
  records: Row[];
  next: string | null;
}

export class ToolClient {
  private readonly fetcher: typeof fetch;

  constructor(
    private readonly tool: ToolDefinition,
    private readonly values: ToolValues,
    /** Runs wait and try again when the tool is busy. A person setting it up gets the answer straight away. */
    private readonly patient = false,
    fetcher?: typeof fetch,
  ) {
    this.fetcher = fetcher ?? tool.fetcher?.(values) ?? ((input, init) => fetch(input, init));
  }

  /** Swaps a one-time code for values that can be saved. */
  async exchange(): Promise<ToolValues> {
    const { auth } = this.tool;
    if (auth.kind !== 'token' || !auth.exchange) return this.values;
    const answer = await this.tokenRequest(auth.exchange.body(this.values));
    const values = { ...this.values };
    for (const field of this.tool.fields) if (field.oneTime) delete values[field.key];
    for (const [from, to] of Object.entries(auth.exchange.keep)) {
      if (typeof answer[from] !== 'string') throw new ToolError(`${this.tool.name} did not return a sign-in that can be saved.`);
      values[to] = answer[from] as string;
    }
    return values;
  }

  /** Signs in again rather than relying on an earlier token, so that a withdrawn sign-in is noticed. */
  async check(): Promise<void> {
    tokens.delete(this.tokenKey());
    if (this.tool.checkPath) await this.get(this.address(this.tool.checkPath), 'your account');
  }

  start(list: ToolList, size = list.pageSize): string {
    return this.address(list.path.replace('{size}', String(size)));
  }

  /** One page of a list. `read` is how many records came before it. */
  async page(list: ToolList, url: string, read: number): Promise<ToolPage> {
    const body = await this.get(url, list.label.toLowerCase(), list.access);
    const found = body === null ? [] : at(body, list.items);
    if (!Array.isArray(found)) throw new ToolError(`${this.tool.name} did not return a list of ${list.label.toLowerCase()}.`);
    const rows = found.filter(isRow);
    return {
      records: rows.map((row) => flatten(row, this.tool, list)),
      next: this.next(list, url, body, read + found.length, found.length),
    };
  }

  private address(path: string): string {
    return `${this.tool.baseUrl(this.values)}${path}`;
  }

  private next(list: ToolList, url: string, body: unknown, read: number, count: number): string | null {
    const { paging } = list;
    if (paging.kind === 'none' || !count) return null;
    const next = new URL(url);
    if (paging.kind === 'offset') {
      next.searchParams.set(paging.param, String(read));
      return next.href;
    }
    const value = at(body, paging.at);
    if (typeof value !== 'string' || !value) return null;
    if (paging.kind === 'token') {
      next.searchParams.set(paging.param, value);
      return next.href;
    }
    const link = new URL(value, url);
    // The sign-in must not be sent to another server.
    if (link.origin !== next.origin) throw new ToolError(`${this.tool.name} gave a next page on another server, so reading stopped.`);
    return link.href;
  }

  private async get(url: string, what: string, access?: string): Promise<unknown> {
    let res = await this.send(url, { headers: await this.signedHeaders() });
    if (res.status === 401 && this.tool.auth.kind === 'token') {
      tokens.delete(this.tokenKey());
      res = await this.send(url, { headers: await this.signedHeaders() });
    }
    if (res.status === 204) return null;
    const body = await res.json().catch(() => undefined);
    if (res.ok && body !== undefined) return body;

    const { name } = this.tool;
    const reason = this.redact(messageFrom(body));
    const said = reason ? ` ${name} said: "${reason}"` : '';
    if (res.status === 401) throw new ToolError(`${name} did not accept the sign-in. Check the details and try again.${said}`, 401);
    if (res.status === 403) {
      throw new ToolError(`The sign-in works, but it may not read ${what}.${access ? ` It needs: ${access}` : ''}${said}`, 403);
    }
    if (res.status === 429) throw new ToolError(`${name} is getting too many requests. Try again in a few minutes.`, 429);
    if (res.ok || (res.status >= 300 && res.status < 400)) {
      throw new ToolError(`${new URL(url).host} answered, but not with ${name} data. Check the address and that ${name} is running.`, res.status);
    }
    throw new ToolError(`Could not read ${what} from ${name} (HTTP ${res.status}).${said}`, res.status);
  }

  private async send(url: string, init: RequestInit): Promise<Response> {
    const { name } = this.tool;
    for (let attempt = 1; ; attempt += 1) {
      const last = !this.patient || attempt >= ATTEMPTS;
      let wait = 2 ** attempt;
      try {
        const res = await this.fetcher(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(this.patient ? TIMEOUT_MS : TEST_TIMEOUT_MS) });
        if (last || ![429, 502, 503, 504].includes(res.status)) return res;
        const asked = res.headers.get('retry-after');
        if (asked !== null && Number.isFinite(Number(asked))) wait = Number(asked);
        await res.body?.cancel();
      } catch (error) {
        if (last) {
          const slow = (error as Error)?.name === 'TimeoutError';
          throw new ToolError(slow
            ? `${name} took too long to answer. Try again.`
            : `Could not reach ${new URL(url).host}. Check what you entered.`);
        }
      }
      await new Promise((resolve) => { setTimeout(resolve, Math.min(wait, MAX_WAIT_SECONDS) * 1000); });
    }
  }

  private async signedHeaders(): Promise<Record<string, string>> {
    const { auth } = this.tool;
    // Without a language, some tools pick one themselves and translate values such as statuses.
    const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': 'en' };
    if (auth.kind === 'headers') return { ...headers, ...auth.headers(this.values) };
    if (auth.kind === 'basic') {
      const pair = `${this.values[auth.username]}:${this.values[auth.password]}`;
      return { ...headers, Authorization: `Basic ${Buffer.from(pair).toString('base64')}` };
    }
    return { ...headers, Authorization: `${auth.scheme || 'Bearer'} ${await this.token()}` };
  }

  private tokenKey(): string {
    return createHash('sha256').update(JSON.stringify([this.tool.key, this.values])).digest('hex');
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
      const seconds = Number(answer.expires_in) || DEFAULT_TOKEN_SECONDS;
      entry.expires = Date.now() + Math.max(seconds - 60, 0) * 1000;
      return String(answer.access_token);
    });
    tokens.set(key, entry);
    entry.value.catch(() => { if (tokens.get(key) === entry) tokens.delete(key); });
    return entry.value;
  }

  private async tokenRequest(form: Record<string, string>): Promise<Row> {
    const { auth, name } = this.tool;
    if (auth.kind !== 'token') throw new Error('This tool does not use tokens');
    const res = await this.send(auth.url(this.values), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
    const body = await res.json().catch(() => undefined);
    if (res.ok && isRow(body) && typeof body.access_token === 'string') return body;
    if (res.status === 429 || res.status >= 500) throw new ToolError(`${name} could not sign in right now (HTTP ${res.status}). Try again in a few minutes.`, res.status);
    const reason = this.redact(messageFrom(body));
    throw new ToolError(`${name} did not accept the sign-in. Check the details and try again.${reason ? ` ${name} said: "${reason}"` : ''}`, 401);
  }

  private redact(text: string): string {
    const secrets = this.tool.fields.filter((field) => field.secret).map((field) => this.values[field.key]).filter((value) => value?.length > 3);
    return secrets.reduce((shown, secret) => shown.split(secret).join('***'), text);
  }
}
