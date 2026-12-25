/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/statusBadge.test.ts
 */
import assert from 'node:assert/strict';
import {
  contrastText,
  normalizeStatusKey,
  activeInactiveBadgeClass,
  formDisplayStatus,
  semanticStatusClass,
  statusBadgeAppearance,
} from '@/lib/statusBadge';

assert.equal(normalizeStatusKey('In Progress'), 'inprogress');
assert.equal(normalizeStatusKey('On-Track'), 'ontrack');
assert.equal(normalizeStatusKey('Pending'), 'pending');

assert.match(semanticStatusClass('Completed'), /emerald/);
assert.match(semanticStatusClass('Active'), /bg-emerald-500/);
assert.match(semanticStatusClass('Inactive'), /bg-red-500/);
assert.match(activeInactiveBadgeClass('active'), /emerald/);
assert.match(activeInactiveBadgeClass('Inactive'), /red/);
assert.match(activeInactiveBadgeClass('archived'), /secondary/);
assert.equal(formDisplayStatus('active'), 'active');
assert.equal(formDisplayStatus('draft'), 'active');
assert.equal(formDisplayStatus('inactive'), 'inactive');
assert.equal(formDisplayStatus('archived'), 'inactive');
assert.equal(formDisplayStatus(null), 'active');
assert.match(semanticStatusClass('Inprogress'), /amber/);
assert.match(semanticStatusClass('In Progress'), /amber/);
assert.match(semanticStatusClass('Pending'), /orange/);
assert.match(semanticStatusClass('Rejected'), /red/);
assert.match(semanticStatusClass('Draft'), /slate/);

const colored = statusBadgeAppearance('Anything', '#22c55e');
assert.equal(colored.style?.backgroundColor, '#22c55e');
assert.equal(colored.style?.color, contrastText('#22c55e'));

const semantic = statusBadgeAppearance('Completed');
assert.match(semantic.className, /emerald/);
assert.equal(semantic.style, undefined);

console.log('statusBadge tests passed');
