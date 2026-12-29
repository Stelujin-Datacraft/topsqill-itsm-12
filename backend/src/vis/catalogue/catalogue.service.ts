import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { VisService } from '../integrations/vis.service';
import { sealSecret } from '../security/secret-provider';
import type { VisCaller } from '../security/vis-caller';
import { getVisStore } from '../store/vis.store';
import { ChatClient, MESSAGING_KIND, savedChat } from './chat';
import { sampleValues } from './samples';
import { checkValues } from './tool-client';
import { clientFor, clientOptions, configOf, listOf, readSample, savedClient, toolOf } from './tool-connection';
import { catalogueSetups, findTool, type ToolDefinition, type ToolValues } from './tools';
import { getVisStore as storeOf } from '../store/vis.store';

const SAMPLE_SUFFIX = ' (sample data)';

/** A saved address must not repeat a secret that was typed into it. */
function shownAddress(tool: ToolDefinition, values: ToolValues): string {
  const address = tool.baseUrl(values);
  const secret = tool.fields.some((field) => field.secret && values[field.key] && address.includes(values[field.key]));
  if (!secret) return address;
  try { return new URL(address).origin; } catch { return tool.name; }
}

@Injectable()
export class CatalogueService {
  private readonly store = getVisStore();

  constructor(@Inject(VisService) private readonly vis: VisService) {}

  /** What the setup form needs to know about each tool that can be connected. */
  tools() {
    return catalogueSetups().map(({ key, name, signIn, steps, docsUrl, fields, lists, sends, reach }) => ({
      key,
      name,
      signIn,
      steps,
      docsUrl,
      sends: Boolean(sends),
      reach: reach || 'internet',
      own: signIn === 'Your details',
      fields: fields.map(({ pattern: _pattern, ...field }) => field),
      lists: lists.map((list) => ({ key: list.key, label: list.label, access: list.access, note: list.note })),
    }));
  }

  /** Signs in and reads some records first. Nothing is saved unless that works. */
  async connect(key: string, body: { name?: string; list?: string; values?: unknown; mid?: string }, caller: VisCaller) {
    const tool = this.tool(key);
    const mid = this.mid(tool, body?.mid, caller);
    if (tool.sends) return this.connectChat(tool, body, caller, false, mid);
    const list = listOf(tool, body?.list);
    const { values, sample } = await this.signIn(tool, body?.list, body?.values, mid, caller);
    const { open, sealed } = this.split(tool, values);
    const connection = this.vis.createConnection({
      organizationId: caller.organizationId,
      name: String(body?.name || '').trim().slice(0, 120) || tool.name,
      kind: 'REST_API',
      baseUrl: shownAddress(tool, values),
      authType: 'TOOL',
      secret: sealed,
      config: { tool: tool.key, list: list.key, values: open, ...(mid ? { mid } : {}) },
    });
    return { connection, sample };
  }

  /** Slack and Teams only take messages, so there are no records to read first. */
  private async connectChat(tool: ToolDefinition, body: { name?: string; values?: unknown }, caller: VisCaller, sample = false, mid?: string) {
    const { values, note } = sample
      ? { values: sampleValues(tool), note: await new ChatClient(tool, {}, true).check() }
      : await this.signInToChat(tool, body?.values, mid, caller);
    const { open, sealed } = this.split(tool, values);
    const suggested = sample ? `${tool.name}${SAMPLE_SUFFIX}` : values.channel ? `${tool.name}: ${values.channel}` : tool.name;
    const connection = this.vis.createConnection({
      organizationId: caller.organizationId,
      name: String(body?.name || '').trim().slice(0, 120) || suggested,
      kind: MESSAGING_KIND,
      authType: 'TOOL',
      secret: sealed,
      config: sample ? { tool: tool.key, sample } : { tool: tool.key, values: open, ...(mid ? { mid } : {}) },
    });
    return { connection, note };
  }

  /** Connects made-up records, for trying a tool without an account. Nothing is sent to the tool. */
  async connectSample(key: string, body: { name?: string; list?: string }, caller: VisCaller) {
    const tool = this.tool(key);
    if (tool.sends) return this.connectChat(tool, body, caller, true);
    const values = sampleValues(tool);
    const list = listOf(tool, body?.list);
    const sample = await readSample(clientFor(tool, values, { sample: true }), list);
    const connection = this.vis.createConnection({
      organizationId: caller.organizationId,
      name: String(body?.name || '').trim().slice(0, 120) || `${tool.name}${SAMPLE_SUFFIX}`,
      kind: 'REST_API',
      authType: 'TOOL',
      secret: JSON.stringify(values),
      config: { tool: tool.key, list: list.key, sample: true },
    });
    return { connection, sample };
  }

