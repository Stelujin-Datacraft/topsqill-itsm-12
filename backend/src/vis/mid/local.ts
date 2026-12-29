/**
 * Work a MID server does on the company network: web requests, read-only database queries,
 * directory searches and files in one folder. The same code runs inside the downloaded program.
 */
import { readdirSync, readFileSync, realpathSync, statSync } from 'fs';
import { basename, extname, join, resolve } from 'path';
import { sendRequest, type HttpAnswer } from './http-request';

export interface MidAsk {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  values?: Record<string, string>;
}

const MAX_ROWS = 500;

function fail(status: number, message: string): HttpAnswer {
  return { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: message }) };
}

function ok(body: unknown): HttpAnswer {
  return { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

function readOnly(sql: string): string {
  const text = sql.trim().replace(/;+\s*$/, '');
  if (!/^(select|with|show|explain)\b/i.test(text) || text.includes(';')) throw new Error('Only one SELECT is allowed.');
  return text;
}

async function database(url: URL, values: Record<string, string>): Promise<HttpAnswer> {
  const kind = url.hostname;
  const sql = readOnly(values.query || url.searchParams.get('query') || '');
  const offset = Number(url.searchParams.get('offset') || 0);
  const size = Math.min(Number(url.searchParams.get('size') || 100), MAX_ROWS);
  const page = `SELECT * FROM (${sql}) AS topsqill_rows LIMIT ${size} OFFSET ${offset}`;
  try {
    if (kind === 'postgresql' || kind === 'redshift') {
      const { Client } = await import('pg');
      const client = new Client({
        host: values.host, port: Number(values.port || 5432), database: values.database, user: values.username, password: values.password,
        ssl: values.ssl === 'yes' ? { rejectUnauthorized: false } : undefined, connectionTimeoutMillis: 15_000,
      });
      await client.connect();
      try {
        await client.query('BEGIN READ ONLY');
        const result = await client.query(page);
        await client.query('ROLLBACK');
        return ok({ items: result.rows, next: result.rows.length === size ? offset + size : null });
      } finally {
        await client.end();
      }
    }
    if (kind === 'mysql' || kind === 'mariadb') {
      const mysql = await import('mysql2/promise');
      const conn = await mysql.createConnection({ host: values.host, port: Number(values.port || 3306), database: values.database, user: values.username, password: values.password });
      try {
        const [rows] = await conn.query(page);
        const items = Array.isArray(rows) ? rows : [];
        return ok({ items, next: items.length === size ? offset + size : null });
      } finally {
        await conn.end();
      }
    }
    if (kind === 'sqlserver') {
      const sqlsrv = await import('mssql');
      const pool = await sqlsrv.connect({
        server: values.host, port: Number(values.port || 1433), database: values.database, user: values.username, password: values.password,
        options: { encrypt: values.ssl !== 'no', trustServerCertificate: true },
      });
      try {
        const result = await pool.request().query(`SELECT * FROM (${sql}) AS topsqill_rows ORDER BY 1 OFFSET ${offset} ROWS FETCH NEXT ${size} ROWS ONLY`);
        return ok({ items: result.recordset, next: result.recordset.length === size ? offset + size : null });
      } finally {
        await pool.close();
      }
    }
    if (kind === 'oracle') {
      const oracledb = await import('oracledb');
      const conn = await oracledb.getConnection({ user: values.username, password: values.password, connectString: `${values.host}:${values.port || 1521}/${values.database}` });
      try {
        const result = await conn.execute(`SELECT * FROM (${sql}) topsqill_rows OFFSET ${offset} ROWS FETCH NEXT ${size} ROWS ONLY`, [], { outFormat: oracledb.OUT_FORMAT_OBJECT });
        const items = (result.rows || []) as Record<string, unknown>[];
        return ok({ items, next: items.length === size ? offset + size : null });
      } finally {
        await conn.close();
      }
    }
    if (kind === 'hana') {
      const hana = await import('hdb');
      const client = hana.createClient({ host: values.host, port: Number(values.port || 30015), user: values.username, password: values.password, databaseName: values.database || undefined });
      await new Promise<void>((resolve, reject) => client.connect((error: Error | null) => (error ? reject(error) : resolve())));
      try {
        const items = await new Promise<Record<string, unknown>[]>((resolve, reject) => client.exec(`${sql} LIMIT ${size} OFFSET ${offset}`, (error: Error | null, rows: Record<string, unknown>[]) => (error ? reject(error) : resolve(rows || []))));
        return ok({ items, next: items.length === size ? offset + size : null });
      } finally {
        client.end();
      }
    }
    if (kind === 'mongodb') {
      const { MongoClient } = await import('mongodb');
      const client = new MongoClient(values.uri || `mongodb://${encodeURIComponent(values.username)}:${encodeURIComponent(values.password)}@${values.host}:${values.port || 27017}`);
      await client.connect();
      try {
        const filter = values.query ? JSON.parse(values.query) : {};
        const items = await client.db(values.database).collection(values.collection).find(filter).skip(offset).limit(size).toArray();
        return ok({ items: items.map((row) => ({ ...row, _id: String(row._id) })), next: items.length === size ? offset + size : null });
      } finally {
        await client.close();
      }
    }
    return fail(400, `The MID server cannot read ${kind}.`);
  } catch (error) {
    return fail(502, error instanceof Error ? error.message : String(error));
  }
}

async function directory(url: URL, values: Record<string, string>): Promise<HttpAnswer> {
  try {
    const { Client } = await import('ldapts');
    const client = new Client({ url: `${values.tls === 'yes' ? 'ldaps' : 'ldap'}://${values.host}:${values.port || (values.tls === 'yes' ? 636 : 389)}`, timeout: 15_000 });
    await client.bind(values.username, values.password);
    try {
      const { searchEntries } = await client.search(values.base, {
        scope: 'sub',
        filter: values.filter || '(objectClass=*)',
        attributes: (values.attributes || 'cn,mail,sAMAccountName,department,title,distinguishedName').split(',').map((name) => name.trim()).filter(Boolean),
        paged: { pageSize: Math.min(Number(url.searchParams.get('size') || 100), MAX_ROWS) },
        sizeLimit: MAX_ROWS,
      });
      const offset = Number(url.searchParams.get('offset') || 0);
      const size = Math.min(Number(url.searchParams.get('size') || 100), MAX_ROWS);
      const items = searchEntries.slice(offset, offset + size).map((entry) => Object.fromEntries(Object.entries(entry).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : value])));
      return ok({ items, next: offset + size < searchEntries.length ? offset + size : null });
    } finally {
      await client.unbind();
    }
  } catch (error) {
    return fail(502, error instanceof Error ? error.message : String(error));
  }
}

