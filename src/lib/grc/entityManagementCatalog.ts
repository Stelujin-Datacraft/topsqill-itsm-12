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
export const ENTITY_TYPE_REFERENCE_ID = 'grc.entity-group';
export const ENTITY_TIER_REFERENCE_ID = 'grc.entity-tier';
export const ENTITY_FILTER_REFERENCE_ID = 'grc.entity-filter';
export const ENTITY_REFERENCE_ID = 'grc.entity';
export const ENTITY_RELATIONSHIP_REFERENCE_ID = 'grc.entity-relationship';
export const ENTITY_SCOPE_REFERENCE_ID = 'grc.entity-scope-assignment';
/** Previous starter name for the form now called Entity Class. */
export const ENTITY_CLASS_PREVIOUS_REFERENCE_ID = ENTITY_CLASS_REFERENCE_ID;
export const ENTITY_TYPE_PREVIOUS_NAME = 'Entity Group';
export const ENTITY_CLASS_PREVIOUS_NAME = 'Entity Type';
/** @deprecated Use ENTITY_TYPE_REFERENCE_ID. Kept so older imports still resolve. */
export const ENTITY_GROUP_REFERENCE_ID = ENTITY_TYPE_REFERENCE_ID;

export const ENTITY_MANAGEMENT_REFERENCE_IDS = [
  ENTITY_TIER_REFERENCE_ID,
  ENTITY_CLASS_REFERENCE_ID,
  ENTITY_TYPE_REFERENCE_ID,
  ENTITY_FILTER_REFERENCE_ID,
  ENTITY_REFERENCE_ID,
  ENTITY_RELATIONSHIP_REFERENCE_ID,
  ASSESSMENT_PACK_REFERENCE_ID,
  ENTITY_SCOPE_REFERENCE_ID,
] as const;

export const ENTITY_LIFECYCLE_OPTIONS = ['Draft', 'Active', 'Under Review', 'Suspended', 'Retired'] as const;
export const ENTITY_CRITICALITY_OPTIONS = ['Low', 'Medium', 'High', 'Critical'] as const;
export const REVIEW_STANDING_OPTIONS = ['On Track', 'Due Soon', 'Overdue', 'No Review Date'] as const;
export const YES_NO_OPTIONS = ['Yes', 'No'] as const;
export const PREVIOUS_ROLLUP_METHOD_OPTIONS = ['Highest', 'Average', 'Weighted'] as const;
export const ROLLUP_METHOD_OPTIONS = ['Highest', 'Average', 'Weighted', 'Lowest', 'Sum'] as const;
export const SOURCE_FORM_OPTIONS = ['Asset Register', 'None'] as const;
export const FILTER_OPERATOR_OPTIONS = ['equals', 'not_equals', 'contains', 'is_empty', 'is_not_empty'] as const;
export const PREVIOUS_ENTITY_PAGE_NAMES: Record<string, string> = {
  'Class Identification': 'Type Identification',
  'Type Identification': 'Group Identification',
};
export const PACK_KIND_OPTIONS = ['IT risk', 'Operational risk', 'Vendor risk', 'Continuity', 'Other'] as const;
export const ENTITY_CATEGORY_OPTIONS = [
  'Company', 'Department', 'Business Unit', 'Process', 'Location', 'Application', 'Asset', 'Vendor', 'Other',
] as const;
export const RELATIONSHIP_TYPE_OPTIONS = ['Owns', 'Contains', 'Supports', 'Depends On', 'Located In', 'Reports To'] as const;
export const SCOPE_ROLE_OPTIONS = ['Administrator', 'Owner', 'Contributor', 'Reviewer', 'Approver', 'Viewer'] as const;
export const REVIEW_FREQUENCY_OPTIONS = ['Monthly', 'Quarterly', 'Semi-Annual', 'Annual'] as const;

export type EntityFieldType =
  | 'text'
  | 'textarea'
  | 'select'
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
  defaultValue?: string;
  placeholder?: string;
  tooltip?: string;
  validation?: { unique?: boolean; trim?: boolean; min?: number; message?: string };
  enabled?: boolean;
  lifecycle?: boolean;
  /** Starter label from the previous Entity Management release. Provision renames only this label. */
  previousLabel?: string;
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

