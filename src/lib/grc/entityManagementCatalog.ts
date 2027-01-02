import {
  ASSESSMENT_APPROACH_OPTIONS,
  QUESTION_REQUIRED_OPTIONS,
  QUESTION_RESPONSE_OPTIONS,
} from '@/lib/grc/riskAssessmentStarters';

/**
 * Entity Management is the first GRC solution. Forms, links, calculations,
 * workflows, roles, and reports are starter configuration. An administrator
 * can change any of them later in Form Builder, Workflows, SQL Builder,
 * Roles and Access, and Reports.
 */

export const ENTITY_SOLUTION_NAME = 'Entity Management';
export const ENTITY_SOLUTION_REFERENCE = 'grc.entity-management';

export const ASSESSMENT_PACK_REFERENCE_ID = 'grc.entity-assessment-pack';
export const ENTITY_CLASS_REFERENCE_ID = 'grc.entity-type';
export const ENTITY_GROUP_REFERENCE_ID = 'grc.entity-group';
export const RISK_ASSESSMENT_REFERENCE_ID = 'grc.risk-assessment';
export const RISK_ASSESSMENT_QUESTION_REFERENCE_ID = 'grc.risk-assessment-question';
export const ENTITY_QUESTIONNAIRE_REFERENCE_ID = 'grc.entity-questionnaire';
export const QUESTIONNAIRE_ANSWER_REFERENCE_ID = 'grc.questionnaire-answer';
export const ENTITY_TIER_REFERENCE_ID = 'grc.entity-tier';
export const ENTITY_FILTER_REFERENCE_ID = 'grc.entity-filter';
export const ENTITY_REFERENCE_ID = 'grc.entity';
export const ENTITY_RELATIONSHIP_REFERENCE_ID = 'grc.entity-relationship';
export const ENTITY_SCOPE_REFERENCE_ID = 'grc.entity-scope-assignment';
/** @deprecated Use ENTITY_GROUP_REFERENCE_ID. Kept so older imports still resolve. */
export const ENTITY_TYPE_REFERENCE_ID = ENTITY_GROUP_REFERENCE_ID;
export const ENTITY_GROUP_PREVIOUS_NAME = 'Entity Type';

export const ENTITY_MANAGEMENT_REFERENCE_IDS = [
  ENTITY_GROUP_REFERENCE_ID,
  RISK_ASSESSMENT_REFERENCE_ID,
  RISK_ASSESSMENT_QUESTION_REFERENCE_ID,
  ENTITY_QUESTIONNAIRE_REFERENCE_ID,
  QUESTIONNAIRE_ANSWER_REFERENCE_ID,
  ENTITY_REFERENCE_ID,
] as const;

/** Starter forms removed because entity scoping does not use them. */
export const RETIRED_ENTITY_FORMS = [
  {
    referenceId: ASSESSMENT_PACK_REFERENCE_ID,
    name: 'Assessment Pack',
    workflowReferenceIds: ['grc.entity.agent.pack-submitted', 'grc.entity.agent.pack-review-due'],
  },
  {
    referenceId: ENTITY_SCOPE_REFERENCE_ID,
    name: 'Scope Assignment',
    workflowReferenceIds: ['grc.entity.agent.scope'],
  },
  {
    referenceId: ENTITY_FILTER_REFERENCE_ID,
    name: 'Entity Filter',
    workflowReferenceIds: ['grc.entity.agent.filter-submitted', 'grc.entity.agent.filter-review-due'],
  },
  {
    referenceId: ENTITY_RELATIONSHIP_REFERENCE_ID,
    name: 'Entity Relationship',
    workflowReferenceIds: ['grc.entity.agent.relationship'],
  },
  {
    referenceId: ENTITY_CLASS_REFERENCE_ID,
    name: 'Entity Class',
    previousNames: ['Entity Type'],
    workflowReferenceIds: ['grc.entity.agent.type-submitted', 'grc.entity.agent.type-review-due'],
  },
  {
    referenceId: ENTITY_TIER_REFERENCE_ID,
    name: 'Entity Tier',
    workflowReferenceIds: ['grc.entity.agent.tier-submitted', 'grc.entity.agent.tier-review-due'],
  },
] as const;

export const RETIRED_ENTITY_FIELDS = [
  { formReferenceId: ENTITY_CLASS_REFERENCE_ID, key: 'assessment_packs', label: 'Assessment Packs' },
  { formReferenceId: ENTITY_GROUP_REFERENCE_ID, key: 'assessment_packs', label: 'Assessment Packs' },
  { formReferenceId: ENTITY_REFERENCE_ID, key: 'scope_assignments', label: 'Scope Assignments' },
  { formReferenceId: ENTITY_REFERENCE_ID, key: 'parent_relationships', label: 'Upstream Relationships' },
  { formReferenceId: ENTITY_REFERENCE_ID, key: 'parent_relationships', label: 'Parent Relationships' },
  { formReferenceId: ENTITY_GROUP_REFERENCE_ID, key: 'source_form', label: 'Source Form' },
  { formReferenceId: ENTITY_GROUP_REFERENCE_ID, key: 'filter_field', label: 'Filter Field' },
  { formReferenceId: ENTITY_GROUP_REFERENCE_ID, key: 'filter_operator', label: 'Filter Operator' },
  { formReferenceId: ENTITY_GROUP_REFERENCE_ID, key: 'filter_value', label: 'Filter Value' },
  { formReferenceId: ENTITY_GROUP_REFERENCE_ID, key: 'filter_active', label: 'Filter Active' },
  { formReferenceId: ENTITY_GROUP_REFERENCE_ID, key: 'entity_types', label: 'Entity Classes' },
  { formReferenceId: ENTITY_GROUP_REFERENCE_ID, key: 'entity_types', label: 'Entity Types' },
  { formReferenceId: ENTITY_REFERENCE_ID, key: 'entity_types', label: 'Entity Classes' },
  { formReferenceId: ENTITY_REFERENCE_ID, key: 'entity_types', label: 'Entity Types' },
  { formReferenceId: ENTITY_REFERENCE_ID, key: 'entity_tier', label: 'Entity Tier' },
  { formReferenceId: ENTITY_REFERENCE_ID, key: 'linked_asset', label: 'Linked Asset' },
] as const;

