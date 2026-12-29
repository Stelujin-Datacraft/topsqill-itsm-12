/** Posts messages to Slack and Microsoft Teams channels. */
import { BadRequestException } from '@nestjs/common';
import type { VisRecord, VisStore } from '../store/vis.store';
import { midFetch } from '../mid/mid-fetch';
import { publicFetch } from '../mid/http-request';
import { ToolError } from './tool-client';
import { configOf, savedValues, toolOf } from './tool-connection';
import type { ToolDefinition, ToolValues } from './tools';

type ChatReach = { mid?: string; organizationId?: string };

/** Typed-in webhook addresses are checked like other addresses. Tests still stand in for fetch. */
function chatFetch(reach?: ChatReach): typeof fetch {
  if (reach?.mid && reach.organizationId) return midFetch(reach.mid, reach.organizationId);
  if (process.env.VIS_STORE_MEMORY === '1') return fetch;
  return publicFetch;
}

/** Kept apart from sources, so these connections are not offered where records are read. */
export const MESSAGING_KIND = 'MESSAGING';

export interface ChatMessage {
  title: string;
  text: string;
  link?: { url: string; label: string };
}

export interface ChatChannel {
  id: string;
  name: string;
  private: boolean;
}

interface SlackAnswer {
  ok: boolean;
  error?: string;
  needed?: string;
  team?: string;
  user?: string;
  channels?: Array<{ id: string; name: string; is_private?: boolean }>;
  response_metadata?: { next_cursor?: string };
}

const TIMEOUT_MS = 15_000;
const ATTEMPTS = 3;
const MAX_WAIT_SECONDS = 30;
/** Slack shortens longer messages, and Teams refuses cards that are too large. */
const MAX_TEXT = 3500;
const CHANNEL_PAGES = 10;

const SAMPLE_CHANNELS: ChatChannel[] = [
  { id: 'SAMPLE1', name: 'general', private: false },
  { id: 'SAMPLE2', name: 'it-support', private: false },
  { id: 'SAMPLE3', name: 'security-alerts', private: true },
];

const SLACK_REASONS: Record<string, string> = {
  channel_not_found: 'Slack cannot find that channel. If it is private, type /invite and the app\'s name in the channel first.',
  not_in_channel: 'The app is not in that channel. Type /invite and the app\'s name in the channel first.',
  is_archived: 'That Slack channel is archived. Choose another one.',
  restricted_action: 'Your Slack workspace does not let this app post in that channel.',
};
const SLACK_SIGN_IN = ['invalid_auth', 'not_authed', 'account_inactive', 'token_revoked', 'token_expired', 'not_allowed_token_type'];

const wait = (seconds: number) => new Promise((resolve) => { setTimeout(resolve, Math.min(seconds, MAX_WAIT_SECONDS) * 1000); });
const shorten = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 150);

/**
 * Tries again only when the tool says it did not take the message. After a timeout the message
 * may already be in the channel, and sending it again would show it twice.
 */
async function post(tool: ToolDefinition, url: string, init: RequestInit, send: typeof fetch = fetch): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    let res: Response;
    try {
      res = await send(url, { ...init, method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new ToolError((error as Error)?.name === 'TimeoutError'
        ? `${tool.name} took too long to answer, so the message may or may not have been posted.`
        : `Could not reach ${tool.name}. Try again in a few minutes.`);
    }
    if (attempt >= ATTEMPTS || ![429, 503].includes(res.status)) return res;
    const asked = Number(res.headers.get('retry-after') ?? NaN);
    await res.body?.cancel();
    await wait(Number.isFinite(asked) ? asked : 2 ** attempt);
  }
}

