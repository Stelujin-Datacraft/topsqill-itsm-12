import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ENTITY_CALCULATIONS,
  ENTITY_CHILD_LINKS,
  ENTITY_CROSS_LINKS,
  ENTITY_MANAGEMENT_FORMS,
  ENTITY_ROLE_SPECS,
  ENTITY_STARTER_PACKS,
  ENTITY_STARTER_TYPES,
  ENTITY_STARTER_GROUPS,
  ENTITY_STARTER_TIERS,
  ENTITY_STARTER_FILTERS,
  ENTITY_STARTER_CLASS_SCOPE,
  ENTITY_TYPE_PACK_IDS,
  PREVIOUS_ENTITY_PAGE_NAMES,
  PREVIOUS_ROLLUP_METHOD_OPTIONS,
} from './entityManagementCatalog';

const catalog = {
  forms: ENTITY_MANAGEMENT_FORMS,
  links: ENTITY_CROSS_LINKS,
  childLinks: ENTITY_CHILD_LINKS,
  calculations: ENTITY_CALCULATIONS,
  roles: ENTITY_ROLE_SPECS,
  packs: ENTITY_STARTER_PACKS,
  types: ENTITY_STARTER_TYPES,
  groups: ENTITY_STARTER_GROUPS,
  tiers: ENTITY_STARTER_TIERS,
  filters: ENTITY_STARTER_FILTERS,
  classScope: ENTITY_STARTER_CLASS_SCOPE,
  typePacks: ENTITY_TYPE_PACK_IDS,
  previousPages: PREVIOUS_ENTITY_PAGE_NAMES,
  previousRollupOptions: PREVIOUS_ROLLUP_METHOD_OPTIONS,
};

writeFileSync(
  resolve('backend/src/grc/entity-management.catalog.json'),
  `${JSON.stringify(catalog, null, 2)}\n`,
);