export const ENTITY_LIFECYCLE_OPTIONS = ['Draft', 'Active', 'Under Review', 'Suspended', 'Retired'] as const;
export const QUESTIONNAIRE_LIFECYCLE_OPTIONS = ['Assigned', 'In Progress', 'Under Review', 'Completed'] as const;
export const QUESTIONNAIRE_TEMPLATE_REFERENCE_IDS = [
  'grc.risk-assessment',
  'grc.risk-assessment-question',
  'grc.questionnaire-answer',
] as const;
/** Generated assessment instances (one record per entity and Risk Assessment). Shown under Assessments in the sidebar index. */
export const GENERATED_ASSESSMENT_FORM_REFERENCE_IDS = [
  ENTITY_QUESTIONNAIRE_REFERENCE_ID,
] as const;
export const LIBRARY_QUESTION_COUNT = 5000;
export const INCLUDE_IN_ASSESSMENT_OPTIONS = ['Yes', 'No'] as const;
export const ANSWER_ROLE_OPTIONS = ['Template', 'Assessment'] as const;
/** Packaged forms outside Entity Management. Removed so the project keeps one solution. */
export const OTHER_PACKAGED_FORMS = [
  { referenceId: 'grc.standard-library', name: 'Regulatory Standard Library', workflowReferenceIds: [] as string[] },
  { referenceId: 'grc.clause-register', name: 'Regulatory Clause Register', workflowReferenceIds: [] as string[] },
  { referenceId: 'grc.requirement-register', name: 'Regulatory Requirement Register', workflowReferenceIds: [] as string[] },
  { referenceId: 'grc.control-objective-register', name: 'Control Objective Register', workflowReferenceIds: [] as string[] },
  { referenceId: 'grc.asset-type-register', name: 'Asset Type Register', workflowReferenceIds: [] as string[] },
  { referenceId: 'grc.asset-register', name: 'Asset Register', workflowReferenceIds: ['grc.entity.agent.critical-asset-submit', 'grc.entity.agent.critical-asset-daily'] },
  { referenceId: 'grc.asset-assessment-questionnaire', name: 'Asset Assessment Questionnaire', workflowReferenceIds: [] as string[] },
] as const;
export const ENTITY_CRITICALITY_OPTIONS = ['Low', 'Medium', 'High', 'Critical'] as const;
export const REVIEW_STANDING_OPTIONS = ['On Track', 'Due Soon', 'Overdue', 'No Review Date'] as const;
export const YES_NO_OPTIONS = ['Yes', 'No'] as const;
export const PREVIOUS_ROLLUP_METHOD_OPTIONS = ['Highest', 'Average', 'Weighted'] as const;
export const ROLLUP_METHOD_OPTIONS = ['Highest', 'Average', 'Weighted', 'Lowest', 'Sum'] as const;
export const SOURCE_FORM_OPTIONS = ['Asset Register', 'Entity', 'None'] as const;
export { ASSESSMENT_APPROACH_OPTIONS, QUESTION_RESPONSE_OPTIONS, PREVIOUS_QUESTION_RESPONSE_OPTIONS, QUESTION_REQUIRED_OPTIONS } from '@/lib/grc/riskAssessmentStarters';
export const CUSTOM_SELECTION_OPTIONS = ['One choice', 'Multiple choices'] as const;
export const ANSWER_RATING_OPTIONS = ['1', '2', '3', '4', '5'] as const;
/** Starter Custom Values and Custom Value Answer options. Label is the choice. Value is the numeric weight. */
export const CUSTOM_VALUE_POINTS = [['Mitigate', 1], ['Transfer', 1], ['Avoid', 1], ['Accept', 1]] as const;
export const CUSTOM_VALUE_ANSWER_POINTS = CUSTOM_VALUE_POINTS;
export const PREVIOUS_ENTITY_PAGE_NAMES: Record<string, string> = {
  'Group Identification': 'Type Identification',
  'Roll-up': 'Assessment and Roll-up',
  Entities: 'Filter',
  Assessments: 'Questionnaires',
  Assessment: 'Questionnaire',
};
export const REVIEW_FREQUENCY_OPTIONS = ['Monthly', 'Quarterly', 'Semi-Annual', 'Annual'] as const;

function entityListFields(entitiesTooltip: string): EntityFieldSpec[] {
  return [
    { key: 'matching_entities', label: 'Entities', type: 'child-cross-reference', required: false, page: 'Entities', tooltip: entitiesTooltip, previousTooltip: entitiesTooltip.replace(' Use the filter on this cross-reference to narrow the list.', '') },
  ];
}

export type EntityFieldType =
  | 'text'
  | 'textarea'
  | 'select'
  | 'multi-select'
  | 'date'
  | 'number'
  | 'file'
  | 'cross-reference'
  | 'child-cross-reference'
  | 'user-picker'
  | 'group-picker'
  | 'query-field';

export interface EntityFieldSpec {
  key: string;
  label: string;
  type: EntityFieldType;
  required: boolean;
  page: string;
  options?: readonly string[];
  /** Dropdown options whose Label is the choice and whose Value is the numeric weight. */
  optionPoints?: ReadonlyArray<readonly [string, number]>;
  defaultValue?: string;
  placeholder?: string;
  tooltip?: string;
  validation?: { unique?: boolean; trim?: boolean; min?: number; message?: string };
  enabled?: boolean;
  visible?: boolean;
  lifecycle?: boolean;
  /** Starter read-only setting. Provision applies it only when the field has not been given a read-only value. */
  readOnly?: boolean;
  /** Starter label from the previous Entity Management release. Provision renames only this label. */
  previousLabel?: string;
  /** Starter tooltip from the previous Entity Management release. Provision updates only this tooltip. */
  previousTooltip?: string;
  /** Only an administrator sees this field. The owner questionnaire hides it. */
  adminOnly?: boolean;
  /** Starter field type from the previous Entity Management release. Provision changes only this type. */
  previousType?: EntityFieldType;
}

export interface EntityFormSpec {
  referenceId: string;
  name: string;
  description: string;
  submissionPrefix: string;
  pages: readonly string[];
  fields: readonly EntityFieldSpec[];
  previousName?: string;
  previousDescription?: string;
}

export interface EntityCrossLink {
  sourceReferenceId: string;
  libraryKey: string;
  targetReferenceId: string;
  targetFormName: string;
  displayKeys: readonly string[];
}

export interface EntityChildLink {
  formReferenceId: string;
  libraryKey: string;
  parentReferenceId: string;
  parentLibraryKey: string;
  displayKeys: readonly string[];
  aiSummary?: boolean;
  aiAutofill?: boolean;
  hideRecordActions?: boolean;
  responseEditor?: {
    questionKey: string;
    responseTypeKey: string;
    answerKeys: Readonly<Record<string, string>>;
    notesKey?: string;
    guidanceKey?: string;
    customValuesKey?: string;
    customSelectionKey?: string;
    evidenceKey?: string;
    ratingChoicesKey?: string;
    questionWeightKey?: string;
    answerCompleteKey?: string;
    answerScoreKey?: string;
    weightedScoreKey?: string;
    requiredQuestionKey?: string;
  };
}

export interface EntityCalculation {
  formReferenceId: string;
  key: string;
  label: string;
  outputKey: string;
  executeOn: 'load' | 'field-change' | 'linked-change';
  watchKey?: string;
  dailyRefresh?: boolean;
  query: string;
  /** Earlier starter SQL. Provision replaces it only while the saved query is still this text. */
  previousQuery?: string;
  tooltip: string;
  /** Starter calculation label from the previous release. Provision renames only this label. */
  previousLabel?: string;
}

function reviewFields(page: string): EntityFieldSpec[] {
  return [
    { key: 'days_until_review', label: 'Days Until Review', type: 'number', required: false, page, enabled: false },
    { key: 'review_standing', label: 'Review Standing', type: 'select', required: false, page, options: REVIEW_STANDING_OPTIONS, enabled: false },
  ];
}

function reviewCalculations(formReferenceId: string): EntityCalculation[] {
  return [
    {
      formReferenceId,
      key: 'calc_days_until_review',
      label: 'Days Until Review',
      outputKey: 'days_until_review',
      executeOn: 'load',
      dailyRefresh: true,
      query: [
        'UPDATE FORM "{{form}}"',
        `SET FIELD("{{field:days_until_review}}") = DATEDIFF(${field('next_review_date')}, TODAY())`,
        'WHERE submission_id = @submission_id',
      ].join('\n'),
      tooltip: 'Days from today until Next Review Date. Recalculated each day.',
    },
    {
      formReferenceId,
      key: 'calc_review_standing',
      label: 'Review Standing Calculation',
      outputKey: 'review_standing',
      executeOn: 'load',
      dailyRefresh: true,
      query: [
        'UPDATE FORM "{{form}}"',
        `SET FIELD("{{field:review_standing}}") = CASE WHEN ${field('next_review_date')} IS NULL THEN 'No Review Date' WHEN ${field('days_until_review')} < 0 THEN 'Overdue' WHEN ${field('days_until_review')} <= 30 THEN 'Due Soon' ELSE 'On Track' END`,
        'WHERE submission_id = @submission_id',
      ].join('\n'),
      tooltip: 'Sets Review Standing from Days Until Review.',
    },
  ];
}

