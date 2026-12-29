/** Workflow steps that post in a chat channel instead of notifying users. */
export const CHAT_NAMES = {
  slack: 'Slack',
  teams: 'Microsoft Teams',
  'google-chat': 'Google Chat',
  discord: 'Discord',
  mattermost: 'Mattermost',
  'rocket-chat': 'Rocket.Chat',
  'zoho-cliq': 'Zoho Cliq',
  telegram: 'Telegram',
  webex: 'Webex',
} as const;

export interface ChatNotification {
  type: keyof typeof CHAT_NAMES;
  connectionId?: string;
  connectionName?: string;
  channelId?: string;
  channelName?: string;
  subject?: string;
  message?: string;
  includeLink?: boolean;
}

export function isChatNotification(config: { type?: string } | null | undefined): config is ChatNotification {
  return Boolean(config?.type && config.type in CHAT_NAMES);
}

/** What is still missing before the step can be saved, or null. */
export function validateChatNotification(config: ChatNotification): string | null {
  if (!config.connectionId) return `Choose a ${CHAT_NAMES[config.type]} connection`;
  if (config.type === 'slack' && !config.channelId) return 'Choose a Slack channel';
  if (!config.message?.trim()) return 'Enter the message to send';
  return null;
}

/** Where the message goes, for the box on the workflow drawing. */
export function chatDestination(config: ChatNotification): string {
  const place = config.type === 'slack' ? config.channelName && `#${config.channelName}` : config.connectionName?.replace(new RegExp(`^${CHAT_NAMES[config.type]}: `), '');
  return `Message in ${CHAT_NAMES[config.type]}${place ? `: ${place}` : ''}`;
}
