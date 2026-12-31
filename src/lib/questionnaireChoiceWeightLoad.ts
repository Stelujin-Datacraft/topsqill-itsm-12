import { backend as supabase } from '@/services/api';
import { questionnaireChoiceWeights, questionnaireSourceQuestionId } from '@/lib/questionnaireDropdownFields';

/** Score weights from the answer form, then the source question's Custom Values options. */
export async function loadQuestionnaireChoiceWeights(formId: string, row: Record<string, unknown>): Promise<Record<string, number>> {
  const { data: answerFields } = await supabase.from('form_fields').select('id, options, custom_config').eq('form_id', formId);
  const sourceId = questionnaireSourceQuestionId(answerFields || [], row);
  let questionFields: Array<{ options?: unknown; custom_config?: unknown }> = [];
  if (sourceId) {
    const { data: question } = await supabase.from('form_submissions').select('form_id').eq('id', sourceId).maybeSingle();
    if (question?.form_id) {
      const loaded = await supabase.from('form_fields').select('options, custom_config').eq('form_id', question.form_id);
      questionFields = loaded.data || [];
    }
  }
  return questionnaireChoiceWeights(answerFields || [], questionFields);
}