export const ENTITY_MANAGEMENT_FORMS: readonly EntityFormSpec[] = [
  {
    referenceId: ASSESSMENT_PACK_REFERENCE_ID,
    name: 'Assessment Pack',
    description: 'A reusable assessment pack. Entity types choose which packs apply. An administrator can add another pack as a record.',
    previousDescription: 'A reusable assessment pack. Entity groups choose which packs apply. An administrator can add another pack as a record.',
    submissionPrefix: 'EPK',
    pages: ['Pack Identification', 'Applicability', 'Lifecycle and Governance'],
    fields: [
      { key: 'pack_id', label: 'Pack ID', type: 'text', required: true, page: 'Pack Identification', validation: uniqueText, placeholder: 'Stable pack identifier' },
      { key: 'pack_name', label: 'Pack Name', type: 'text', required: true, page: 'Pack Identification', validation: { trim: true } },
      { key: 'pack_kind', label: 'Pack Kind', type: 'select', required: true, page: 'Pack Identification', options: PACK_KIND_OPTIONS },
      { key: 'description', label: 'Description', type: 'textarea', required: true, page: 'Pack Identification' },
      { key: 'applicable_entity_types', label: 'Applicable Entity Classes', type: 'cross-reference', required: false, page: 'Applicability', previousLabel: 'Applicable Entity Types' },
      { key: 'pack_guidance', label: 'Pack Guidance', type: 'textarea', required: false, page: 'Applicability' },
      { key: 'supporting_evidence', label: 'Pack Evidence', type: 'file', required: false, page: 'Applicability', tooltip: 'Files that define this assessment pack.' },
      lifecycle('Lifecycle and Governance'),
      { key: 'pack_owner', label: 'Pack Owner', type: 'user-picker', required: true, page: 'Lifecycle and Governance' },
      { key: 'effective_date', label: 'Effective Date', type: 'date', required: false, page: 'Lifecycle and Governance' },
      { key: 'next_review_date', label: 'Next Review Date', type: 'date', required: false, page: 'Lifecycle and Governance' },
      ...reviewFields('Lifecycle and Governance'),
      { key: 'governance_notes', label: 'Governance Notes', type: 'textarea', required: false, page: 'Lifecycle and Governance' },
    ],
  },
  {
    referenceId: ENTITY_TIER_REFERENCE_ID,
    name: 'Entity Tier',
    description: 'An optional reporting level for entity classes, such as Business, Application, or Asset. Tiers organize reporting. They do not calculate the score.',
    submissionPrefix: 'ETR',
    pages: ['Tier Identification', 'Lifecycle and Governance'],
    fields: [
      { key: 'tier_id', label: 'Tier ID', type: 'text', required: true, page: 'Tier Identification', validation: uniqueText, placeholder: 'Stable tier identifier' },
      { key: 'tier_name', label: 'Tier Name', type: 'text', required: true, page: 'Tier Identification', validation: { trim: true } },
      { key: 'tier_level', label: 'Tier Level', type: 'number', required: true, page: 'Tier Identification', validation: { min: 1, message: 'Tier Level must be 1 or greater.' } },
      { key: 'description', label: 'Description', type: 'textarea', required: true, page: 'Tier Identification' },
      lifecycle('Lifecycle and Governance'),
      { key: 'tier_owner', label: 'Tier Owner', type: 'user-picker', required: true, page: 'Lifecycle and Governance' },
      { key: 'next_review_date', label: 'Next Review Date', type: 'date', required: false, page: 'Lifecycle and Governance' },
      ...reviewFields('Lifecycle and Governance'),
      { key: 'governance_notes', label: 'Governance Notes', type: 'textarea', required: false, page: 'Lifecycle and Governance' },
    ],
  },
  {
    referenceId: ENTITY_CLASS_REFERENCE_ID,
    name: 'Entity Class',
    previousName: 'Entity Type',
    description: 'A class tags an entity, such as Company, Department, Application, Asset, or Vendor. An entity may have more than one class.',
    previousDescription: 'A type an entity can have, such as Company, Department, Process, Asset, or Vendor. An entity may have more than one type.',
    submissionPrefix: 'ETY',
    pages: ['Class Identification', 'Classification', 'Lifecycle and Governance'],
    fields: [
      { key: 'entity_type_id', label: 'Entity Class ID', type: 'text', required: true, page: 'Class Identification', validation: uniqueText, placeholder: 'Stable entity class identifier', previousLabel: 'Entity Type ID' },
      { key: 'entity_type_name', label: 'Entity Class Name', type: 'text', required: true, page: 'Class Identification', validation: { trim: true }, previousLabel: 'Entity Type Name' },
      { key: 'description', label: 'Description', type: 'textarea', required: true, page: 'Class Identification' },
      { key: 'entity_category', label: 'Entity Category', type: 'select', required: true, page: 'Classification', options: ENTITY_CATEGORY_OPTIONS },
      { key: 'entity_tier', label: 'Entity Tier', type: 'cross-reference', required: false, page: 'Classification', tooltip: 'Optional reporting tier. The tier does not change the score.' },
      { key: 'parent_class', label: 'Parent Class', type: 'cross-reference', required: false, page: 'Classification' },
      { key: 'is_root', label: 'Is Root', type: 'select', required: false, page: 'Classification', options: YES_NO_OPTIONS, defaultValue: 'No' },
      { key: 'default_entity_group', label: 'Default Entity Type', type: 'cross-reference', required: false, page: 'Classification', previousLabel: 'Default Entity Group' },
      { key: 'assessment_packs', label: 'Assessment Packs', type: 'cross-reference', required: false, page: 'Classification' },
      { key: 'type_guidance', label: 'Class Guidance', type: 'textarea', required: false, page: 'Classification', previousLabel: 'Type Guidance' },
      lifecycle('Lifecycle and Governance'),
      { key: 'type_owner', label: 'Class Owner', type: 'user-picker', required: true, page: 'Lifecycle and Governance', previousLabel: 'Type Owner' },
      { key: 'effective_date', label: 'Effective Date', type: 'date', required: false, page: 'Lifecycle and Governance' },
      { key: 'next_review_date', label: 'Next Review Date', type: 'date', required: false, page: 'Lifecycle and Governance' },
      ...reviewFields('Lifecycle and Governance'),
      { key: 'governance_notes', label: 'Governance Notes', type: 'textarea', required: false, page: 'Lifecycle and Governance' },
    ],
  },
  {
    referenceId: ENTITY_TYPE_REFERENCE_ID,
    name: 'Entity Type',
    previousName: 'Entity Group',
    description: 'A grouping of entities that share entity classes, assessment packs, and a roll-up method. Entity filters fill the type from a source form.',
    previousDescription: 'A group of entity types that share an assessment pack and a roll-up method. Different groups can receive different assessments.',
    submissionPrefix: 'EGR',
    pages: ['Type Identification', 'Assessment and Roll-up', 'Lifecycle and Governance'],
    fields: [
      { key: 'entity_group_id', label: 'Entity Type ID', type: 'text', required: true, page: 'Type Identification', validation: uniqueText, placeholder: 'Stable entity type identifier', previousLabel: 'Entity Group ID' },
      { key: 'entity_group_name', label: 'Entity Type Name', type: 'text', required: true, page: 'Type Identification', validation: { trim: true }, previousLabel: 'Entity Group Name' },
      { key: 'description', label: 'Description', type: 'textarea', required: true, page: 'Type Identification' },
      { key: 'entity_types', label: 'Entity Classes', type: 'cross-reference', required: true, page: 'Assessment and Roll-up', previousLabel: 'Entity Types' },
      { key: 'assessment_packs', label: 'Assessment Packs', type: 'cross-reference', required: true, page: 'Assessment and Roll-up', tooltip: 'Packs mapped to this type. Later risk and control solutions generate one assessment path per entity in the type.' },
      { key: 'rollup_method', label: 'Roll-up Method', type: 'select', required: true, page: 'Assessment and Roll-up', options: ROLLUP_METHOD_OPTIONS, defaultValue: 'Highest', tooltip: 'Highest, Average, Weighted, Lowest, or Sum. The starter SQL uses Highest. An administrator can change the SQL.' },
      { key: 'group_guidance', label: 'Type Guidance', type: 'textarea', required: false, page: 'Assessment and Roll-up', previousLabel: 'Group Guidance' },
      lifecycle('Lifecycle and Governance'),
      { key: 'group_owner', label: 'Type Owner', type: 'user-picker', required: true, page: 'Lifecycle and Governance', previousLabel: 'Group Owner' },
      { key: 'owning_team', label: 'Owning Team', type: 'group-picker', required: false, page: 'Lifecycle and Governance' },
      { key: 'next_review_date', label: 'Next Review Date', type: 'date', required: false, page: 'Lifecycle and Governance' },
      ...reviewFields('Lifecycle and Governance'),
      { key: 'governance_notes', label: 'Governance Notes', type: 'textarea', required: false, page: 'Lifecycle and Governance' },
    ],
  },
  {
    referenceId: ENTITY_FILTER_REFERENCE_ID,
    name: 'Entity Filter',
    description: 'Scopes an entity type from a source form. The starter filter selects Asset Register records whose Asset Criticality is Critical. The generation workflow creates one entity for each matching asset.',
    previousDescription: 'Scopes an entity type from a source form. The starter filter selects Asset Register records whose final approved criticality is Critical. The generation workflow creates one entity for each matching asset.',
    submissionPrefix: 'EFL',
    pages: ['Filter Identification', 'Source and Condition', 'Lifecycle and Governance'],
    fields: [
      { key: 'filter_id', label: 'Filter ID', type: 'text', required: true, page: 'Filter Identification', validation: uniqueText, placeholder: 'Stable filter identifier' },
      { key: 'filter_name', label: 'Filter Name', type: 'text', required: true, page: 'Filter Identification', validation: { trim: true } },
      { key: 'description', label: 'Description', type: 'textarea', required: true, page: 'Filter Identification' },
      { key: 'entity_type', label: 'Entity Type', type: 'cross-reference', required: true, page: 'Source and Condition' },
      { key: 'entity_class', label: 'Entity Class', type: 'cross-reference', required: true, page: 'Source and Condition' },
      { key: 'source_form', label: 'Source Form', type: 'select', required: true, page: 'Source and Condition', options: SOURCE_FORM_OPTIONS, defaultValue: 'Asset Register' },
      { key: 'filter_field', label: 'Filter Field', type: 'text', required: true, page: 'Source and Condition', placeholder: 'Field label on the source form' },
      { key: 'filter_operator', label: 'Filter Operator', type: 'select', required: true, page: 'Source and Condition', options: FILTER_OPERATOR_OPTIONS, defaultValue: 'equals' },
      { key: 'filter_value', label: 'Filter Value', type: 'text', required: false, page: 'Source and Condition' },
      { key: 'default_owner', label: 'Default Owner', type: 'user-picker', required: false, page: 'Source and Condition', tooltip: 'Used when the source record has no owner. The starter workflow copies the asset owner.' },
      { key: 'filter_active', label: 'Filter Active', type: 'select', required: true, page: 'Source and Condition', options: YES_NO_OPTIONS, defaultValue: 'Yes' },
      lifecycle('Lifecycle and Governance'),
      { key: 'filter_owner', label: 'Filter Owner', type: 'user-picker', required: true, page: 'Lifecycle and Governance' },
      { key: 'next_review_date', label: 'Next Review Date', type: 'date', required: false, page: 'Lifecycle and Governance' },
      ...reviewFields('Lifecycle and Governance'),
      { key: 'governance_notes', label: 'Governance Notes', type: 'textarea', required: false, page: 'Lifecycle and Governance' },
    ],
  },
  {
    referenceId: ENTITY_REFERENCE_ID,
    name: 'Entity',
    description: 'The scope for GRC records. An entity can be a company, department, business unit, process, location, application, asset, or vendor. An asset can also be an entity. An entity can refer to an existing Asset Register record.',
    previousDescription: 'The scope for GRC records. An entity can be a company, department, business unit, process, location, application, asset, or vendor. An asset can also be an entity.',
    submissionPrefix: 'ENT',
    pages: ['Entity Identification', 'Classification and Ownership', 'Relationships', 'Score and Review', 'Lifecycle and Evidence'],
    fields: [
      { key: 'entity_id', label: 'Entity ID', type: 'text', required: true, page: 'Entity Identification', validation: uniqueText, placeholder: 'Stable entity identifier' },
      { key: 'entity_name', label: 'Entity Name', type: 'text', required: true, page: 'Entity Identification', validation: { trim: true } },
      { key: 'description', label: 'Description', type: 'textarea', required: true, page: 'Entity Identification' },
      { key: 'entity_types', label: 'Entity Classes', type: 'cross-reference', required: true, page: 'Classification and Ownership', previousLabel: 'Entity Types', tooltip: 'Select every class that applies. An entity can have more than one class.' },
      { key: 'entity_groups', label: 'Entity Types', type: 'cross-reference', required: false, page: 'Classification and Ownership', previousLabel: 'Entity Groups', tooltip: 'Select every type that applies. Assessment packs come from those types.' },
      { key: 'parent_entity', label: 'Upstream Entity', type: 'cross-reference', required: false, page: 'Classification and Ownership', previousLabel: 'Parent Entity', tooltip: 'The upstream entity in the hierarchy.' },
      { key: 'refers_to_existing_record', label: 'Refers to Existing Record', type: 'select', required: false, page: 'Classification and Ownership', options: YES_NO_OPTIONS, defaultValue: 'No' },
      { key: 'source_form', label: 'Source Form', type: 'select', required: false, page: 'Classification and Ownership', options: SOURCE_FORM_OPTIONS, defaultValue: 'None' },
      { key: 'source_record_id', label: 'Source Record ID', type: 'text', required: false, page: 'Classification and Ownership', placeholder: 'Asset ID or other source record identifier', tooltip: 'Identifier of the existing record this entity refers to. Generation does not write back to that record.' },
      { key: 'linked_asset', label: 'Linked Asset', type: 'cross-reference', required: false, page: 'Classification and Ownership', tooltip: 'Use this when the entity is also an Asset Register record.' },
      { key: 'entity_owner', label: 'Entity Owner', type: 'user-picker', required: true, page: 'Classification and Ownership' },
      { key: 'entity_reviewer', label: 'Entity Reviewer', type: 'user-picker', required: false, page: 'Classification and Ownership' },
      { key: 'owning_team', label: 'Owning Team', type: 'group-picker', required: false, page: 'Classification and Ownership' },
      { key: 'criticality', label: 'Criticality', type: 'select', required: true, page: 'Classification and Ownership', options: ENTITY_CRITICALITY_OPTIONS, defaultValue: 'Medium' },
      { key: 'child_relationships', label: 'Downstream Relationships', type: 'child-cross-reference', required: false, page: 'Relationships', previousLabel: 'Child Relationships', tooltip: 'Relationships where this entity is the upstream entity. The list is maintained by the Upstream Entity field on Entity Relationship.' },
      { key: 'parent_relationships', label: 'Upstream Relationships', type: 'child-cross-reference', required: false, page: 'Relationships', previousLabel: 'Parent Relationships', tooltip: 'Relationships where this entity is the downstream entity.' },
      { key: 'scope_assignments', label: 'Scope Assignments', type: 'child-cross-reference', required: false, page: 'Relationships' },
      { key: 'entity_score', label: 'Entity Score', type: 'number', required: false, page: 'Score and Review', enabled: false, tooltip: 'Calculated from Criticality by a SQL query field. Low 25, Medium 50, High 75, Critical 100.' },
      { key: 'child_relationship_count', label: 'Child Relationship Count', type: 'number', required: false, page: 'Score and Review', enabled: false },
      { key: 'rollup_relationship_count', label: 'Roll-up Relationship Count', type: 'number', required: false, page: 'Score and Review', enabled: false },
      { key: 'rolled_up_score', label: 'Rolled-up Score', type: 'number', required: false, page: 'Score and Review', enabled: false, tooltip: 'Highest score from child relationships marked Rolls up, including a child that already rolled risk up from below. An administrator can change the SQL.' },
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
    referenceId: ENTITY_RELATIONSHIP_REFERENCE_ID,
    name: 'Entity Relationship',
    description: 'A link from a downstream entity to an upstream entity. Mark Rolls up when the downstream score should roll to the upstream entity.',
    previousDescription: 'A link from a child entity to a parent entity. Mark Rolls up when the child score should roll to the parent.',
    submissionPrefix: 'ERL',
    pages: ['Relationship Identification', 'Roll-up', 'Lifecycle and Evidence'],
    fields: [
      { key: 'relationship_id', label: 'Relationship ID', type: 'text', required: true, page: 'Relationship Identification', validation: uniqueText, placeholder: 'Stable relationship identifier' },
      { key: 'relationship_name', label: 'Relationship Name', type: 'text', required: true, page: 'Relationship Identification', validation: { trim: true } },
      { key: 'child_entity', label: 'Downstream Entity', type: 'cross-reference', required: true, page: 'Relationship Identification', previousLabel: 'Child Entity' },
      { key: 'parent_entity', label: 'Upstream Entity', type: 'cross-reference', required: true, page: 'Relationship Identification', previousLabel: 'Parent Entity' },
      { key: 'relationship_type', label: 'Relationship Type', type: 'select', required: true, page: 'Relationship Identification', options: RELATIONSHIP_TYPE_OPTIONS },
      { key: 'rolls_up', label: 'Rolls up', type: 'select', required: true, page: 'Roll-up', options: YES_NO_OPTIONS, defaultValue: 'Yes' },
      { key: 'rollup_weight', label: 'Roll-up Weight', type: 'number', required: false, page: 'Roll-up', defaultValue: '1', validation: { min: 0, message: 'Weight must be zero or greater.' } },
      { key: 'child_entity_score', label: 'Child Entity Score', type: 'number', required: false, page: 'Roll-up', enabled: false, tooltip: 'Copied from the child entity score by a SQL query field.' },
      { key: 'relationship_owner', label: 'Relationship Owner', type: 'user-picker', required: true, page: 'Lifecycle and Evidence' },
      lifecycle('Lifecycle and Evidence'),
      { key: 'effective_from', label: 'Effective From', type: 'date', required: false, page: 'Lifecycle and Evidence' },
      { key: 'effective_to', label: 'Effective To', type: 'date', required: false, page: 'Lifecycle and Evidence' },
      { key: 'relationship_evidence', label: 'Relationship Evidence', type: 'file', required: false, page: 'Lifecycle and Evidence' },
      { key: 'relationship_notes', label: 'Relationship Notes', type: 'textarea', required: false, page: 'Lifecycle and Evidence' },
    ],
  },
  {
    referenceId: ENTITY_SCOPE_REFERENCE_ID,
    name: 'Scope Assignment',
    description: 'Assigns a person or group to a role on one entity. Later solutions use these assignments for ownership and approval.',
    submissionPrefix: 'ESA',
    pages: ['Assignment', 'Lifecycle'],
    fields: [
      { key: 'assignment_id', label: 'Assignment ID', type: 'text', required: true, page: 'Assignment', validation: uniqueText, placeholder: 'Stable assignment identifier' },
      { key: 'assignment_name', label: 'Assignment Name', type: 'text', required: true, page: 'Assignment', validation: { trim: true } },
      { key: 'entity', label: 'Entity', type: 'cross-reference', required: true, page: 'Assignment' },
      { key: 'scope_role', label: 'Scope Role', type: 'select', required: true, page: 'Assignment', options: SCOPE_ROLE_OPTIONS },
      { key: 'assigned_user', label: 'Assigned User', type: 'user-picker', required: false, page: 'Assignment' },
      { key: 'assigned_group', label: 'Assigned Group', type: 'group-picker', required: false, page: 'Assignment' },
      lifecycle('Lifecycle'),
      { key: 'start_date', label: 'Start Date', type: 'date', required: false, page: 'Lifecycle' },
      { key: 'end_date', label: 'End Date', type: 'date', required: false, page: 'Lifecycle' },
      { key: 'assignment_notes', label: 'Assignment Notes', type: 'textarea', required: false, page: 'Lifecycle' },
    ],
  },
];

export const ENTITY_CROSS_LINKS: readonly EntityCrossLink[] = [
  { sourceReferenceId: ASSESSMENT_PACK_REFERENCE_ID, libraryKey: 'applicable_entity_types', targetReferenceId: ENTITY_CLASS_REFERENCE_ID, targetFormName: 'Entity Class', displayKeys: ['entity_type_id', 'entity_type_name'] },
  { sourceReferenceId: ENTITY_CLASS_REFERENCE_ID, libraryKey: 'entity_tier', targetReferenceId: ENTITY_TIER_REFERENCE_ID, targetFormName: 'Entity Tier', displayKeys: ['tier_id', 'tier_name'] },
  { sourceReferenceId: ENTITY_CLASS_REFERENCE_ID, libraryKey: 'parent_class', targetReferenceId: ENTITY_CLASS_REFERENCE_ID, targetFormName: 'Entity Class', displayKeys: ['entity_type_id', 'entity_type_name'] },
  { sourceReferenceId: ENTITY_CLASS_REFERENCE_ID, libraryKey: 'default_entity_group', targetReferenceId: ENTITY_TYPE_REFERENCE_ID, targetFormName: 'Entity Type', displayKeys: ['entity_group_id', 'entity_group_name'] },
  { sourceReferenceId: ENTITY_CLASS_REFERENCE_ID, libraryKey: 'assessment_packs', targetReferenceId: ASSESSMENT_PACK_REFERENCE_ID, targetFormName: 'Assessment Pack', displayKeys: ['pack_id', 'pack_name'] },
  { sourceReferenceId: ENTITY_TYPE_REFERENCE_ID, libraryKey: 'entity_types', targetReferenceId: ENTITY_CLASS_REFERENCE_ID, targetFormName: 'Entity Class', displayKeys: ['entity_type_id', 'entity_type_name'] },
  { sourceReferenceId: ENTITY_TYPE_REFERENCE_ID, libraryKey: 'assessment_packs', targetReferenceId: ASSESSMENT_PACK_REFERENCE_ID, targetFormName: 'Assessment Pack', displayKeys: ['pack_id', 'pack_name'] },
  { sourceReferenceId: ENTITY_FILTER_REFERENCE_ID, libraryKey: 'entity_type', targetReferenceId: ENTITY_TYPE_REFERENCE_ID, targetFormName: 'Entity Type', displayKeys: ['entity_group_id', 'entity_group_name'] },
  { sourceReferenceId: ENTITY_FILTER_REFERENCE_ID, libraryKey: 'entity_class', targetReferenceId: ENTITY_CLASS_REFERENCE_ID, targetFormName: 'Entity Class', displayKeys: ['entity_type_id', 'entity_type_name'] },
  { sourceReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'entity_types', targetReferenceId: ENTITY_CLASS_REFERENCE_ID, targetFormName: 'Entity Class', displayKeys: ['entity_type_id', 'entity_type_name', 'entity_category'] },
  { sourceReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'entity_groups', targetReferenceId: ENTITY_TYPE_REFERENCE_ID, targetFormName: 'Entity Type', displayKeys: ['entity_group_id', 'entity_group_name'] },
  { sourceReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'parent_entity', targetReferenceId: ENTITY_REFERENCE_ID, targetFormName: 'Entity', displayKeys: ['entity_id', 'entity_name'] },
  { sourceReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'linked_asset', targetReferenceId: 'grc.asset-register', targetFormName: 'Asset Register', displayKeys: ['asset_id', 'asset_name'] },
  { sourceReferenceId: 'grc.asset-register', libraryKey: 'scoped_entities', targetReferenceId: ENTITY_REFERENCE_ID, targetFormName: 'Entity', displayKeys: ['entity_id', 'entity_name'] },
  { sourceReferenceId: ENTITY_RELATIONSHIP_REFERENCE_ID, libraryKey: 'child_entity', targetReferenceId: ENTITY_REFERENCE_ID, targetFormName: 'Entity', displayKeys: ['entity_id', 'entity_name'] },
  { sourceReferenceId: ENTITY_RELATIONSHIP_REFERENCE_ID, libraryKey: 'parent_entity', targetReferenceId: ENTITY_REFERENCE_ID, targetFormName: 'Entity', displayKeys: ['entity_id', 'entity_name'] },
  { sourceReferenceId: ENTITY_SCOPE_REFERENCE_ID, libraryKey: 'entity', targetReferenceId: ENTITY_REFERENCE_ID, targetFormName: 'Entity', displayKeys: ['entity_id', 'entity_name'] },
];

export const ENTITY_CHILD_LINKS: readonly EntityChildLink[] = [
  { formReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'child_relationships', parentReferenceId: ENTITY_RELATIONSHIP_REFERENCE_ID, parentLibraryKey: 'parent_entity', displayKeys: ['relationship_id', 'relationship_name', 'rolls_up'] },
  { formReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'parent_relationships', parentReferenceId: ENTITY_RELATIONSHIP_REFERENCE_ID, parentLibraryKey: 'child_entity', displayKeys: ['relationship_id', 'relationship_name', 'relationship_type'] },
  { formReferenceId: ENTITY_REFERENCE_ID, libraryKey: 'scope_assignments', parentReferenceId: ENTITY_SCOPE_REFERENCE_ID, parentLibraryKey: 'entity', displayKeys: ['assignment_id', 'scope_role'] },
];

const field = (key: string) => `FIELD("{{field:${key}}}")`;
const linkedCount = (formRef: string, linkKey: string, extra = '') =>
  `(SELECT COUNT(*) FROM "{{form:${formRef}}}" WHERE LINKED("{{field:${linkKey}}}")${extra})`;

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
    label: 'Child Relationship Count',
    outputKey: 'child_relationship_count',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:child_relationship_count}}") = ${linkedCount(ENTITY_RELATIONSHIP_REFERENCE_ID, 'child_relationships')}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Counts relationships where this entity is the parent.',
  },
  {
    formReferenceId: ENTITY_REFERENCE_ID,
    key: 'calc_rollup_relationship_count',
    label: 'Roll-up Relationship Count',
    outputKey: 'rollup_relationship_count',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:rollup_relationship_count}}") = ${linkedCount(ENTITY_RELATIONSHIP_REFERENCE_ID, 'child_relationships', ` AND FIELD("{{field:${ENTITY_RELATIONSHIP_REFERENCE_ID}:rolls_up}}") = 'Yes'`)}`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Counts child relationships marked Rolls up.',
  },
  {
    formReferenceId: ENTITY_REFERENCE_ID,
    key: 'calc_rolled_up_score',
    label: 'Rolled-up Score Calculation',
    outputKey: 'rolled_up_score',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:rolled_up_score}}") = (SELECT MAX(FIELD("{{field:${ENTITY_RELATIONSHIP_REFERENCE_ID}:child_entity_score}}")) FROM "{{form:${ENTITY_RELATIONSHIP_REFERENCE_ID}}}" WHERE LINKED("{{field:child_relationships}}") AND FIELD("{{field:${ENTITY_RELATIONSHIP_REFERENCE_ID}:rolls_up}}") = 'Yes')`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Sets Rolled-up Score to the highest child score on relationships marked Rolls up. That child score already includes risk rolled up from further down. Change this SQL to use Average or Weighted.',
  },
  ...reviewCalculations(ENTITY_REFERENCE_ID),
  ...reviewCalculations(ASSESSMENT_PACK_REFERENCE_ID),
  ...reviewCalculations(ENTITY_CLASS_REFERENCE_ID),
  ...reviewCalculations(ENTITY_TYPE_REFERENCE_ID),
  ...reviewCalculations(ENTITY_TIER_REFERENCE_ID),
  ...reviewCalculations(ENTITY_FILTER_REFERENCE_ID),
  {
    formReferenceId: ENTITY_RELATIONSHIP_REFERENCE_ID,
    key: 'calc_child_entity_score',
    label: 'Child Entity Score',
    outputKey: 'child_entity_score',
    executeOn: 'linked-change',
    query: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:child_entity_score}}") = (SELECT CASE WHEN FIELD("{{field:${ENTITY_REFERENCE_ID}:rolled_up_score}}") > FIELD("{{field:${ENTITY_REFERENCE_ID}:entity_score}}") THEN FIELD("{{field:${ENTITY_REFERENCE_ID}:rolled_up_score}}") ELSE FIELD("{{field:${ENTITY_REFERENCE_ID}:entity_score}}") END FROM "{{form:${ENTITY_REFERENCE_ID}}}" WHERE submission_ref_id = JSON_UNQUOTE(JSON_EXTRACT(${field('child_entity')}, '$[0].submission_ref_id')))`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    previousQuery: [
      'UPDATE FORM "{{form}}"',
      `SET FIELD("{{field:child_entity_score}}") = (SELECT FIELD("{{field:${ENTITY_REFERENCE_ID}:entity_score}}") FROM "{{form:${ENTITY_REFERENCE_ID}}}" WHERE submission_ref_id = JSON_UNQUOTE(JSON_EXTRACT(${field('child_entity')}, '$[0].submission_ref_id')))`,
      'WHERE submission_id = @submission_id',
    ].join('\n'),
    tooltip: 'Copies the higher of the child Entity Score and the child Rolled-up Score, so risk continues upstream.',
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

