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
  choiceWeights?: Record<string, number>;
}): { complete: boolean; score: number | null; weighted: number | null } {
  const answer = selectedAnswer(row, fields);
  if (!answer) return { complete: false, score: null, weighted: null };
  const weights = fields.choiceWeights || {};
  const type = fields.responseType ? scalar(row[fields.responseType]) : '';
  const selected = type === 'Custom Values' ? answer.split('\n').map((item) => item.trim()).filter(Boolean) : [answer];
  const parts = selected.map((choice) => {
    if (Object.prototype.hasOwnProperty.call(weights, choice) && Number.isFinite(weights[choice])) return weights[choice];
    const leading = choice.match(/^\d+/)?.[0];
    if (leading && Object.prototype.hasOwnProperty.call(weights, leading) && Number.isFinite(weights[leading])) return weights[leading];
    if (leading) return Number(leading);
    if (type === 'Yes or No' && choice === 'Yes') return 1;
    if (type === 'Yes or No' && choice === 'No') return 0;
    return null;
  });
  const valueWeight = parts.some((part) => part == null || !Number.isFinite(part))
    ? null
    : parts.reduce((sum, part) => sum + (part || 0), 0);
  const questionWeightRaw = fields.questionWeight ? Number(scalar(row[fields.questionWeight]) || '1') : 1;
  const questionWeight = Number.isFinite(questionWeightRaw) && questionWeightRaw > 0 ? questionWeightRaw : 1;
  if (valueWeight == null || !Number.isFinite(valueWeight)) return { complete: true, score: null, weighted: null };
  return { complete: true, score: valueWeight, weighted: questionWeight * valueWeight };
}