async function slack(tool: ToolDefinition, values: ToolValues, method: string, form: Record<string, string>): Promise<SlackAnswer> {
  const res = await post(tool, `https://slack.com/api/${method}`, {
    headers: { Authorization: `Bearer ${values.token}`, 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
    body: new URLSearchParams(form).toString(),
  });
  if (res.status === 429) throw new ToolError('Slack is getting too many requests. Try again in a few minutes.', 429);
  const body = await res.json().catch(() => null) as SlackAnswer | null;
  // Slack answers most mistakes with HTTP 200 and `ok: false`.
  if (body?.ok) return body;
  const code = String(body?.error || '');
  if (SLACK_SIGN_IN.includes(code)) throw new ToolError(`Slack did not accept the bot token (${code}). Copy it again, or reinstall the app.`, 401);
  if (code === 'missing_scope') {
    throw new ToolError(`The Slack app needs the scope ${body?.needed || 'it is missing'}. Add it under OAuth & Permissions, then reinstall the app.`, 403);
  }
  throw new ToolError(SLACK_REASONS[code] || (code ? `Slack refused the request (${code}).` : `Slack did not answer as expected (HTTP ${res.status}).`), res.status);
}

/** Without this, text from a record could notify a whole channel or hide where a link goes. */
const slackText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function slackMessage({ title, text, link }: ChatMessage): string {
  return [
    title && `*${slackText(oneLine(title))}*`,
    slackText(shorten(text)),
    link && `<${slackText(link.url)}|${slackText(link.label)}>`,
  ].filter(Boolean).join('\n');
}

/** Plain text runs, because Teams would turn text from a record into links and formatting elsewhere. */
function teamsMessage({ title, text, link }: ChatMessage) {
  const line = (content: string, style: object = {}) => ({ type: 'RichTextBlock', inlines: [{ type: 'TextRun', text: content, ...style }] });
  return {
    type: 'message',
    attachments: [{
      contentType: 'application/vnd.microsoft.card.adaptive',
      contentUrl: null,
      content: {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
        type: 'AdaptiveCard',
        version: '1.4',
        body: [
          ...(title ? [line(oneLine(title), { weight: 'Bolder', size: 'Medium' })] : []),
          ...shorten(text).split(/\r?\n/).filter((row) => row.trim()).map((row) => line(row)),
        ],
        ...(link ? { actions: [{ type: 'Action.OpenUrl', title: link.label, url: link.url }] } : {}),
      },
    }],
  };
}

async function sendToTeams(tool: ToolDefinition, values: ToolValues, message: ChatMessage, send: typeof fetch = fetch): Promise<void> {
  const res = await post(tool, values.link, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(teamsMessage(message)) }, send);
  if (res.ok) return;
  if ([400, 401, 403, 404, 410].includes(res.status)) {
    throw new ToolError(`Microsoft Teams did not accept the message (HTTP ${res.status}). Check that the workflow is still turned on in Teams, and copy its link again.`, res.status);
  }
  throw new ToolError(res.status === 429
    ? 'Microsoft Teams is getting too many messages. Try again in a few minutes.'
    : `Microsoft Teams did not accept the message (HTTP ${res.status}).`, res.status);
}

const HELLO: ChatMessage = { title: 'Topsqill is connected', text: 'This is a test message. Workflows can now post here.' };

const plain = ({ title, text, link }: ChatMessage) => [title, text, link && `${link.label}: ${link.url}`].filter(Boolean).join('\n');

async function postJson(tool: ToolDefinition, url: string, body: unknown, headers: Record<string, string> = {}, send: typeof fetch = fetch): Promise<void> {
  const res = await post(tool, url, { headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }, send);
  if (res.ok) return;
  throw new ToolError(`${tool.name} did not accept the message (HTTP ${res.status}). Check the sign-in and try again.`, res.status);
}

async function sendElsewhere(tool: ToolDefinition, values: ToolValues, message: ChatMessage, send: typeof fetch): Promise<void> {
  const text = plain(message);
  if (tool.key === 'telegram') {
    await postJson(tool, `https://api.telegram.org/bot${values.token}/sendMessage`, { chat_id: values.chat, text }, {}, send);
    return;
  }
  if (tool.key === 'webex') {
    await postJson(tool, 'https://webexapis.com/v1/messages', { roomId: values.room, text }, { Authorization: `Bearer ${values.apiKey}` }, send);
    return;
  }
  if (tool.key === 'discord') {
    await postJson(tool, values.link, { content: text.slice(0, 1900) }, {}, send);
    return;
  }
  await postJson(tool, values.link, { text }, {}, send);
}