const uniqueText = { unique: true, trim: true };

function lifecycle(page: string): EntityFieldSpec {
  return {
    key: 'lifecycle_status',
    label: 'Lifecycle Status',
    type: 'select',
    required: true,
    page,
    options: ENTITY_LIFECYCLE_OPTIONS,
    defaultValue: 'Draft',
    lifecycle: true,
    tooltip: 'Lifecycle Status uses the dropdown lifecycle option. An administrator can change the stages, comments, and warnings in Form Builder.',
  };
}

function questionnaireLifecycle(page: string): EntityFieldSpec {
  return {
    key: 'lifecycle_status',
    label: 'Lifecycle Status',
    type: 'select',
    required: true,
    page,
    options: QUESTIONNAIRE_LIFECYCLE_OPTIONS,
    defaultValue: 'Assigned',
    lifecycle: true,
    tooltip: 'Assigned, In Progress, Under Review, and Completed. An administrator can change these stages and the workflows later.',
  };
}

export const ENTITY_MANAGEMENT_FORMS: readonly EntityFormSpec[] = [
  {
    referenceId: ENTITY_GROUP_REFERENCE_ID,
    name: 'Entity Group',
    previousName: 'Entity Type',
    description: 'A grouping of similar entities, such as Departments. The Entities list shows every entity that selected this group. Roll-up uses the group method, and the starter SQL uses Highest.',
    previousDescription: 'A grouping of similar entities, such as Departments, and a roll-up method. The Entities cross-reference lists entities in this group. Use the filter on that cross-reference to narrow the list.',
    submissionPrefix: 'EGR',
    pages: ['Group Identification', 'Roll-up', 'Entities', 'Lifecycle and Governance'],
    fields: [
      { key: 'entity_group_id', label: 'Entity Group ID', type: 'text', required: true, page: 'Group Identification', validation: uniqueText, placeholder: 'Stable entity group identifier', previousLabel: 'Entity Type ID' },
      { key: 'entity_group_name', label: 'Entity Group Name', type: 'text', required: true, page: 'Group Identification', validation: { trim: true }, previousLabel: 'Entity Type Name' },
      { key: 'description', label: 'Description', type: 'textarea', required: true, page: 'Group Identification' },
      { key: 'rollup_method', label: 'Roll-up Method', type: 'select', required: true, page: 'Roll-up', options: ROLLUP_METHOD_OPTIONS, defaultValue: 'Highest', tooltip: 'Highest, Average, Weighted, Lowest, or Sum. The starter SQL uses Highest. An administrator can change the SQL.' },
      { key: 'group_guidance', label: 'Group Guidance', type: 'textarea', required: false, page: 'Roll-up', previousLabel: 'Type Guidance' },
      ...entityListFields('Entities whose Entity Groups include this group. The list updates when an entity selects this group. Use the filter on this cross-reference to narrow the list.'),
      lifecycle('Lifecycle and Governance'),
      { key: 'group_owner', label: 'Group Owner', type: 'user-picker', required: true, page: 'Lifecycle and Governance', previousLabel: 'Type Owner' },
      { key: 'owning_team', label: 'Owning Team', type: 'group-picker', required: false, page: 'Lifecycle and Governance' },
      { key: 'next_review_date', label: 'Next Review Date', type: 'date', required: false, page: 'Lifecycle and Governance' },
      ...reviewFields('Lifecycle and Governance'),
      { key: 'governance_notes', label: 'Governance Notes', type: 'textarea', required: false, page: 'Lifecycle and Governance' },
    ],
  },
  {
    referenceId: ENTITY_REFERENCE_ID,
    name: 'Entity',
    description: 'The scope for GRC records. An entity can be a company, department, business unit, process, location, application, asset, or vendor. Select Entity Groups and Risk Assessments separately. Select the upstream entity on the child. The parent then lists that child automatically.',
    previousDescription: 'The scope for GRC records. An entity can be a company, department, business unit, process, location, application, asset, or vendor. An asset can also be an entity. Select the upstream entity on the child. The parent then lists that child automatically.',
    submissionPrefix: 'ENT',
    pages: ['Entity Identification', 'Classification and Ownership', 'Assessments', 'Score and Review', 'Lifecycle and Evidence'],
    fields: [
      { key: 'entity_id', label: 'Entity ID', type: 'text', required: true, page: 'Entity Identification', validation: uniqueText, placeholder: 'Stable entity identifier' },
      { key: 'entity_name', label: 'Entity Name', type: 'text', required: true, page: 'Entity Identification', validation: { trim: true } },
      { key: 'description', label: 'Description', type: 'textarea', required: true, page: 'Entity Identification' },
      { key: 'entity_groups', label: 'Entity Groups', type: 'cross-reference', required: true, page: 'Classification and Ownership', previousLabel: 'Entity Types', tooltip: 'Select every group that applies. An entity can belong to more than one group.', previousTooltip: 'Select every type that applies.' },
      { key: 'risk_assessments', label: 'Risk Assessment', type: 'cross-reference', required: true, page: 'Classification and Ownership', tooltip: 'Select every methodology that applies, such as Operational Risk Assessment or IT Risk Assessment. This is separate from Entity Group. Each selected assessment gets its own assessment record.' },
      { key: 'entity_record', label: 'Entity Record', type: 'cross-reference', required: false, page: 'Assessments', visible: false, readOnly: true, tooltip: 'This entity. Assessment generation uses it so each assessment links back to this entity. An administrator can change the workflow later.' },
      { key: 'questionnaires', label: 'Assessments', type: 'child-cross-reference', required: false, page: 'Assessments', readOnly: true, previousLabel: 'Questionnaires', tooltip: 'Assessments generated for this entity, one for each selected Risk Assessment. The entity owner answers the questions on those assessments.' },
      { key: 'refers_to_existing_record', label: 'Refers to Existing Record', type: 'select', required: false, page: 'Classification and Ownership', options: YES_NO_OPTIONS, defaultValue: 'No' },
      { key: 'source_form', label: 'Source Form', type: 'select', required: false, page: 'Classification and Ownership', options: SOURCE_FORM_OPTIONS, defaultValue: 'None' },
      { key: 'source_record_id', label: 'Source Record ID', type: 'text', required: false, page: 'Classification and Ownership', placeholder: 'Source record identifier', tooltip: 'Identifier of the existing record this entity refers to. Generation does not write back to that record.' },
      { key: 'entity_owner', label: 'Entity Owner', type: 'user-picker', required: true, page: 'Classification and Ownership' },
      { key: 'entity_reviewer', label: 'Entity Reviewer', type: 'user-picker', required: false, page: 'Classification and Ownership' },
      { key: 'owning_team', label: 'Owning Team', type: 'group-picker', required: false, page: 'Classification and Ownership' },
      { key: 'criticality', label: 'Criticality', type: 'select', required: true, page: 'Classification and Ownership', options: ENTITY_CRITICALITY_OPTIONS, defaultValue: 'Medium' },
      { key: 'parent_entity', label: 'Upstream Entity', type: 'cross-reference', required: false, page: 'Classification and Ownership', previousLabel: 'Parent Entity', tooltip: 'Select the upstream entity. This entity then appears on that parent as a downstream entity.', previousTooltip: 'The upstream entity in the hierarchy.' },
      { key: 'child_relationships', label: 'Downstream Entities', type: 'child-cross-reference', required: false, page: 'Classification and Ownership', readOnly: true, previousLabel: 'Downstream Relationships', tooltip: 'Entities whose Upstream Entity is this entity. The list updates when a child selects this entity as its parent.', previousTooltip: 'Relationships where this entity is the upstream entity. The list is maintained by the Upstream Entity field on Entity Relationship.' },
      { key: 'entity_score', label: 'Entity Score', type: 'number', required: false, page: 'Score and Review', enabled: false, tooltip: 'Calculated from Criticality by a SQL query field. Low 25, Medium 50, High 75, Critical 100.' },
      { key: 'child_relationship_count', label: 'Downstream Entity Count', type: 'number', required: false, page: 'Score and Review', enabled: false, previousLabel: 'Child Relationship Count' },
      { key: 'rollup_relationship_count', label: 'Roll-up Entity Count', type: 'number', required: false, page: 'Score and Review', enabled: false, previousLabel: 'Roll-up Relationship Count' },
      { key: 'rolled_up_score', label: 'Rolled-up Score', type: 'number', required: false, page: 'Score and Review', enabled: false, tooltip: 'Highest hierarchy score from downstream entities, including a child that already rolled risk up from below. An administrator can change the SQL.', previousTooltip: 'Highest score from child relationships marked Rolls up, including a child that already rolled risk up from below. An administrator can change the SQL.' },
      { key: 'hierarchy_score', label: 'Hierarchy Score', type: 'number', required: false, page: 'Score and Review', enabled: false, tooltip: 'The higher of Entity Score and Rolled-up Score. Upstream entities roll this value up.' },
      ...reviewFields('Score and Review'),
      { key: 'next_review_date', label: 'Next Review Date', type: 'date', required: false, page: 'Score and Review' },
      { key: 'review_frequency', label: 'Review Frequency', type: 'select', required: false, page: 'Score and Review', options: REVIEW_FREQUENCY_OPTIONS, defaultValue: 'Annual' },
      lifecycle('Lifecycle and Evidence'),
      { key: 'effective_date', label: 'Effective Date', type: 'date', required: false, page: 'Lifecycle and Evidence' },
      { key: 'retirement_date', label: 'Retirement Date', type: 'date', required: false, page: 'Lifecycle and Evidence' },
      { key: 'entity_evidence', label: 'Entity Evidence', type: 'file', required: false, page: 'Lifecycle and Evidence', tooltip: 'Evidence that supports this entity record.' },
      { key: 'lifecycle_comment', label: 'Lifecycle Comment', type: 'textarea', required: false, page: 'Lifecycle and Evidence' },
    ],
  },
  {
    referenceId: RISK_ASSESSMENT_REFERENCE_ID,
    name: 'Risk Assessment',
    description: 'A risk assessment with its own methodology and questions, such as Operational Risk Assessment or IT Risk Assessment. Entities select the assessments that apply. An administrator can add another assessment later.',
    previousDescription: 'A risk assessment methodology, such as Operational Risk Assessment or IT Risk Assessment. Entities select the methodologies that apply. An administrator can add another methodology later.',
    submissionPrefix: 'RAS',
    pages: ['Identification', 'Methodology', 'Questions', 'Entities', 'Lifecycle and Governance'],
    fields: [
      { key: 'risk_assessment_id', label: 'Risk Assessment ID', type: 'text', required: true, page: 'Identification', validation: uniqueText, placeholder: 'Stable risk assessment identifier' },
      { key: 'risk_assessment_name', label: 'Risk Assessment Name', type: 'text', required: true, page: 'Identification', validation: { trim: true } },
      { key: 'description', label: 'Description', type: 'textarea', required: true, page: 'Identification' },
      { key: 'methodology_standard', label: 'Methodology Standard', type: 'text', required: true, page: 'Methodology', tooltip: 'The standard or approach this assessment follows. Each assessment can use a different methodology.' },
      { key: 'assessment_approach', label: 'Assessment Approach', type: 'select', required: true, page: 'Methodology', options: ASSESSMENT_APPROACH_OPTIONS, defaultValue: 'Semi-quantitative' },
      { key: 'scoring_method', label: 'Scoring Method', type: 'textarea', required: true, page: 'Methodology' },
      { key: 'likelihood_scale', label: 'Likelihood Scale', type: 'textarea', required: true, page: 'Methodology' },
      { key: 'impact_scale', label: 'Impact Scale', type: 'textarea', required: true, page: 'Methodology' },
      { key: 'rating_scale', label: 'Rating Scale', type: 'textarea', required: true, page: 'Methodology' },
      { key: 'methodology_notes', label: 'Methodology Notes', type: 'textarea', required: false, page: 'Methodology' },
      { key: 'assessment_questions', label: 'Questions', type: 'child-cross-reference', required: false, page: 'Questions', tooltip: 'Questions for this assessment. Each assessment keeps its own question set.' },
      { key: 'matching_entities', label: 'Entities', type: 'child-cross-reference', required: false, page: 'Entities', tooltip: 'Entities whose Risk Assessment includes this assessment. The list updates when an entity selects this assessment.', previousTooltip: 'Entities whose Risk Assessment includes this methodology. The list updates when an entity selects this methodology.' },
      lifecycle('Lifecycle and Governance'),
      { key: 'assessment_owner', label: 'Assessment Owner', type: 'user-picker', required: true, page: 'Lifecycle and Governance' },
      { key: 'owning_team', label: 'Owning Team', type: 'group-picker', required: false, page: 'Lifecycle and Governance' },
      { key: 'next_review_date', label: 'Next Review Date', type: 'date', required: false, page: 'Lifecycle and Governance' },
      ...reviewFields('Lifecycle and Governance'),
      { key: 'governance_notes', label: 'Governance Notes', type: 'textarea', required: false, page: 'Lifecycle and Governance' },
    ],
  },
  {
    referenceId: RISK_ASSESSMENT_QUESTION_REFERENCE_ID,
    name: 'Question Library',
    previousName: 'Risk Assessment Question',
    description: 'One question in the Question Library. Each question links to its Answer Library record. A Risk Assessment uses the questions marked for that assessment. An administrator can change the question text, response type, and guidance later.',
    previousDescription: 'One question in a Risk Assessment. Each assessment has its own questions. An administrator can change the question text, response type, and guidance later.',
    submissionPrefix: 'RAQ',
    pages: ['Question', 'Answers', 'Lifecycle'],
    fields: [
      { key: 'question_id', label: 'Question ID', type: 'text', required: true, page: 'Question', validation: uniqueText, placeholder: 'Stable question identifier' },
      { key: 'risk_assessment', label: 'Risk Assessment', type: 'cross-reference', required: true, page: 'Question', tooltip: 'The assessment this question belongs to.' },
      { key: 'question_order', label: 'Question Order', type: 'number', required: true, page: 'Question' },
      { key: 'question_category', label: 'Question Category', type: 'text', required: true, page: 'Question' },
      { key: 'question_text', label: 'Question', type: 'text', required: true, page: 'Question' },
      { key: 'response_type', label: 'Response Type', type: 'select', required: true, page: 'Question', options: QUESTION_RESPONSE_OPTIONS, defaultValue: 'Text' },
      { key: 'custom_values', label: 'Custom Values', type: 'multi-select', previousType: 'textarea', required: false, page: 'Question', optionPoints: CUSTOM_VALUE_POINTS, placeholder: 'Select choices', tooltip: 'Used when Response Type is Custom Values. Select the allowed choices. The Label is the choice. The Value is the number used in the score. An administrator can add or remove choices in Form Builder.', previousTooltip: 'Used when Response Type is Custom Values. Select the allowed choices. The questionnaire shows these choices as a dropdown. An administrator can add or remove choices in Form Builder.' },
      { key: 'value_weights', label: 'Value Weights', type: 'textarea', required: false, page: 'Question', readOnly: true, tooltip: 'Shows the weight of each choice for this response type. The weight is the option Value. Custom Values uses Custom Values, Rating uses Rating Answer, and Yes or No uses Yes or No Answer. To change a weight, edit that Value in Form Builder.', previousTooltip: 'Shows the weight of each Custom Values choice. The weight is the option Value. To change a weight, edit that Value on Custom Values in Form Builder.' },
      { key: 'custom_selection', label: 'Custom Selection', type: 'select', required: false, page: 'Question', options: CUSTOM_SELECTION_OPTIONS, defaultValue: 'One choice', tooltip: 'Used when Response Type is Custom Values. One choice lets the user select one value. Multiple choices lets the user select more than one.' },
      { key: 'rating_choices', label: 'Rating Choices', type: 'textarea', previousType: 'multi-select', required: false, page: 'Question', readOnly: true, tooltip: 'Filled from the assessment likelihood or impact scale. This text shows those choices. Rating Answer uses them as a dropdown.', previousTooltip: 'Filled from the assessment likelihood or impact scale. These choices are shown as a dropdown.' },
      { key: 'question_weight', label: 'Question Weight', type: 'number', required: false, page: 'Question', defaultValue: '1', readOnly: true, adminOnly: true, tooltip: 'Field Weightage of the field for this response type. Custom Values uses Custom Values, Rating uses Rating Choices, Yes or No uses Yes or No Answer, and Text uses Text Answer. Change it in Form Builder. Weighted Score is this number multiplied by the answer weight. Only an administrator sees this field.', previousTooltip: 'Custom Values Field Weightage. Change it on Custom Values in Form Builder. Weighted Score is this number multiplied by the answer weight. Only an administrator sees this field.' },
      { key: 'guidance', label: 'Guidance', type: 'textarea', required: false, page: 'Question' },
      { key: 'required_question', label: 'Required', type: 'select', required: true, page: 'Question', options: QUESTION_REQUIRED_OPTIONS, defaultValue: 'Yes', tooltip: 'Starting value copied onto each new assessment. Yes means that assessment cannot be submitted until this question has an answer. An administrator can change Required on that assessment answer without changing this question or other assessments.', previousTooltip: 'Starting value copied onto each new questionnaire. Yes means that questionnaire cannot be submitted until this question has an answer. An administrator can change Required on that questionnaire answer without changing this question or other questionnaires.' },
      { key: 'include_in_assessment', label: 'Use in Generated Assessment', type: 'select', required: true, page: 'Question', options: INCLUDE_IN_ASSESSMENT_OPTIONS, defaultValue: 'Yes', tooltip: 'Yes copies this question onto a generated assessment for the linked Risk Assessment. No keeps the question in the library only.' },
      { key: 'library_answer', label: 'Answer Library', type: 'cross-reference', required: false, page: 'Answers', tooltip: 'The template Answer Library record for this question (Answer Role = Template). Assessment copies are linked on each generated assessment, not listed here.' },
      { key: 'questionnaire_answers', label: 'Answers', type: 'child-cross-reference', required: false, page: 'Answers', visible: false, readOnly: true, tooltip: 'Hidden reverse link: all Answer Library rows whose Question Library field points here. Shown to users via Answer Library above; kept for relationship wiring and reporting.' },
      lifecycle('Lifecycle'),
    ],
  },
  {
    referenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID,
    name: 'Assessment',
    previousName: 'Entity Questionnaire',
    description: 'An assessment generated for one entity and one Risk Assessment. Questions come from the Question Library. The entity owner answers them. Answers are saved on Answer Library records for this assessment. The shared question is not changed.',
    previousDescription: 'A questionnaire generated for one entity and one Risk Assessment. Questions are copied from that assessment. The entity owner answers them. Answers are not written on the shared Risk Assessment Question.',
    submissionPrefix: 'EQR',
    pages: ['Assessment', 'Lifecycle'],
    fields: [
      { key: 'questionnaire_name', label: 'Assessment Name', type: 'text', required: true, page: 'Assessment', validation: { trim: true }, previousLabel: 'Questionnaire Name' },
      { key: 'entity', label: 'Entity', type: 'cross-reference', required: true, page: 'Assessment', tooltip: 'The entity this assessment was generated for.' },
      { key: 'risk_assessment', label: 'Risk Assessment', type: 'cross-reference', required: true, page: 'Assessment', visible: false, adminOnly: true, tooltip: 'The methodology whose questions were copied onto this assessment.' },
      { key: 'questionnaire_owner', label: 'Assessment Owner', type: 'user-picker', required: false, page: 'Assessment', previousLabel: 'Questionnaire Owner', tooltip: 'Copied from the Entity Owner. This person answers the questions.' },
      { key: 'questionnaire_reviewer', label: 'Assessment Reviewer', type: 'user-picker', required: false, page: 'Assessment', previousLabel: 'Questionnaire Reviewer', tooltip: 'The person who reviews the assessment after the owner sends it for review.' },
      { key: 'questionnaire_record', label: 'Assessment Record', type: 'cross-reference', required: false, page: 'Assessment', visible: false, readOnly: true, adminOnly: true, previousLabel: 'Questionnaire Record', tooltip: 'This assessment. Answer generation uses it so each answer links back to this assessment.' },
      { key: 'questions', label: 'Source Questions', previousLabel: 'Questions', type: 'cross-reference', required: false, page: 'Assessment', visible: false, readOnly: true, tooltip: 'Source questions used by the answer generation workflow.' },
      { key: 'questions_total', label: 'Questions', type: 'number', required: false, page: 'Assessment', enabled: false, tooltip: 'Number of questions on this assessment.' },
      { key: 'questions_answered', label: 'Answered', type: 'number', required: false, page: 'Assessment', enabled: false, tooltip: 'Questions whose answer is not empty. Calculated by SQL.' },
      { key: 'questions_remaining', label: 'Remaining', type: 'number', required: false, page: 'Assessment', enabled: false, tooltip: 'Questions whose answer is still empty. Calculated by SQL.' },
      { key: 'questionnaire_score', label: 'Score', type: 'number', required: false, page: 'Assessment', enabled: false, tooltip: 'Weighted score from the answered dropdown questions. An administrator can change the question weights and the SQL.' },
      { key: 'answers', label: 'Questions and Answers', previousLabel: 'Answers', type: 'child-cross-reference', required: false, page: 'Assessment', visible: false, readOnly: true, tooltip: 'Hidden link used by assessment counts. Each question category has its own page and cross-reference grid.', previousTooltip: 'Edit the answer, notes, and evidence beside each question. The response is saved on that question’s answer record.' },
      questionnaireLifecycle('Lifecycle'),
    ],
  },
  {
    referenceId: QUESTIONNAIRE_ANSWER_REFERENCE_ID,
    name: 'Answer Library',
    previousName: 'Questionnaire Answer',
    description: 'The answer for one Question Library question. A template answer stays linked to its question. An assessment answer also links to the generated assessment. The shared question is not changed.',
    previousDescription: 'The entity owner answer to one questionnaire question. The question text is copied from the Risk Assessment Question. The shared question is not changed.',
    submissionPrefix: 'QAN',
    pages: ['Question', 'Answer', 'Lifecycle'],
    fields: [
      { key: 'answer_role', label: 'Answer Role', type: 'select', required: true, page: 'Question', options: ANSWER_ROLE_OPTIONS, defaultValue: 'Assessment', tooltip: 'Template is the library answer linked to the question. Assessment is the answer on one generated assessment.' },
      { key: 'questionnaire', label: 'Assessment', type: 'cross-reference', required: false, page: 'Question', previousLabel: 'Questionnaire', tooltip: 'The generated assessment this answer belongs to. A template answer leaves this empty.' },
      { key: 'source_question', label: 'Question Library', type: 'cross-reference', required: false, page: 'Question', previousLabel: 'Source Question', tooltip: 'The Question Library record this answer belongs to.' },
      { key: 'question_id', label: 'Question ID', type: 'text', required: false, page: 'Question', readOnly: true },
      { key: 'question_order', label: 'Question Order', type: 'number', required: false, page: 'Question', readOnly: true },
      { key: 'question_category', label: 'Question Category', type: 'text', required: false, page: 'Question', readOnly: true },
      { key: 'question_text', label: 'Question', type: 'textarea', required: true, page: 'Question', readOnly: true },
      { key: 'response_type', label: 'Response Type', type: 'select', required: false, page: 'Question', options: QUESTION_RESPONSE_OPTIONS, readOnly: true },
      { key: 'custom_values', label: 'Custom Values', type: 'multi-select', previousType: 'textarea', required: false, page: 'Question', optionPoints: CUSTOM_VALUE_POINTS, readOnly: true, tooltip: 'Copied from the question. The Label is the choice. The Value is the number used in the score.', previousTooltip: 'Copied from the question. These are the choices for a Custom Values response.' },
      { key: 'value_weights', label: 'Value Weights', type: 'textarea', required: false, page: 'Question', readOnly: true, tooltip: 'Copied from the question. Shows the weight of each choice for this response type. The weight is the option Value.', previousTooltip: 'Copied from the question. Shows the weight of each Custom Values choice. The weight is the option Value.' },
      { key: 'custom_selection', label: 'Custom Selection', type: 'select', required: false, page: 'Question', options: CUSTOM_SELECTION_OPTIONS, readOnly: true, tooltip: 'Copied from the question. One choice or Multiple choices.' },
      { key: 'rating_choices', label: 'Rating Choices', type: 'textarea', previousType: 'multi-select', required: false, page: 'Question', readOnly: true, tooltip: 'Copied from the assessment likelihood or impact scale. This text shows those choices. Rating Answer uses them as a dropdown.', previousTooltip: 'Copied from the assessment likelihood or impact scale. These choices are shown as a dropdown.' },
      { key: 'question_weight', label: 'Question Weight', type: 'number', required: false, page: 'Question', readOnly: true, adminOnly: true, tooltip: 'Copied from the question. This is the Field Weightage of the field for this response type. Change that Field Weightage in Form Builder. Only an administrator sees this field.', previousTooltip: 'Copied from the question. This is the Custom Values Field Weightage. Change it on Custom Values in Form Builder. Only an administrator sees this field.' },
      { key: 'guidance', label: 'Guidance', type: 'textarea', required: false, page: 'Question', readOnly: true },
      { key: 'required_question', label: 'Required', type: 'select', required: false, page: 'Question', options: QUESTION_REQUIRED_OPTIONS, adminOnly: true, tooltip: 'Copied from the question when this assessment is generated. Only an administrator sees this field. The person answering the assessment does not. An administrator can set Yes or No on this assessment answer. Yes means this question must be answered before submit.', previousTooltip: 'Copied from the question when this questionnaire is generated. Only an administrator sees this field. The person answering the questionnaire does not. An administrator can set Yes or No on this questionnaire answer. Yes means this question must be answered before submit.' },
      { key: 'answer_yes_no', label: 'Yes or No Answer', type: 'select', required: false, page: 'Answer', options: YES_NO_OPTIONS, optionPoints: [['Yes', 1], ['No', 0]], tooltip: 'Use this when Response Type is Yes or No. The Label is the choice. The Value is the number used in the score.', previousTooltip: 'Use this when Response Type is Yes or No.' },
      { key: 'answer_rating', label: 'Rating Answer', type: 'select', required: false, page: 'Answer', options: ANSWER_RATING_OPTIONS, optionPoints: [['1', 1], ['2', 2], ['3', 3], ['4', 4], ['5', 5]], tooltip: 'Use this when Response Type is Rating 1 to 5. The Label is the choice. The Value is the number used in the score.', previousTooltip: 'Use this when Response Type is Rating 1 to 5.' },
      { key: 'answer_text', label: 'Text Answer', type: 'textarea', required: false, page: 'Answer', tooltip: 'Use this when Response Type is Text, or to add detail to another answer.' },
      { key: 'answer_custom', label: 'Custom Value Answer', type: 'select', previousType: 'text', required: false, page: 'Answer', optionPoints: CUSTOM_VALUE_ANSWER_POINTS, tooltip: 'Use this when Response Type is Custom Values. The Label is the choice. The Value is the number used in the score. Multiple choices are stored one per line.', previousTooltip: 'Use this when Response Type is Custom Values. The Label is the choice. The Value is the weight from Value Weights. Multiple choices are stored one per line.' },
      { key: 'answer_notes', label: 'Notes', type: 'textarea', required: false, page: 'Answer' },
      { key: 'answer_evidence', label: 'Evidence', type: 'file', required: false, page: 'Answer', tooltip: 'Evidence for this answer. This is separate from the entity evidence file.' },
      { key: 'answer_complete', label: 'Answer Complete', type: 'select', required: false, page: 'Answer', options: QUESTION_REQUIRED_OPTIONS, readOnly: true, tooltip: 'Yes when the answer is not empty. SQL sets this from the answer fields.' },
      { key: 'answer_score', label: 'Answer Score', type: 'number', required: false, page: 'Answer', readOnly: true, adminOnly: true, tooltip: 'Weight of the selected answer. This is the option Value of the chosen label on the field for this response type.', previousTooltip: 'Weight of the selected answer. For Custom Values, this is the option Value of the chosen label.' },
      { key: 'weighted_score', label: 'Weighted Score', type: 'number', required: false, page: 'Answer', readOnly: true, adminOnly: true, tooltip: 'Question Weight multiplied by the Answer Score. Question Weight is the Field Weightage of the field for this response type. The Answer Score is the option Value of the chosen label.', previousTooltip: 'Question Weight multiplied by the Answer Score. Question Weight is the Field Weightage of the field for this response type. The Answer Score comes from the Custom Values option Value.' },
      lifecycle('Lifecycle'),
    ],
  },
];

