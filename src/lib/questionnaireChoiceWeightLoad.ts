import { backend as supabase } from '@/services/api';
import { questionnaireChoiceWeights, questionnaireQuestionWeight, questionnaireResponseType, questionnaireSourceQuestionId } from '@/lib/questionnaireDropdownFields';

async function loadQuestionnaireScoreFields(formId: string, row: Record<string, unknown>) {
  const { data: answerFields } = await supabase.from('form_fields').select('id, options, custom_config').eq('form_id', formId);
  const sourceId = questionnaireSourceQuestionId(answerFields || [], row);
  let questionFields: Array<{ id?: string; options?: unknown; custom_config?: unknown }> = [];
  if (sourceId) {
    const { data: question } = await supabase.from('form_submissions').select('form_id').eq('id', sourceId).maybeSingle();
    if (question?.form_id) {
      const loaded = await supabase.from('form_fields').select('id, options, custom_config').eq('form_id', question.form_id);
      questionFields = loaded.data || [];
    }
  }
  const loadedAnswerFields = answerFields || [];
  const hasAnswerOptions = loadedAnswerFields.some((field) => {
    const config = typeof field.custom_config === 'string' ? (() => { try { return JSON.parse(field.custom_config); } catch { return null; } })() : field.custom_config;
    const key = config && typeof config === 'object' ? (config as { libraryKey?: string }).libraryKey : '';
    return key === 'answer_rating' || key === 'answer_yes_no';
  });
  if (!hasAnswerOptions) {
    const { data: form } = await supabase.from('forms').select('project_id').eq('id', formId).maybeSingle();
    if (form?.project_id) {
      const { data: answerForm } = await supabase.from('forms').select('id').eq('project_id', form.project_id).eq('reference_id', 'grc.questionnaire-answer').maybeSingle();
      if (answerForm?.id) {
        const loaded = await supabase.from('form_fields').select('id, options, custom_config').eq('form_id', answerForm.id);
        loadedAnswerFields.push(...(loaded.data || []));
      }
    }
  }
  return { answerFields: loadedAnswerFields, questionFields };
}

/** Score weights from the answer form options, then the source question's Custom Values options. */
export async function loadQuestionnaireChoiceWeights(formId: string, row: Record<string, unknown>): Promise<Record<string, number>> {
  const { answerFields, questionFields } = await loadQuestionnaireScoreFields(formId, row);
  return questionnaireChoiceWeights(answerFields, questionFields);
}

/** Choice weights and the Question Weight from Field Weightage. */
export async function loadQuestionnaireScoring(formId: string, row: Record<string, unknown>): Promise<{
  choiceWeights: Record<string, number>;
  questionWeight: number;
}> {
  const { answerFields, questionFields } = await loadQuestionnaireScoreFields(formId, row);
  return {
    choiceWeights: questionnaireChoiceWeights(answerFields, questionFields),
    questionWeight: questionnaireQuestionWeight(answerFields, questionFields, questionnaireResponseType(answerFields, row) || questionnaireResponseType(questionFields, row)),
  };
}
