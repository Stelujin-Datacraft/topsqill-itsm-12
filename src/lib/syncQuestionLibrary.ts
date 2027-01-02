import { RISK_ASSESSMENT_QUESTION_REFERENCE_ID, QUESTIONNAIRE_ANSWER_REFERENCE_ID } from '@/lib/grc/entityManagementCatalog';
import { backend as supabase } from '@/services/api';
import { applyQuestionScoringFields, questionFieldRefs, type QuestionLibraryKeyMap } from '@/lib/questionnaireQuestionScoring';

function libraryKeyOf(row: { custom_config?: unknown }): string | undefined {
  const config = typeof row.custom_config === 'string'
    ? (() => { try { return JSON.parse(row.custom_config); } catch { return null; } })()
    : row.custom_config;
  return config && typeof config === 'object' ? (config as { libraryKey?: string }).libraryKey : undefined;
}

function keyMap(fields: Array<{ id: string; custom_config?: unknown }>): QuestionLibraryKeyMap {
  return new Map(fields.map((row) => [libraryKeyOf(row), row.id]));
}

function firstReference(value: unknown): { id?: string; submission_ref_id?: string | null } | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const item = value[0];
  if (item && typeof item === 'object') {
    const row = item as { id?: string; submission_ref_id?: string | null };
    return row.id ? row : null;
  }
  return null;
}

function linkMatches(value: unknown, row: { id: string; submission_ref_id?: string | null }) {
  const linked = firstReference(value);
  return Boolean(linked?.id && linked.id === row.id);
}

function crossRefValue(records: Array<{ id: string; submission_ref_id?: string | null }>, formId: string) {
  return records.map((row) => ({
    id: row.id,
    formId,
    label: row.submission_ref_id || row.id,
    value: row.id,
  }));
}

/** Load linked Risk Assessment data and fill scoring showcase fields on a Question Library row. */
export async function enrichQuestionLibrarySubmission(
  projectId: string,
  questionFormId: string,
  questionFields: Array<{ id: string; options?: unknown; custom_config?: unknown }>,
  data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const questionKeys = keyMap(questionFields);
  const linkId = questionKeys.get('risk_assessment');
  const typeId = questionKeys.get('response_type');
  if (!linkId || !typeId) return data;

  const linked = firstReference(data[linkId]);
  if (!linked?.id) return data;

  const { data: assessmentRow } = await supabase
    .from('form_submissions')
    .select('submission_data, form_id')
    .eq('id', linked.id)
    .maybeSingle();
  if (!assessmentRow?.submission_data) return data;

  const { data: assessmentFields } = await supabase
    .from('form_fields')
    .select('id, custom_config')
    .eq('form_id', assessmentRow.form_id);
  const assessmentKeys = keyMap(assessmentFields || []);

  const { data: answerForm } = await supabase
    .from('forms')
    .select('id')
    .eq('project_id', projectId)
    .eq('reference_id', QUESTIONNAIRE_ANSWER_REFERENCE_ID)
    .maybeSingle();
  let answerFields: Array<{ id: string; options?: unknown; custom_config?: unknown }> = [];
  if (answerForm?.id) {
    const loaded = await supabase.from('form_fields').select('id, options, custom_config').eq('form_id', answerForm.id);
    answerFields = loaded.data || [];
  }

  return applyQuestionScoringFields(
    data,
    questionKeys,
    (assessmentRow.submission_data || {}) as Record<string, unknown>,
    assessmentKeys,
    questionFieldRefs(questionKeys, questionFields),
    questionFieldRefs(keyMap(answerFields), answerFields),
  );
}

/** After saving a question, refresh template Answer Library link and copied question fields. */
export async function syncQuestionLibraryTemplateAnswer(
  projectId: string,
  questionId: string,
  questionData: Record<string, unknown>,
): Promise<void> {
  const { data: questionForm } = await supabase
    .from('forms')
    .select('id')
    .eq('project_id', projectId)
    .eq('reference_id', RISK_ASSESSMENT_QUESTION_REFERENCE_ID)
    .maybeSingle();
  const { data: answerForm } = await supabase
    .from('forms')
    .select('id')
    .eq('project_id', projectId)
    .eq('reference_id', QUESTIONNAIRE_ANSWER_REFERENCE_ID)
    .maybeSingle();
  if (!questionForm?.id || !answerForm?.id) return;

  const [questionFieldsRes, answerFieldsRes, answersRes] = await Promise.all([
    supabase.from('form_fields').select('id, custom_config').eq('form_id', questionForm.id),
    supabase.from('form_fields').select('id, custom_config').eq('form_id', answerForm.id),
    supabase.from('form_submissions').select('id, submission_data').eq('form_id', answerForm.id),
  ]);
  const questionKeys = keyMap(questionFieldsRes.data || []);
  const answerKeys = keyMap(answerFieldsRes.data || []);
  const sourceQuestionId = answerKeys.get('source_question');
  const answerRoleId = answerKeys.get('answer_role');
  const libraryAnswerId = questionKeys.get('library_answer');
  if (!sourceQuestionId || !answerRoleId) return;

  let template = (answersRes.data || []).find((row) => {
    const data = (row.submission_data || {}) as Record<string, unknown>;
    if (String(data[answerRoleId] || '') !== 'Template') return false;
    const link = firstReference(data[sourceQuestionId]);
    return link?.id === questionId;
  });

  if (!template) {
    const submission: Record<string, unknown> = {
      [sourceQuestionId]: crossRefValue([{ id: questionId }], questionForm.id),
      [answerRoleId]: 'Template',
    };
    for (const key of ['question_id', 'question_order', 'question_category', 'question_text', 'response_type', 'custom_values', 'value_weights', 'custom_selection', 'rating_choices', 'question_weight', 'guidance', 'required_question']) {
      const sourceField = questionKeys.get(key);
      const targetField = answerKeys.get(key);
      if (sourceField && targetField && questionData[sourceField] !== undefined) {
        submission[targetField] = questionData[sourceField];
      }
    }
    const lifecycleId = answerKeys.get('lifecycle_status');
    if (lifecycleId) submission[lifecycleId] = 'Draft';
    const inserted = await supabase.from('form_submissions').insert({
      form_id: answerForm.id,
      submission_data: submission,
    }).select('id, submission_ref_id').single();
    template = inserted.data || undefined;
  } else {
    const data = { ...(template.submission_data as Record<string, unknown>) };
    let changed = false;
    for (const key of ['question_id', 'question_order', 'question_category', 'question_text', 'response_type', 'custom_values', 'value_weights', 'custom_selection', 'rating_choices', 'question_weight', 'guidance', 'required_question']) {
      const sourceField = questionKeys.get(key);
      const targetField = answerKeys.get(key);
      if (!sourceField || !targetField) continue;
      const nextValue = questionData[sourceField];
      if (nextValue !== undefined && data[targetField] !== nextValue) {
        data[targetField] = nextValue;
        changed = true;
      }
    }
    if (changed) {
      await supabase.from('form_submissions').update({ submission_data: data }).eq('id', template.id);
    }
  }

  if (libraryAnswerId && template?.id) {
    const current = questionData[libraryAnswerId];
    if (!linkMatches(current, template)) {
      const next = {
        ...questionData,
        [libraryAnswerId]: crossRefValue([{ id: template.id, submission_ref_id: template.submission_ref_id }], answerForm.id),
      };
      await supabase.from('form_submissions').update({ submission_data: next }).eq('id', questionId);
    }
  }
}