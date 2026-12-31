import catalog from './entity-management.catalog.json';

const LIBRARY_QUESTION_COUNT = 5000;
const ENTITY_STARTER_QUESTIONS = catalog.questions as Array<{ question_id: string }>;
const RISK_RESPONSE_CUSTOM_VALUES = 'Mitigate\nTransfer\nAvoid\nAccept';

export interface LibraryQuestionSeed {
  question_id: string;
  assessmentId: string;
  question_order: string;
  question_category: string;
  question_text: string;
  response_type: string;
  guidance: string;
  required_question: string;
  include_in_assessment: string;
  custom_values?: string;
}

const ASSESSMENT_IDS = ['RAS-OPS', 'RAS-IT', 'RAS-VENDOR', 'RAS-BCP', 'RAS-FRAUD', 'RAS-COMP'] as const;

const CATEGORIES = [
  'Governance',
  'Access',
  'Privacy',
  'Operations',
  'Technology',
  'Vendor',
  'Continuity',
  'Fraud',
  'Compliance',
  'People',
  'Finance',
  'Change',
  'Monitoring',
  'Incident',
  'Data',
  'Physical',
  'Cloud',
  'Identity',
  'Third party',
  'Reporting',
] as const;

const RESPONSE_TYPES = ['Yes or No', 'Rating 1 to 5', 'Text', 'Custom Values'] as const;

const PROMPTS: Record<(typeof CATEGORIES)[number], string> = {
  Governance: 'Is accountability for this activity assigned, approved, and reviewed',
  Access: 'Is access to this activity granted only to people who need it, and is that access reviewed',
  Privacy: 'Is personal data used for this activity limited to the stated purpose and protected',
  Operations: 'Does this activity run with a defined owner, procedure, and exception path',
  Technology: 'Are the systems that support this activity patched, backed up, and monitored',
  Vendor: 'Is the external party for this activity assessed, contracted, and monitored',
  Continuity: 'Can this activity be restored within the required time after a disruption',
  Fraud: 'Can one person initiate and conceal an improper transaction in this activity',
  Compliance: 'Is the obligation for this activity identified, met, and evidenced',
  People: 'Are the people who perform this activity trained, supervised, and able to raise concerns',
  Finance: 'Are amounts, approvals, and reconciliations for this activity complete and reviewed',
  Change: 'Is a change to this activity assessed, approved, tested, and recorded before release',
  Monitoring: 'Are exceptions and key indicators for this activity reviewed and acted on',
  Incident: 'Are incidents affecting this activity recorded, contained, and learned from',
  Data: 'Is the data used by this activity accurate, retained, and disposed of as required',
  Physical: 'Are the sites and equipment used by this activity protected and recoverable',
  Cloud: 'Are cloud services used by this activity configured, logged, and covered by an exit plan',
  Identity: 'Are identities used by this activity unique, authenticated, and removed when no longer needed',
  'Third party': 'Does a third party performing this activity meet the same control expectations',
  Reporting: 'Can management see the status, exceptions, and overdue actions for this activity',
};

/** Library questions after the starter assessment questions, up to LIBRARY_QUESTION_COUNT. */
export function extraLibraryQuestions(): LibraryQuestionSeed[] {
  const extra = Math.max(0, LIBRARY_QUESTION_COUNT - ENTITY_STARTER_QUESTIONS.length);
  const rows: LibraryQuestionSeed[] = [];
  for (let index = 0; index < extra; index += 1) {
    const category = CATEGORIES[index % CATEGORIES.length];
    const assessmentId = ASSESSMENT_IDS[index % ASSESSMENT_IDS.length];
    const response = RESPONSE_TYPES[index % RESPONSE_TYPES.length];
    const sequence = String(index + 1).padStart(4, '0');
    rows.push({
      question_id: `QL-${sequence}`,
      assessmentId,
      question_order: String(1000 + index),
      question_category: category,
      question_text: `${PROMPTS[category]}? Library question ${sequence}.`,
      response_type: response,
      guidance: `Answer for ${category.toLowerCase()}. Use evidence from the current period. A planned control that is not operating is not enough.`,
      required_question: 'Yes',
      include_in_assessment: 'No',
      ...(response === 'Custom Values' ? { custom_values: RISK_RESPONSE_CUSTOM_VALUES } : {}),
    });
  }
  return rows;
}
