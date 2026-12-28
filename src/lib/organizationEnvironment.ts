export const ENVIRONMENT_PRESETS = ['Dev', 'QA', 'Prod'] as const;

export type EnvironmentPreset = (typeof ENVIRONMENT_PRESETS)[number];

export function normalizeEnvironmentName(value: string | null | undefined): string | null {
  const trimmed = (value || '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;
  const preset = ENVIRONMENT_PRESETS.find((item) => item.toLowerCase() === trimmed.toLowerCase());
  return preset || trimmed.slice(0, 24);
}

export function environmentChoice(value: string | null | undefined): EnvironmentPreset | 'custom' | 'none' {
  const normalized = normalizeEnvironmentName(value);
  if (!normalized) return 'none';
  if ((ENVIRONMENT_PRESETS as readonly string[]).includes(normalized)) return normalized as EnvironmentPreset;
  return 'custom';
}