export const ENTITY_CROSS_LINKS: readonly EntityCrossLink[] = [
  { sourceReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'entity_groups', targetReferenceId: ENTITY_GROUP_REFERENCE_ID, targetFormName: 'Entity Group', displayKeys: ['entity_group_id', 'entity_group_name'] },
  { sourceReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'risk_assessments', targetReferenceId: RISK_ASSESSMENT_REFERENCE_ID, targetFormName: 'Risk Assessment', displayKeys: ['risk_assessment_id', 'risk_assessment_name'] },
  { sourceReferenceId: RISK_ASSESSMENT_QUESTION_REFERENCE_ID, libraryKey: 'risk_assessment', targetReferenceId: RISK_ASSESSMENT_REFERENCE_ID, targetFormName: 'Risk Assessment', displayKeys: ['risk_assessment_id', 'risk_assessment_name'] },
  { sourceReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'parent_entity', targetReferenceId: ENTITY_REFERENCE_ID, targetFormName: 'Entity', displayKeys: ['entity_id', 'entity_name'] },
  { sourceReferenceId: RISK_ASSESSMENT_QUESTION_REFERENCE_ID, libraryKey: 'library_answer', targetReferenceId: QUESTIONNAIRE_ANSWER_REFERENCE_ID, targetFormName: 'Answer Library', displayKeys: ['question_id', 'question_text'] },
  { sourceReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'entity_record', targetReferenceId: ENTITY_REFERENCE_ID, targetFormName: 'Entity', displayKeys: ['entity_id', 'entity_name'] },
  { sourceReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID, libraryKey: 'entity', targetReferenceId: ENTITY_REFERENCE_ID, targetFormName: 'Entity', displayKeys: ['entity_id', 'entity_name'] },
  { sourceReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID, libraryKey: 'risk_assessment', targetReferenceId: RISK_ASSESSMENT_REFERENCE_ID, targetFormName: 'Risk Assessment', displayKeys: ['risk_assessment_id', 'risk_assessment_name'] },
  { sourceReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID, libraryKey: 'questionnaire_record', targetReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID, targetFormName: 'Assessment', displayKeys: ['questionnaire_name'] },
  { sourceReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID, libraryKey: 'questions', targetReferenceId: RISK_ASSESSMENT_QUESTION_REFERENCE_ID, targetFormName: 'Question Library', displayKeys: ['question_id', 'question_text'] },
  { sourceReferenceId: QUESTIONNAIRE_ANSWER_REFERENCE_ID, libraryKey: 'questionnaire', targetReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID, targetFormName: 'Assessment', displayKeys: ['questionnaire_name'] },
  { sourceReferenceId: QUESTIONNAIRE_ANSWER_REFERENCE_ID, libraryKey: 'source_question', targetReferenceId: RISK_ASSESSMENT_QUESTION_REFERENCE_ID, targetFormName: 'Question Library', displayKeys: ['question_id', 'question_text'] },
];

