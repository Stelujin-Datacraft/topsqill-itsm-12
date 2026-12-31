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
  return { answerFields: answerFields || [], questionFields };
}

/** Score weights from the answer form, then the source question's Custom Values options. */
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
