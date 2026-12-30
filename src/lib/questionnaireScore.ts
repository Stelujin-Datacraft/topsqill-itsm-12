export function parseScaleChoices(scale: unknown): string[] {
  const text = typeof scale === 'string' ? scale : '';
  const choices: string[] = [];
  const pattern = /(?:^|[,;])\s*(\d+)\s+([A-Za-z][^,;.]*)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const label = match[2].trim();
    if (label) choices.push(`${match[1]} ${label}`);
  }
  return choices;
}

export function scaleKind(category: unknown, question: unknown): 'likelihood' | 'impact' | null {
  const text = `${category || ''} ${question || ''}`.toLowerCase();
  if (text.includes('likelihood')) return 'likelihood';
  if (text.includes('impact')) return 'impact';
  return null;
}

export function defaultValueWeights(responseType: string, choices: string[]): string {
  if (responseType === 'Yes or No') return 'Yes=1\nNo=0';
  if (responseType === 'Rating 1 to 5') {
    const labels = choices.length ? choices : ['1', '2', '3', '4', '5'];
    return labels.map((label) => `${label}=${label.match(/^\d+/)?.[0] || '1'}`).join('\n');
  }
  if (responseType === 'Custom Values') return choices.map((choice) => `${choice}=1`).join('\n');
  return '';
}

export function parseValueWeights(raw: unknown): Map<string, number> {
  const weights = new Map<string, number>();
  const text = typeof raw === 'string' ? raw : '';
  for (const line of text.split('\n')) {
    const index = line.lastIndexOf('=');
    if (index <= 0) continue;
    const label = line.slice(0, index).trim();
    const value = Number(line.slice(index + 1).trim());
    if (label && Number.isFinite(value)) weights.set(label, value);
  }
  return weights;
}

function scalar(value: unknown): string {
  if (value && typeof value === 'object' && 'value' in value) value = (value as { value: unknown }).value;
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

export function selectedAnswer(row: Record<string, unknown>, fields: {
  responseType?: string;
  yesNo?: string;
  rating?: string;
  text?: string;
  custom?: string;
}): string {
  const type = fields.responseType ? scalar(row[fields.responseType]) : '';
  const field = type === 'Yes or No' ? fields.yesNo
    : type === 'Rating 1 to 5' ? fields.rating
      : type === 'Custom Values' ? fields.custom
        : fields.text;
  const value = field ? scalar(row[field]) : '';
  return value === '-' ? '' : value;
}

export function scoreAnswer(row: Record<string, unknown>, fields: {
  responseType?: string;
  yesNo?: string;
  rating?: string;
  text?: string;
  custom?: string;
  questionWeight?: string;
  valueWeights?: string;
}): { complete: boolean; score: number | null; weighted: number | null } {
  const answer = selectedAnswer(row, fields);
  if (!answer) return { complete: false, score: null, weighted: null };
  const weights = parseValueWeights(fields.valueWeights ? row[fields.valueWeights] : '');
  const type = fields.responseType ? scalar(row[fields.responseType]) : '';
  const selected = type === 'Custom Values' ? answer.split('\n').map((item) => item.trim()).filter(Boolean) : [answer];
  const parts = selected.map((choice) => {
    const leading = choice.match(/^\d+/)?.[0];
    return weights.get(choice) ?? (leading ? weights.get(leading) : undefined) ?? (leading ? Number(leading) : null);
  });
  const valueWeight = parts.some((part) => part == null || !Number.isFinite(part))
    ? null
    : parts.reduce((sum, part) => sum + (part || 0), 0);
  const questionWeightRaw = fields.questionWeight ? Number(scalar(row[fields.questionWeight]) || '1') : 1;
  const questionWeight = Number.isFinite(questionWeightRaw) && questionWeightRaw > 0 ? questionWeightRaw : 1;
  if (valueWeight == null || !Number.isFinite(valueWeight)) return { complete: true, score: null, weighted: null };
  return { complete: true, score: valueWeight, weighted: questionWeight * valueWeight };
}
