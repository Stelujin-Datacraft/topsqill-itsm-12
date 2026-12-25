import {
  DollarSign,
  Lock,
  CheckSquare,
  Search,
  Type,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { getFieldTypeConfig } from '@/data/fieldTypes';

const EXTRA_FIELD_ICONS: Record<string, LucideIcon> = {
  'user-picker': Users,
  currency: DollarSign,
  password: Lock,
  lookup: Search,
  switch: CheckSquare,
};

/** One color for each field type. Types that share an icon use the same color. */
export const FIELD_ICON_COLORS: Record<string, string> = {
  header: 'text-module-forms',
  description: 'text-module-forms',
  text: 'text-module-forms',
  textarea: 'text-module-forms',
  password: 'text-module-forms',
  switch: 'text-module-reports',
  'rich-text': 'text-module-knowledge',
  'section-break': 'text-module-overview',
  'horizontal-line': 'text-module-overview',
  'full-width-container': 'text-module-overview',
  'conditional-section': 'text-module-compliance',
  number: 'text-module-query',
  calculated: 'text-module-performance',
  slider: 'text-module-reports',
  rating: 'text-module-performance',
  currency: 'text-module-performance',
  date: 'text-module-workflows',
  time: 'text-module-workflows',
  datetime: 'text-module-workflows',
  select: 'text-module-reports',
  'multi-select': 'text-module-reports',
  radio: 'text-module-reports',
  checkbox: 'text-module-reports',
  'toggle-switch': 'text-module-reports',
  tags: 'text-module-reports',
  file: 'text-module-knowledge',
  image: 'text-module-knowledge',
  signature: 'text-module-knowledge',
  color: 'text-module-email',
  country: 'text-module-itam',
  address: 'text-module-itam',
  phone: 'text-module-itam',
  'geo-location': 'text-module-itam',
  email: 'text-module-email',
  url: 'text-module-relationship',
  'ip-address': 'text-module-relationship',
  barcode: 'text-module-ldap',
  'user-picker': 'text-module-access',
  'group-picker': 'text-module-access',
  'submission-access': 'text-module-access',
  'record-table': 'text-module-query',
  'matrix-grid': 'text-module-query',
  'query-field': 'text-module-query',
  'dynamic-dropdown': 'text-module-query',
  lookup: 'text-module-query',
  'cross-reference': 'text-module-relationship',
  'child-cross-reference': 'text-module-relationship',
  'workflow-trigger': 'text-module-workflows',
  approval: 'text-module-compliance',
};

export function getFieldTypeIcon(type: string): LucideIcon {
  return getFieldTypeConfig(type)?.icon || EXTRA_FIELD_ICONS[type] || Type;
}

export function getFieldIconColor(type: string): string {
  return FIELD_ICON_COLORS[type] || 'text-module-forms';
}
