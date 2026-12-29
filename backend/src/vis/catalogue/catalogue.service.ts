import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { VisService } from '../integrations/vis.service';
import { sealSecret } from '../security/secret-provider';
import type { VisCaller } from '../security/vis-caller';
import { getVisStore, type VisRecord } from '../store/vis.store';
import { checkValues, ToolClient } from './tool-client';
import { listOf, readSample, savedValues, toolOf, type ToolSample } from './tool-connection';
import { findTool, TOOLS, type ToolDefinition, type ToolValues } from './tools';

@Injectable()
export class CatalogueService {
  private readonly store = getVisStore();

  constructor(@Inject(VisService) private readonly vis: VisService) {}

  /** What the setup form needs to know about each tool that can be connected. */
  tools() {
    return TOOLS.map(({ key, name, signIn, steps, docsUrl, fields, lists }) => ({
      key,
      name,
      signIn,
      steps,
      docsUrl,
      fields: fields.map(({ pattern: _pattern, ...field }) => field),
      lists: lists.map((list) => ({ key: list.key, label: list.label, access: list.access, note: list.note })),
    }));
  }

  /** Signs in and reads some records first. Nothing is saved unless that works. */
  async connect(key: string, body: { name?: string; list?: string; values?: unknown }, caller: VisCaller) {
    const tool = findTool(key);
    if (!tool) throw new NotFoundException('This tool cannot be connected yet');
    const list = listOf(tool, body?.list);
    const { values, sample } = await this.signIn(tool, body?.list, body?.values);
    const { open, sealed } = this.split(tool, values);
    const connection = this.vis.createConnection({
      organizationId: caller.organizationId,
      name: String(body?.name || '').trim().slice(0, 120) || tool.name,
      kind: 'REST_API',
      baseUrl: tool.baseUrl(values),
      authType: 'TOOL',
      secret: sealed,
      config: { tool: tool.key, list: list.key, values: open },
    });
    return { connection, sample };
  }

  /** Replaces the sign-in, for example after a password change. The old one stays if the new one fails. */
  async updateSignIn(id: string, body: { values?: unknown }, caller: VisCaller) {
    const { conn, tool } = this.toolConnection(id, caller);
    const { list } = conn.config as { list: string };
    const { values, sample } = await this.signIn(tool, list, body?.values);
    const { open, sealed } = this.split(tool, values);
    const updatedAt = new Date().toISOString();
    this.store.update('credentials', String(conn.credentialRefId), { _secretPayload: sealSecret(sealed), updatedAt });
    this.store.update('connections', id, {
      baseUrl: tool.baseUrl(values), config: { ...(conn.config as object), values: open }, updatedAt,
    });
    return { sample };
  }

  /** Creates an integration that reads one of the tool's lists, ready for choosing a form. */
  async startIntegration(id: string, body: { list?: string; targetConnectionId?: string }, caller: VisCaller) {
    const { conn, tool } = this.toolConnection(id, caller);
    const list = listOf(tool, body?.list);
    const target = this.store.get('connections', String(body?.targetConnectionId));
    if (target?.kind !== 'INTERNAL_APPLICATION_API') throw new BadRequestException('Choose the Form API connection to write to');
    const sample = await this.sample(conn, tool, list.key, caller);

    const name = `${conn.name}: ${list.label}`;
    const prompt = `Read ${list.label.toLowerCase()} from ${tool.name} and create or update records in our internal form.`;
    const created = this.vis.createIntegration({ organizationId: caller.organizationId, name, promptText: prompt });
    const integrationId = String(created.id);
    await this.vis.analyzeIntegration(integrationId, prompt, { q_source: 'REST API', q_frequency: 'MANUAL' });
    this.vis.setDirectionConnections(integrationId, { sourceConnectionId: id, targetConnectionId: target.id });
    this.vis.readFromToolList(integrationId, list);
    this.vis.updateIntegration(integrationId, { name });
    if (sample.record) this.vis.setSampleSourceData(integrationId, sample.record);
    return { integrationId, sample };
  }

  /** The first records of a list, read with the saved sign-in. */
  async sampleOf(id: string, listKey: string | undefined, caller: VisCaller): Promise<ToolSample> {
    const { conn, tool } = this.toolConnection(id, caller);
    return this.sample(conn, tool, listKey || String((conn.config as any).list), caller);
  }

  private sample(conn: VisRecord, tool: ToolDefinition, listKey: string, caller: VisCaller) {
    return readSample(new ToolClient(tool, savedValues(this.store, conn, caller.organizationId)), listOf(tool, listKey));
  }

  private async signIn(tool: ToolDefinition, listKey: unknown, input: unknown) {
    const list = listOf(tool, listKey);
    const values = await new ToolClient(tool, checkValues(tool, input)).exchange();
    const client = new ToolClient(tool, values);
    await client.check();
    return { values, sample: await readSample(client, list) };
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

  private toolConnection(id: string, caller: VisCaller) {
    const conn = this.store.get('connections', id);
    if (!conn || conn.organizationId !== caller.organizationId) throw new NotFoundException('Connection not found');
    const tool = toolOf(conn);
    if (!tool) throw new BadRequestException('This connection was not made from the catalogue');
    return { conn, tool };
  }
}