async function files(url: URL, values: Record<string, string>): Promise<HttpAnswer> {
  try {
    const root = realpathSync(values.folder);
    if (!statSync(root).isDirectory()) return fail(400, 'The folder does not exist.');
    const names = readdirSync(root).filter((name) => /\.(csv|tsv|json|ndjson|xlsx|xls)$/i.test(name));
    if (url.pathname === '/list' || !values.file) {
      return ok({ items: names.map((name) => ({ id: name, name, bytes: statSync(join(root, name)).size })), next: null });
    }
    const chosen = realpathSync(resolve(root, basename(values.file)));
    if (!chosen.startsWith(root)) return fail(400, 'That file is outside the folder.');
    const ext = extname(chosen).toLowerCase();
    const text = readFileSync(chosen, 'utf8');
    if (ext === '.json') {
      const parsed = JSON.parse(text);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      return ok({ items, next: null });
    }
    if (ext === '.ndjson') {
      return ok({ items: text.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line)), next: null });
    }
    if (ext === '.xlsx' || ext === '.xls') {
      const xlsx = await import('xlsx');
      const book = xlsx.read(readFileSync(chosen));
      const sheet = book.Sheets[values.sheet || book.SheetNames[0]];
      return ok({ items: xlsx.utils.sheet_to_json(sheet), next: null });
    }
    const split = ext === '.tsv' ? '\t' : ',';
    const lines = text.split(/\r?\n/).filter((line) => line.trim());
    const head = lines[0]?.split(split) || [];
    const items = lines.slice(1).map((line, i) => ({ id: String(i + 2), ...Object.fromEntries(head.map((name, at) => [name || `Column ${at + 1}`, line.split(split)[at] ?? ''])) }));
    return ok({ items, next: null });
  } catch (error) {
    return fail(502, error instanceof Error ? error.message : String(error));
  }
}

/** Runs one request. `mid:` addresses are handled here; anything else is sent as a web request. */
export async function runAsk(ask: MidAsk): Promise<HttpAnswer> {
  const url = new URL(ask.url);
  const values = ask.values || {};
  if (url.protocol === 'mid:') {
    if (url.hostname === 'directory') return directory(url, values);
    if (url.hostname === 'files') return files(url, values);
    return database(url, values);
  }
  return sendRequest({
    url: ask.url,
    method: ask.method,
    headers: ask.headers,
    body: ask.body,
    timeoutMs: ask.timeoutMs || 30_000,
  }, { allowSelfSigned: true });
}
