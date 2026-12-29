/** Chat tools that workflows can post to. Each connection belongs to one channel or room. */
import { address, apiKey, bearer, header, hidden, text, tool } from '../define';
import type { ToolDefinition } from '../tools';

const channel = text('channel', 'Channel name', 'IT Support', 'Only so that you can recognise it here.');
const link = (pattern: RegExp, hint: string) => hidden('link', 'Incoming webhook link', 'Anyone with this link can post, so it is saved like a password.', { pattern, patternHint: hint });

const webhook = (name: string, how: string, docs: string, pattern: RegExp, hint: string): ToolDefinition => tool(name, {
  signIn: 'Incoming webhook', how, docs, fields: [channel, link(pattern, hint)], base: () => 'https://example.com', auth: { kind: 'headers', headers: () => ({}) }, lists: [], sends: true,
});

export const CHAT_TOOLS = [
  webhook('Google Chat', 'In Google Chat, open the space, Apps & integrations, Webhooks, and add one. Copy the link.', 'https://developers.google.com/workspace/chat/quickstart/webhooks', /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/\S+$/i, 'the webhook link from Google Chat'),
  webhook('Discord', 'In Discord, open the channel settings, Integrations, Webhooks, and copy the webhook URL.', 'https://discord.com/developers/docs/resources/webhook', /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\S+$/i, 'a Discord webhook URL'),
  tool('Mattermost', {
    signIn: 'Incoming webhook', how: 'In Mattermost, open Integrations, Incoming Webhooks, add one for the channel and copy the link. Enter the Mattermost address too.',
    docs: 'https://developers.mattermost.com/integrate/webhooks/incoming/', fields: [address('https://chat.example.com'), channel, link(/^https?:\/\/\S+$/i, 'the webhook link from Mattermost')],
    base: (v) => v.server, auth: { kind: 'headers', headers: () => ({}) }, lists: [], sends: true, reach: 'either',
  }),
  tool('Rocket.Chat', {
    signIn: 'Incoming webhook', how: 'In Rocket.Chat, open Workspace, Integrations, New, Incoming, and copy the webhook URL. Enter the Rocket.Chat address too.',
    docs: 'https://docs.rocket.chat/docs/integrations', fields: [address('https://chat.example.com'), channel, link(/^https?:\/\/\S+$/i, 'the webhook link from Rocket.Chat')],
    base: (v) => v.server, auth: { kind: 'headers', headers: () => ({}) }, lists: [], sends: true, reach: 'either',
  }),
  webhook('Zoho Cliq', 'In Zoho Cliq, open the channel, Connectors or Bots if you use one, or create an incoming webhook and copy the link.', 'https://www.zoho.com/cliq/help/platform/webhook-tokens.html', /^https:\/\/cliq\.zoho\.[a-z.]+\/\S+$/i, 'the webhook link from Zoho Cliq'),
  tool('Telegram', {
    signIn: 'Bot token', how: ['Talk to BotFather in Telegram, create a bot and copy the token.', 'Add the bot to the group or channel, then enter the chat ID. A group ID starts with a minus.'],
    docs: 'https://core.telegram.org/bots/api', fields: [channel, hidden('token', 'Bot token'), text('chat', 'Chat ID', '-1001234567890', '', { pattern: /^-?\d+$/, patternHint: 'the numeric chat ID' })],
    base: () => 'https://api.telegram.org', auth: { kind: 'headers', headers: () => ({}) }, lists: [], sends: true,
  }),
  tool('Webex', {
    signIn: 'Bot token', how: 'Create a Webex bot, copy its access token, add the bot to the space, and enter the space ID.',
    docs: 'https://developer.webex.com/docs/bots', fields: [channel, apiKey('Bot access token'), text('room', 'Space ID')],
    base: () => 'https://webexapis.com', auth: bearer(), lists: [], sends: true,
  }),
];
