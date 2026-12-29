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
  ENTITY_TYPE_PACK_IDS,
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
  typePacks: ENTITY_TYPE_PACK_IDS,
};

writeFileSync(
  resolve('backend/src/grc/entity-management.catalog.json'),
  `${JSON.stringify(catalog, null, 2)}\n`,
);