export const ENTITY_STARTER_PACKS = [
  { pack_id: 'PACK-IT', pack_name: 'IT risk', pack_kind: 'IT risk', description: 'Starter pack for asset and application entities.' },
  { pack_id: 'PACK-OPS', pack_name: 'Operational risk', pack_kind: 'Operational risk', description: 'Starter pack for process, department, and business unit entities.' },
  { pack_id: 'PACK-VENDOR', pack_name: 'Vendor risk', pack_kind: 'Vendor risk', description: 'Starter pack for vendor entities.' },
  { pack_id: 'PACK-BCP', pack_name: 'Continuity', pack_kind: 'Continuity', description: 'Starter pack for critical process or location entities.' },
] as const;

export const ENTITY_STARTER_TYPES = [
  { entity_type_id: 'TYPE-COMPANY', entity_type_name: 'Company', entity_category: 'Company', description: 'The organisation as a whole.' },
  { entity_type_id: 'TYPE-DEPT', entity_type_name: 'Department', entity_category: 'Department', description: 'A department inside the organisation.' },
  { entity_type_id: 'TYPE-BU', entity_type_name: 'Business Unit', entity_category: 'Business Unit', description: 'A business unit.' },
  { entity_type_id: 'TYPE-PROCESS', entity_type_name: 'Process', entity_category: 'Process', description: 'A business or operational process.' },
  { entity_type_id: 'TYPE-LOCATION', entity_type_name: 'Location', entity_category: 'Location', description: 'A site or location.' },
  { entity_type_id: 'TYPE-APP', entity_type_name: 'Application', entity_category: 'Application', description: 'A business application.' },
  { entity_type_id: 'TYPE-ASSET', entity_type_name: 'Asset', entity_category: 'Asset', description: 'An asset. An Asset Register record can be linked as this entity.' },
  { entity_type_id: 'TYPE-VENDOR', entity_type_name: 'Vendor', entity_category: 'Vendor', description: 'A third party or vendor.' },
] as const;

