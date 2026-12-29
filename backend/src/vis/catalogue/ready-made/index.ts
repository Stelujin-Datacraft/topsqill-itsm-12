import { ACCOUNTING, DATA, DOCUMENTS, ERP, HIRING, PAYMENTS, PEOPLE_TOOLS, SALES } from './business';
import { CHAT_TOOLS } from './chat-tools';
import { DATABASES } from './databases';
import { CLOUD, DEVICES, IDENTITY, MONITORING, RISK, THREATS, WEAKNESSES } from './it';
import { MORE_TOOLS } from './more';
import { EMAIL, MEETINGS, PROJECTS, SERVICE_DESK } from './service-desk';
import { AI, AUTOMATION, DEVELOPMENT, MARKETING } from './software';

export const READY_MADE = [
  ...SERVICE_DESK, ...PROJECTS, ...MEETINGS, ...EMAIL,
  ...IDENTITY, ...DEVICES, ...CLOUD, ...THREATS, ...WEAKNESSES, ...MONITORING, ...RISK,
  ...PEOPLE_TOOLS, ...HIRING, ...SALES, ...ERP, ...ACCOUNTING, ...PAYMENTS, ...DOCUMENTS, ...DATA,
  ...AUTOMATION, ...DEVELOPMENT, ...AI, ...MARKETING,
  ...MORE_TOOLS, ...CHAT_TOOLS, ...DATABASES,
];
