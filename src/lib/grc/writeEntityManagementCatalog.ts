import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ENTITY_CALCULATIONS,
  ENTITY_CHILD_LINKS,
  ENTITY_CROSS_LINKS,
  ENTITY_MANAGEMENT_FORMS,
  ENTITY_ROLE_SPECS,
  ENTITY_STARTER_GROUPS,
  ENTITY_STARTER_ASSESSMENTS,
  ENTITY_STARTER_QUESTIONS,
  PREVIOUS_ASSESSMENT_DESCRIPTIONS,
  ENTITY_GROUP_ASSESSMENTS,
  PREVIOUS_ENTITY_PAGE_NAMES,
  RETIRED_ENTITY_FIELDS,
  RETIRED_ENTITY_FORMS,
  PREVIOUS_ROLLUP_METHOD_OPTIONS,
  ANSWER_RATING_OPTIONS,
} from './entityManagementCatalog';

const catalog = {
  forms: ENTITY_MANAGEMENT_FORMS,
  links: ENTITY_CROSS_LINKS,
  childLinks: ENTITY_CHILD_LINKS,
  calculations: ENTITY_CALCULATIONS,
  roles: ENTITY_ROLE_SPECS,
  groups: ENTITY_STARTER_GROUPS,
  assessments: ENTITY_STARTER_ASSESSMENTS,
  questions: ENTITY_STARTER_QUESTIONS,
  previousAssessmentDescriptions: PREVIOUS_ASSESSMENT_DESCRIPTIONS,
  groupAssessments: ENTITY_GROUP_ASSESSMENTS,
  previousPages: PREVIOUS_ENTITY_PAGE_NAMES,
  retiredForms: RETIRED_ENTITY_FORMS,
  retiredFields: RETIRED_ENTITY_FIELDS,
  previousRollupOptions: PREVIOUS_ROLLUP_METHOD_OPTIONS,
  answerRatingOptions: ANSWER_RATING_OPTIONS,
};

writeFileSync(
  resolve('backend/src/grc/entity-management.catalog.json'),
  `${JSON.stringify(catalog, null, 2)}\n`,
);