export const ENTITY_STARTER_GROUPS = [
  { entity_group_id: 'GROUP-IT', entity_group_name: 'IT risk', description: 'Application and asset entities.', rollup_method: 'Highest', typeIds: ['TYPE-APP', 'TYPE-ASSET'], packIds: ['PACK-IT'] },
  { entity_group_id: 'GROUP-OPS', entity_group_name: 'Operational risk', description: 'Organisation, process, and location entities.', rollup_method: 'Highest', typeIds: ['TYPE-COMPANY', 'TYPE-DEPT', 'TYPE-BU', 'TYPE-PROCESS', 'TYPE-LOCATION'], packIds: ['PACK-OPS'] },
  { entity_group_id: 'GROUP-VENDOR', entity_group_name: 'Vendor risk', description: 'Vendor entities.', rollup_method: 'Highest', typeIds: ['TYPE-VENDOR'], packIds: ['PACK-VENDOR'] },
  { entity_group_id: 'GROUP-BCP', entity_group_name: 'Continuity', description: 'Critical process, location, and application entities.', rollup_method: 'Highest', typeIds: ['TYPE-PROCESS', 'TYPE-LOCATION', 'TYPE-APP'], packIds: ['PACK-BCP'] },
] as const;

export const ENTITY_STARTER_TIERS = [
  { tier_id: 'TIER-BUSINESS', tier_name: 'Business', tier_level: '1', description: 'Organisation, department, process, location, and vendor classes.' },
  { tier_id: 'TIER-APPLICATION', tier_name: 'Application', tier_level: '2', description: 'Application classes.' },
  { tier_id: 'TIER-ASSET', tier_name: 'Asset', tier_level: '3', description: 'Asset classes.' },
] as const;