export const ENTITY_CHILD_LINKS: readonly EntityChildLink[] = [
  { formReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'child_relationships', parentReferenceId: ENTITY_REFERENCE_ID, parentLibraryKey: 'parent_entity', displayKeys: ['entity_id', 'entity_name'] },
  { formReferenceId: ENTITY_GROUP_REFERENCE_ID, libraryKey: 'matching_entities', parentReferenceId: ENTITY_REFERENCE_ID, parentLibraryKey: 'entity_groups', displayKeys: ['entity_id', 'entity_name'] },
  { formReferenceId: RISK_ASSESSMENT_REFERENCE_ID, libraryKey: 'matching_entities', parentReferenceId: ENTITY_REFERENCE_ID, parentLibraryKey: 'risk_assessments', displayKeys: ['entity_id', 'entity_name'] },
  { formReferenceId: RISK_ASSESSMENT_REFERENCE_ID, libraryKey: 'assessment_questions', parentReferenceId: RISK_ASSESSMENT_QUESTION_REFERENCE_ID, parentLibraryKey: 'risk_assessment', displayKeys: ['question_id', 'question_text'] },
  { formReferenceId: RISK_ASSESSMENT_QUESTION_REFERENCE_ID, libraryKey: 'questionnaire_answers', parentReferenceId: QUESTIONNAIRE_ANSWER_REFERENCE_ID, parentLibraryKey: 'source_question', displayKeys: ['question_id', 'answer_role', 'questionnaire'] },
  { formReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'questionnaires', parentReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID, parentLibraryKey: 'entity', displayKeys: ['questionnaire_name', 'entity', 'lifecycle_status'] },
  {
    formReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID,
    libraryKey: 'answers',
    parentReferenceId: QUESTIONNAIRE_ANSWER_REFERENCE_ID,
    parentLibraryKey: 'questionnaire',
    displayKeys: ['question_id', 'question_text', 'answer_text', 'answer_yes_no', 'answer_rating', 'answer_custom'],
    aiSummary: true,
    aiAutofill: true,
    hideRecordActions: true,
    responseEditor: {
      questionKey: 'question_text',
      responseTypeKey: 'response_type',
      answerKeys: { Text: 'answer_text', 'Yes or No': 'answer_yes_no', 'Rating 1 to 5': 'answer_rating', 'Custom Values': 'answer_custom' },
      notesKey: 'answer_notes',
      guidanceKey: 'guidance',
      customValuesKey: 'custom_values',
      customSelectionKey: 'custom_selection',
      evidenceKey: 'answer_evidence',
      ratingChoicesKey: 'rating_choices',
      questionWeightKey: 'question_weight',
      answerCompleteKey: 'answer_complete',
      answerScoreKey: 'answer_score',
      weightedScoreKey: 'weighted_score',
      requiredQuestionKey: 'required_question',
    },
  },
];