export class ChatClient {
  constructor(
    private readonly tool: ToolDefinition,
    private readonly values: ToolValues,
    /** Shows what would be posted, and sends nothing. */
    private readonly sample = false,
    private readonly reach?: ChatReach,
  ) {}

  /** Checks the sign-in. A link or a room can only be checked by posting to it. */
  async check(): Promise<string> {
    if (this.sample) return `Sample connection. Nothing is sent to ${this.tool.name}.`;
    if (this.tool.key === 'slack') {
      const { team, user } = await slack(this.tool, this.values, 'auth.test', {});
      return `Signed in to ${team} as ${user}.`;
    }
    if (this.tool.key === 'telegram') {
      const res = await chatFetch(this.reach)(`https://api.telegram.org/bot${this.values.token}/getMe`, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
      const body = await res.json().catch(() => null) as { ok?: boolean; result?: { username?: string } } | null;
      if (!body?.ok) throw new ToolError('Telegram did not accept the bot token. Copy it again from BotFather.', 401);
      return `Signed in to Telegram as ${body.result?.username || 'the bot'}.`;
    }
    await this.send(undefined, HELLO);
    return `${this.tool.name} took a test message for ${this.values.channel}. Check that it appears there.`;
  }

  /** Channels to choose from. Other chat tools already belong to one channel. */
  async channels(): Promise<ChatChannel[]> {
    if (this.tool.key !== 'slack') return [];
    if (this.sample) return SAMPLE_CHANNELS;
    const found: ChatChannel[] = [];
    let cursor = '';
    for (let page = 0; page < CHANNEL_PAGES; page += 1) {
      const body = await slack(this.tool, this.values, 'conversations.list', {
        types: 'public_channel,private_channel', exclude_archived: 'true', limit: '1000', ...(cursor ? { cursor } : {}),
      });
      for (const { id, name, is_private: isPrivate } of body.channels || []) found.push({ id, name, private: Boolean(isPrivate) });
      cursor = body.response_metadata?.next_cursor || '';
      if (!cursor) break;
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }

  async send(channel: string | undefined, message: ChatMessage = HELLO): Promise<{ sent: boolean }> {
    if (this.tool.key === 'slack' && !channel) throw new BadRequestException('Choose a Slack channel.');
    if (this.sample) return { sent: false };
    const send = chatFetch(this.reach);
    if (this.tool.key === 'teams') await sendToTeams(this.tool, this.values, message, send);
    else if (this.tool.key === 'slack') await slack(this.tool, this.values, 'chat.postMessage', { channel: channel!, text: slackMessage(message), unfurl_links: 'false', unfurl_media: 'false' });
    else await sendElsewhere(this.tool, this.values, message, send);
    return { sent: true };
  }
}

/** A saved Slack or Teams connection of this organization. */
export function savedChat(store: VisStore, conn: VisRecord, organizationId: string | null | undefined): ChatClient {
  const tool = toolOf(conn);
  if (!tool?.sends) throw new BadRequestException(`"${conn.name}" cannot send messages`);
  return new ChatClient(tool, savedValues(store, conn, organizationId), configOf(conn).sample, { mid: configOf(conn).mid, organizationId: organizationId || undefined });
}

export async function testChatConnection(store: VisStore, conn: VisRecord, organizationId: string | null | undefined) {
  try {
    return { ok: true, status: 200, data: { note: await savedChat(store, conn, organizationId).check() } };
  } catch (error) {
    return { ok: false, status: error instanceof ToolError ? error.httpStatus : undefined, error: error instanceof Error ? error.message : String(error) };
  }
}