  /**
   * Replaces the sign-in, for example after a password change. The old one stays if the new one fails.
   * A connection with sample data becomes a real one, and its integrations keep their mappings.
   */
  async updateSignIn(id: string, body: { values?: unknown }, caller: VisCaller) {
    const { conn, tool } = this.toolConnection(id, caller);
    const { values, ...result } = tool.sends
      ? await this.signInToChat(tool, body?.values, configOf(conn).mid, caller)
      : await this.signIn(tool, configOf(conn).list, body?.values, configOf(conn).mid, caller);
    const { open, sealed } = this.split(tool, values);
    const updatedAt = new Date().toISOString();
    this.store.update('credentials', String(conn.credentialRefId), { _secretPayload: sealSecret(sealed), updatedAt });
    const name = String(conn.name);
    this.store.update('connections', id, {
      name: configOf(conn).sample && name.endsWith(SAMPLE_SUFFIX) ? name.slice(0, -SAMPLE_SUFFIX.length) : name,
      baseUrl: tool.sends ? null : shownAddress(tool, values), config: { ...configOf(conn), values: open, sample: false }, updatedAt,
    });
    return result;
  }

  /** The channels a workflow or a test message can be sent to. */
  channels(id: string, caller: VisCaller) {
    return savedChat(this.store, this.toolConnection(id, caller).conn, caller.organizationId).channels();
  }

  testMessage(id: string, body: { channel?: string }, caller: VisCaller) {
    return savedChat(this.store, this.toolConnection(id, caller).conn, caller.organizationId).send(body?.channel);
  }

  /** Creates an integration that reads one of the tool's lists, ready for choosing a form. */
  async startIntegration(id: string, body: { list?: string; targetConnectionId?: string }, caller: VisCaller) {
    const { conn, tool } = this.toolConnection(id, caller);
    const list = listOf(tool, body?.list);
    const target = this.store.get('connections', String(body?.targetConnectionId));
    if (target?.kind !== 'INTERNAL_APPLICATION_API') throw new BadRequestException('Choose the Form API connection to write to');
    const sample = await readSample(savedClient(this.store, conn, caller.organizationId), list);
    if (!sample.record) {
      throw new BadRequestException(`${tool.name} has no ${list.label.toLowerCase()} this sign-in can see, so there are no fields to match yet. Check its access, or add one in ${tool.name} and try again.`);
    }

    const name = `${conn.name}: ${list.label}`;
    const prompt = `Read ${list.label.toLowerCase()} from ${tool.name} and create or update records in our internal form.`;
    const created = this.vis.createIntegration({ organizationId: caller.organizationId, name, promptText: prompt });
    const integrationId = String(created.id);
    await this.vis.analyzeIntegration(integrationId, prompt, { q_source: 'REST API', q_frequency: 'MANUAL' });
    this.vis.setDirectionConnections(integrationId, { sourceConnectionId: id, targetConnectionId: target.id });
    this.vis.readFromToolList(integrationId, list);
    this.vis.updateIntegration(integrationId, { name });
    this.vis.setSampleSourceData(integrationId, sample.record);
    return { integrationId, sample };
  }

  private async signIn(tool: ToolDefinition, listKey: unknown, input: unknown, mid: string | undefined, caller: VisCaller) {
    const list = listOf(tool, listKey);
    const checked = checkValues(tool, input);
    const client = clientFor(tool, checked, clientOptions(tool, checked, { mid, organizationId: caller.organizationId }));
    await client.exchange();
    await client.check();
    return { values: client.current, sample: await readSample(client, list) };
  }

  private async signInToChat(tool: ToolDefinition, input: unknown, mid?: string, caller?: VisCaller) {
    const values = checkValues(tool, input);
    return { values, note: await new ChatClient(tool, values, false, mid && caller ? { mid, organizationId: caller.organizationId } : undefined).check() };
  }

  private mid(tool: ToolDefinition, id: unknown, caller: VisCaller): string | undefined {
    const chosen = typeof id === 'string' ? id.trim() : '';
    if (tool.reach === 'mid' && !chosen) throw new BadRequestException(`Choose a MID server to reach ${tool.name}.`);
    if (!chosen) return undefined;
    const row = storeOf().get('midServers', chosen);
    if (!row || row.organizationId !== caller.organizationId) throw new BadRequestException('Choose a MID server from the list.');
    return chosen;
  }

  /** Splits what may be shown again on the form from what must be encrypted. */
  private split(tool: ToolDefinition, values: ToolValues) {
    const shown = new Set(tool.fields.filter((field) => !field.secret).map((field) => field.key));
    const entries = Object.entries(values);
    return {
      open: Object.fromEntries(entries.filter(([key]) => shown.has(key))),
      sealed: JSON.stringify(Object.fromEntries(entries.filter(([key]) => !shown.has(key)))),
    };
  }

  private tool(key: string): ToolDefinition {
    const tool = findTool(key);
    if (!tool) throw new NotFoundException('This tool cannot be connected yet');
    return tool;
  }

  private toolConnection(id: string, caller: VisCaller) {
    const conn = this.store.get('connections', id);
    if (!conn || conn.organizationId !== caller.organizationId) throw new NotFoundException('Connection not found');
    const tool = toolOf(conn);
    if (!tool) throw new BadRequestException('This connection was not made from the catalogue');
    return { conn, tool };
  }
}