const field = (key: string) => `FIELD("{{field:${key}}}")`;
const linkedCount = (formRef: string, linkKey: string, extra = '') =>
  `(SELECT COUNT(*) FROM "{{form:${formRef}}}" WHERE LINKED("{{field:${linkKey}}}")${extra})`;
const answerField = (key: string, formRef?: string) => formRef ? `FIELD("{{field:${formRef}:${key}}}")` : field(key);
/** The answer stored for this row's response type. */
const answerValue = (formRef?: string) =>
  `CASE WHEN ${answerField('response_type', formRef)} = 'Yes or No' THEN ${answerField('answer_yes_no', formRef)} WHEN ${answerField('response_type', formRef)} = 'Rating 1 to 5' THEN ${answerField('answer_rating', formRef)} WHEN ${answerField('response_type', formRef)} = 'Custom Values' THEN ${answerField('answer_custom', formRef)} ELSE ${answerField('answer_text', formRef)} END`;
/** Empty, blank, and '-' count as unanswered. */
const answerFilled = (formRef?: string) => {
  const value = `(${answerValue(formRef)})`;
  return `${value} IS NOT NULL AND TRIM(${value}) <> '' AND TRIM(${value}) <> '-'`;
};
const previousAnsweredCount = ` AND FIELD("{{field:${QUESTIONNAIRE_ANSWER_REFERENCE_ID}:answer_complete}}") = 'Yes'`;

