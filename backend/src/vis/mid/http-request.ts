/** One web request without following redirects. Used by Topsqill for typed-in addresses, and by the MID server. */
import { lookup as dnsLookup } from 'dns';
import { request as httpRequest } from 'http';
import { request as httpsRequest } from 'https';
import { BlockList, isIP } from 'net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'zlib';

export interface HttpCall {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
}

export interface HttpAnswer {
  status: number;
  headers: Record<string, string>;
  body: string;
}

interface HttpOptions {
  signal?: AbortSignal;
  /** Refuses an address after it was looked up, so a name cannot point somewhere else in between. */
  refuses?: (address: string) => boolean;
  allowSelfSigned?: boolean;
}

export const MAX_ANSWER_BYTES = 60 * 1024 * 1024;

const PRIVATE = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) PRIVATE.addSubnet(network, bits, 'ipv4');
for (const [network, bits] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) PRIVATE.addSubnet(network, bits, 'ipv6');

export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return PRIVATE.check(mapped[1], 'ipv4');
  // Any other spelling of an IPv4 address inside IPv6 is not needed for a public server.
  if (/^::ffff:/i.test(address)) return true;
  return PRIVATE.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

export class RefusedAddress extends Error {}

function decoded(body: Buffer, encoding: string | undefined): Buffer {
  const options = { maxOutputLength: MAX_ANSWER_BYTES };
  if (encoding === 'gzip') return gunzipSync(body, options);
  if (encoding === 'br') return brotliDecompressSync(body, options);
  if (encoding === 'deflate') return inflateSync(body, options);
  return body;
}

export function sendRequest(call: HttpCall, { signal, refuses, allowSelfSigned }: HttpOptions = {}): Promise<HttpAnswer> {
  const url = new URL(call.url);
  if (!['http:', 'https:'].includes(url.protocol)) throw new RefusedAddress('Only http and https addresses can be used');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (refuses && isIP(host) && refuses(host)) throw new RefusedAddress(host);

  const deadline = AbortSignal.timeout(call.timeoutMs);
  return new Promise<HttpAnswer>((resolve, reject) => {
    const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      method: call.method || 'GET',
      headers: { 'User-Agent': 'Topsqill-Integration/1.0', ...call.headers, ...(call.body === undefined ? {} : { 'Content-Length': String(Buffer.byteLength(call.body)) }) },
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      rejectUnauthorized: !allowSelfSigned,
      lookup: (name, options, done) => {
        dnsLookup(name, { ...options, all: true }, (error, found) => {
          const addresses = found as unknown as Array<{ address: string; family: number }>;
          if (error) return done(error, '', 0);
          if (refuses && addresses.some(({ address }) => refuses(address))) return done(new RefusedAddress(name), '', 0);
          if (options.all) return (done as unknown as (e: null, all: typeof addresses) => void)(null, addresses);
          return done(null, addresses[0].address, addresses[0].family);
        });
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_ANSWER_BYTES) req.destroy(new Error('The answer is too large'));
        else chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        try {
          const headers = Object.fromEntries(Object.entries(res.headers).map(([name, value]) => [name, Array.isArray(value) ? value.join(', ') : String(value)]));
          const body = decoded(Buffer.concat(chunks), headers['content-encoding']).toString('utf8');
          delete headers['content-encoding'];
          delete headers['content-length'];
          resolve({ status: res.statusCode || 0, headers, body });
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on('error', (error) => reject(deadline.aborted ? Object.assign(new Error('Timed out'), { name: 'TimeoutError' }) : error));
    req.end(call.body);
  });
}

/** Turns an answer into what `fetch` would give. */
export function toResponse({ status, headers, body }: HttpAnswer): Response {
  return new Response([204, 205, 304].includes(status) ? null : body, { status, headers });
}

/** `fetch` for an address that somebody typed in: https only, and never inside this server's own network. */
export async function publicFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  return toResponse(await sendRequest({
    url: String(input),
    method: init.method,
    headers: Object.fromEntries(new Headers(init.headers)),
    body: init.body === undefined || init.body === null ? undefined : String(init.body),
    timeoutMs: 60_000,
  }, { signal: init.signal || undefined, refuses: isPrivateAddress }));
}
