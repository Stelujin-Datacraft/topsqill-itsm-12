/* eslint-disable @typescript-eslint/no-explicit-any -- The workflow engine passes untyped rows and settings. */
/** Posts a workflow message to a Slack or Microsoft Teams channel. */
import { savedChat } from '../../vis/catalogue/chat';
import { toolOf } from '../../vis/catalogue/tool-connection';
import { getVisStore } from '../../vis/store/vis.store';
import { engineDb } from '../engine/port/workflow-db';
import { formatDisplayValue } from '../engine/port/recordHistoryLogger';
import { check, getWorkflow, isUuid, loadRecord, referenceIds } from './workflow-runtime';

const CHAT_TYPES: Record<string, string> = {
  slack: 'Slack', teams: 'Microsoft Teams', 'google-chat': 'Google Chat', discord: 'Discord', mattermost: 'Mattermost',
  'rocket-chat': 'Rocket.Chat', 'zoho-cliq': 'Zoho Cliq', telegram: 'Telegram', webex: 'Webex',
};
const PLACEHOLDER = /\{\{\s*([^{}]+?)\s*\}\}/g;

export const isChatType = (type: unknown): boolean => typeof type === 'string' && type in CHAT_TYPES;

const key = (label: unknown) => String(label ?? '').trim().toLowerCase();
const appUrl = () => String(process.env.PUBLIC_APP_URL || process.env.CORS_ORIGIN || '').split(',')[0].trim().replace(/\/+$/, '');

async function names(db: any, table: string, columns: string, ids: string[], show: (row: any) => string): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter(isUuid))];
  if (!wanted.length) return new Map();
  return new Map((check(await db.from(table).select(columns).in('id', wanted)) || []).map((row: any) => [row.id, show(row)]));
}

/** The record's values as people see them, for the fields that the message names. */
async function readValues(db: any, record: any, form: any, used: Set<string>): Promise<Map<string, string>> {
  const values = new Map([['submission id', String(record.submission_ref_id || record.id)], ['form name', String(form.name || '')]]);
  const all = check(await db.from('form_fields').select('id, label, field_type, options').eq('form_id', record.form_id)) || [];
  const fields = all.filter((field: any) => used.has(key(field.label)));
  const data = record.submission_data || {};
  const list = (value: any) => (Array.isArray(value) ? value : value ? [value] : []);
  const of = (...types: string[]) => fields.filter((field: any) => types.includes(field.field_type));
  const access = of('submission-access').map((field: any) => data[field.id] || {});
  const references = of('cross-reference', 'child-cross-reference');

  const [users, groups, records] = await Promise.all([
    names(db, 'user_profiles', 'id, first_name, last_name, email', [...of('user-picker').flatMap((field: any) => list(data[field.id])), ...access.flatMap((value: any) => list(value.users))],
      (user) => [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email),
    names(db, 'groups', 'id, name', [...of('group-picker').flatMap((field: any) => list(data[field.id])), ...access.flatMap((value: any) => list(value.groups))], (group) => group.name),
    names(db, 'form_submissions', 'id, submission_ref_id', references.flatMap((field: any) => referenceIds(data[field.id])), (row) => row.submission_ref_id || row.id),
  ]);
  for (const field of fields) {
    const value = data[field.id];
    let options = field.options;
    if (typeof options === 'string') {
      try { options = JSON.parse(options); } catch { options = []; }
    }
    const shown = references.includes(field)
      ? referenceIds(value).map((id: string) => records.get(id) || id).join(', ')
      : formatDisplayValue(value, { ...field, options }, {
        getUserDisplayName: (id) => users.get(id) || id,
        getGroupDisplayName: (id) => groups.get(id) || id,
      });
    values.set(key(field.label), shown || '');
  }
  return values;
}

export async function sendChatMessage(context: any, config: any): Promise<Record<string, unknown>> {
  const db: any = engineDb();
  const toolName = CHAT_TYPES[config.type];
  if (!config.connectionId) throw new Error(`Choose a ${toolName} connection for this step`);
  const title = String(config.subject || '').trim();
  const text = String(config.message || '').trim();
  if (!text) throw new Error('Enter the message to send');

  const workflow = await getWorkflow(db, context.workflowId);
  const organizationId = workflow.organization_id
    || check(await db.from('projects').select('organization_id').eq('id', workflow.project_id).maybeSingle())?.organization_id;
  const store = getVisStore();
  const conn = store.get('connections', String(config.connectionId));
  if (!conn || conn.organizationId !== organizationId || toolOf(conn)?.key !== config.type) {
    throw new Error(`The ${toolName} connection used by this step no longer exists. Choose another one in the workflow.`);
  }

  const used = new Set([...`${title}\n${text}`.matchAll(PLACEHOLDER)].map(([, label]) => key(label)));
  const recordId = context.submissionId || context.triggerData?.submissionId;
  if (!recordId && used.size) throw new Error('This workflow has no current record, so the message cannot include its fields');
  // Read again, because earlier steps may have changed the record.
  const loaded = recordId ? await loadRecord(db, recordId, workflow.project_id) : null;
  const values = loaded && used.size ? await readValues(db, loaded.record, loaded.form, used) : new Map<string, string>();
  const fill = (template: string) => template.replace(PLACEHOLDER, (whole, label) => values.get(key(label)) ?? whole);

  const message = {
    title: fill(title),
    text: fill(text),
    link: loaded && config.includeLink !== false && appUrl()
      ? { url: `${appUrl()}/submission/${loaded.record.id}`, label: 'Open the record' }
      : undefined,
  };
  const { sent } = await savedChat(store, conn, organizationId).send(config.channelId, message);
  const channel = config.type === 'slack' ? `#${config.channelName || config.channelId}` : (conn.config as any)?.values?.channel || conn.name;
  return {
    actionType: 'send_notification',
    notificationType: config.type,
    connection: conn.name,
    channel,
    sent,
    note: sent ? `Posted to ${channel} in ${toolName}` : `Sample connection: this is what would be posted to ${toolName}. Nothing was sent.`,
    subject: message.title,
    message: message.text,
    link: message.link?.url ?? null,
  };
}
