export interface SelectOptionRef {
  value?: string;
  label?: string;
}

/** Stored answers may still hold the Label from before the option Value became the number. */
export function selectOptionValue(options: SelectOptionRef[] | undefined, stored: unknown): string {
  const text = stored == null ? '' : String(stored);
  if (!text) return '';
  const match = options?.find((option) => option.value === text) || options?.find((option) => option.label === text);
  return match?.value || text;
}

export function selectOptionLabel(options: SelectOptionRef[] | undefined, stored: unknown): string {
  const text = stored == null ? '' : String(stored);
  if (!text) return '';
  const match = options?.find((option) => option.value === text) || options?.find((option) => option.label === text);
  return match?.label || text;
}