export const ENTITY_STARTER_CLASS_SCOPE: Record<string, { tierId: string; parentId?: string; isRoot: 'Yes' | 'No' }> = {
  'TYPE-COMPANY': { tierId: 'TIER-BUSINESS', isRoot: 'Yes' },
  'TYPE-DEPT': { tierId: 'TIER-BUSINESS', parentId: 'TYPE-COMPANY', isRoot: 'No' },
  'TYPE-BU': { tierId: 'TIER-BUSINESS', parentId: 'TYPE-COMPANY', isRoot: 'No' },
  'TYPE-PROCESS': { tierId: 'TIER-BUSINESS', parentId: 'TYPE-DEPT', isRoot: 'No' },
  'TYPE-LOCATION': { tierId: 'TIER-BUSINESS', parentId: 'TYPE-COMPANY', isRoot: 'No' },
  'TYPE-APP': { tierId: 'TIER-APPLICATION', isRoot: 'Yes' },
  'TYPE-ASSET': { tierId: 'TIER-ASSET', isRoot: 'Yes' },
  'TYPE-VENDOR': { tierId: 'TIER-BUSINESS', isRoot: 'Yes' },
};

export const ENTITY_STARTER_FILTERS = [
  {
    filter_id: 'FILTER-CRITICAL-ASSET',
    filter_name: 'Critical assets',
    description: 'Creates one entity for each Asset Register record whose Asset Criticality is Critical. The entity refers to that asset. The asset record is not changed except for the Scoped Entities link.',
    source_form: 'Asset Register',
    filter_field: 'Asset Criticality',
    filter_operator: 'equals',
    filter_value: 'Critical',
    filter_active: 'Yes',
  },
] as const;

export const ENTITY_TYPE_PACK_IDS: Record<string, readonly string[]> = {
  'TYPE-COMPANY': ['PACK-OPS'],
  'TYPE-DEPT': ['PACK-OPS'],
  'TYPE-BU': ['PACK-OPS'],
  'TYPE-PROCESS': ['PACK-OPS', 'PACK-BCP'],
  'TYPE-LOCATION': ['PACK-OPS', 'PACK-BCP'],
  'TYPE-APP': ['PACK-IT', 'PACK-BCP'],
  'TYPE-ASSET': ['PACK-IT'],
  'TYPE-VENDOR': ['PACK-VENDOR'],
};

export function isEntityManagementReference(referenceId: unknown): boolean {
  return (ENTITY_MANAGEMENT_REFERENCE_IDS as readonly string[]).includes(String(referenceId));
}

export function entityManagementForm(referenceId: string): EntityFormSpec {
  const form = ENTITY_MANAGEMENT_FORMS.find((item) => item.referenceId === referenceId);
  if (!form) throw new Error(`Unknown Entity Management form ${referenceId}`);
  return form;
}