export const ENTITY_CALCULATIONS: readonly EntityCalculation[] = [
  {
    formReferenceId: ENTITY_REFERENCE_ID,
    key: 'calc_entity_score',
    label: 'Entity Score Calculation',
    outputKey: 'entity_score',
    executeOn: 'load',
    watchKey: 'criticality',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:entity_score}}") = CASE WHEN ${field('criticality')} = 'Critical' THEN 100 WHEN ${field('criticality')} = 'High' THEN 75 WHEN ${field('criticality')} = 'Medium' THEN 50 WHEN ${field('criticality')} = 'Low' THEN 25 ELSE 0 END`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Sets Entity Score from Criticality. Edit the CASE values to change the rule.',
  },
  {
    formReferenceId: ENTITY_REFERENCE_ID,
    key: 'calc_child_relationship_count',
    label: 'Downstream Entity Count',
    previousLabel: 'Child Relationship Count',
    outputKey: 'child_relationship_count',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:child_relationship_count}}") = ${linkedCount(ENTITY_REFERENCE_ID, 'child_relationships')}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    previousQuery: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:child_relationship_count}}") = ${linkedCount(ENTITY_RELATIONSHIP_REFERENCE_ID, 'child_relationships')}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Counts entities whose Upstream Entity is this entity.',
  },
  {
    formReferenceId: ENTITY_REFERENCE_ID,
    key: 'calc_rollup_relationship_count',
    label: 'Roll-up Entity Count',
    previousLabel: 'Roll-up Relationship Count',
    outputKey: 'rollup_relationship_count',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:rollup_relationship_count}}") = ${linkedCount(ENTITY_REFERENCE_ID, 'child_relationships')}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    previousQuery: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:rollup_relationship_count}}") = ${linkedCount(ENTITY_RELATIONSHIP_REFERENCE_ID, 'child_relationships', ` AND FIELD("{{field:${ENTITY_RELATIONSHIP_REFERENCE_ID}:rolls_up}}") = 'Yes'`)}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Counts downstream entities. Each downstream entity rolls its hierarchy score up.',
  },
  {
    formReferenceId: ENTITY_REFERENCE_ID,
    key: 'calc_rolled_up_score',
    label: 'Rolled-up Score Calculation',
    outputKey: 'rolled_up_score',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:rolled_up_score}}") = (SELECT MAX(FIELD("{{field:${ENTITY_REFERENCE_ID}:hierarchy_score}}")) FROM "{{form:${ENTITY_REFERENCE_ID}}}" WHERE LINKED("{{field:child_relationships}}"))`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    previousQuery: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:rolled_up_score}}") = (SELECT MAX(FIELD("{{field:${ENTITY_RELATIONSHIP_REFERENCE_ID}:child_entity_score}}")) FROM "{{form:${ENTITY_RELATIONSHIP_REFERENCE_ID}}}" WHERE LINKED("{{field:child_relationships}}") AND FIELD("{{field:${ENTITY_RELATIONSHIP_REFERENCE_ID}:rolls_up}}") = 'Yes')`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Sets Rolled-up Score to the highest downstream Hierarchy Score. That score already includes risk rolled up from further down. Change this SQL to use Average or Weighted.',
  },
  {
    formReferenceId: ENTITY_REFERENCE_ID,
    key: 'calc_hierarchy_score',
    label: 'Hierarchy Score Calculation',
    outputKey: 'hierarchy_score',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:hierarchy_score}}") = CASE WHEN ${field('rolled_up_score')} > ${field('entity_score')} THEN ${field('rolled_up_score')} ELSE ${field('entity_score')} END`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Sets Hierarchy Score to the higher of Entity Score and Rolled-up Score, so risk continues upstream.',
  },
  ...reviewCalculations(ENTITY_REFERENCE_ID),
  ...reviewCalculations(ENTITY_GROUP_REFERENCE_ID),
  ...reviewCalculations(RISK_ASSESSMENT_REFERENCE_ID),
  {
    formReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID,
    key: 'calc_questions_total',
    label: 'Question Count',
    outputKey: 'questions_total',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:questions_total}}") = ${linkedCount(QUESTIONNAIRE_ANSWER_REFERENCE_ID, 'answers')}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Counts the answer records on this questionnaire.',
  },
  {
    formReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID,
    key: 'calc_questions_answered',
    label: 'Answered Count',
    outputKey: 'questions_answered',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:questions_answered}}") = ${linkedCount(QUESTIONNAIRE_ANSWER_REFERENCE_ID, 'answers', ` AND ${answerFilled(QUESTIONNAIRE_ANSWER_REFERENCE_ID)}`)}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    previousQuery: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:questions_answered}}") = ${linkedCount(QUESTIONNAIRE_ANSWER_REFERENCE_ID, 'answers', previousAnsweredCount)}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Counts questions whose answer is not empty.',
  },
  {
    formReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID,
    key: 'calc_questions_remaining',
    label: 'Remaining Count',
    outputKey: 'questions_remaining',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:questions_remaining}}") = ${linkedCount(QUESTIONNAIRE_ANSWER_REFERENCE_ID, 'answers')} - ${linkedCount(QUESTIONNAIRE_ANSWER_REFERENCE_ID, 'answers', ` AND ${answerFilled(QUESTIONNAIRE_ANSWER_REFERENCE_ID)}`)}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    previousQuery: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:questions_remaining}}") = ${linkedCount(QUESTIONNAIRE_ANSWER_REFERENCE_ID, 'answers')} - ${linkedCount(QUESTIONNAIRE_ANSWER_REFERENCE_ID, 'answers', previousAnsweredCount)}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Counts questions whose answer is still empty.',
  },
  {
    formReferenceId: ENTITY_QUESTIONNAIRE_REFERENCE_ID,
    key: 'calc_questionnaire_score',
    label: 'Assessment Score',
    previousLabel: 'Questionnaire Score',
    outputKey: 'questionnaire_score',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:questionnaire_score}}") = (SELECT SUM(FIELD("{{field:${QUESTIONNAIRE_ANSWER_REFERENCE_ID}:weighted_score}}")) FROM "{{form:${QUESTIONNAIRE_ANSWER_REFERENCE_ID}}}" WHERE LINKED("{{field:answers}}") AND ${answerFilled(QUESTIONNAIRE_ANSWER_REFERENCE_ID)})`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    previousQuery: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:questionnaire_score}}") = (SELECT SUM(FIELD("{{field:${QUESTIONNAIRE_ANSWER_REFERENCE_ID}:weighted_score}}")) FROM "{{form:${QUESTIONNAIRE_ANSWER_REFERENCE_ID}}}" WHERE LINKED("{{field:answers}}") AND FIELD("{{field:${QUESTIONNAIRE_ANSWER_REFERENCE_ID}:answer_complete}}") = 'Yes')`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Adds the weighted score of each answered question. Change the question weights or this SQL to change the rule.',
  },
  {
    formReferenceId: QUESTIONNAIRE_ANSWER_REFERENCE_ID,
    key: 'calc_answer_complete',
    label: 'Answer Complete Calculation',
    outputKey: 'answer_complete',
    executeOn: 'load',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:answer_complete}}") = CASE WHEN ${answerFilled()} THEN 'Yes' ELSE 'No' END`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Sets Answer Complete to Yes when the answer is not empty, and No when it is empty. Edit this SQL to change the rule.',
  },
];

