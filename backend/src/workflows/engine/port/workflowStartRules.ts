export function conditionStartsWithButton(config: any): boolean {
  return Boolean(config?.manualButtonEnabled && String(config?.manualButtonName || '').trim());
}