export const ENTITY_ROLE_SPECS = [
  { name: 'Entity Management Administrator', access: ['create', 'read', 'update', 'delete'] },
  { name: 'Entity Management Owner', access: ['create', 'read', 'update'] },
  { name: 'Entity Management Contributor', access: ['create', 'read', 'update'] },
  { name: 'Entity Management Reviewer', access: ['read', 'update'] },
  { name: 'Entity Management Approver', access: ['read', 'update'] },
  { name: 'Entity Management Viewer', access: ['read'] },
] as const;

export const ENTITY_STARTER_GROUPS = [
  { entity_group_id: 'GROUP-IT', entity_group_name: 'IT risk', description: 'Application and asset entities.', rollup_method: 'Highest' },
  { entity_group_id: 'GROUP-OPS', entity_group_name: 'Operational risk', description: 'Organisation, process, and location entities.', rollup_method: 'Highest' },
  { entity_group_id: 'GROUP-VENDOR', entity_group_name: 'Vendor risk', description: 'Vendor entities.', rollup_method: 'Highest' },
  { entity_group_id: 'GROUP-BCP', entity_group_name: 'Continuity', description: 'Critical process, location, and application entities.', rollup_method: 'Highest' },
] as const;

export { ENTITY_STARTER_ASSESSMENTS, ENTITY_STARTER_QUESTIONS, PREVIOUS_ASSESSMENT_DESCRIPTIONS } from '@/lib/grc/riskAssessmentStarters';

/** Earlier starter groups that named a methodology. Empty Risk Assessment is filled from these groups. */
export const ENTITY_GROUP_ASSESSMENTS = [
  { groupId: 'GROUP-OPS', assessmentId: 'RAS-OPS' },
  { groupId: 'GROUP-IT', assessmentId: 'RAS-IT' },
  { groupId: 'GROUP-VENDOR', assessmentId: 'RAS-VENDOR' },
  { groupId: 'GROUP-BCP', assessmentId: 'RAS-BCP' },
] as const;

export function isEntityManagementReference(referenceId: unknown): boolean {
  const id = String(referenceId);
  return (ENTITY_MANAGEMENT_REFERENCE_IDS as readonly string[]).includes(id)
    || id === ENTITY_CLASS_REFERENCE_ID
    || id === ENTITY_TIER_REFERENCE_ID;
}

export function entityManagementForm(referenceId: string): EntityFormSpec {
  const form = ENTITY_MANAGEMENT_FORMS.find((item) => item.referenceId === referenceId);
  if (!form) throw new Error(`Unknown Entity Management form ${referenceId}`);
  return form;
}
