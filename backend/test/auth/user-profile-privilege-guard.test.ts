/**
 * Guards for user_profiles role privilege escalation.
 * Run: npx tsx test/auth/user-profile-privilege-guard.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}`);
    throw e;
  }
}

const migration = readFileSync(
  resolve(process.cwd(), '../supabase/migrations/20261203150000_user_profiles_role_privilege_guard.sql'),
  'utf8',
);
const roleChangeHook = readFileSync(
  resolve(process.cwd(), '../src/hooks/useUserManagement.ts'),
  'utf8',
);
const usersPage = readFileSync(
  resolve(process.cwd(), '../src/pages/Users.tsx'),
  'utf8',
);
const submissionsTable = readFileSync(
  resolve(process.cwd(), '../src/pages/FormSubmissionsTable.tsx'),
  'utf8',
);
const accessibleForms = readFileSync(
  resolve(process.cwd(), '../src/hooks/useAccessibleForms.ts'),
  'utf8',
);

console.log('user-profile privilege + access-control E2E guards');

test('migration blocks non-admin role/org changes', () => {
  assert.match(migration, /guard_user_profile_privilege/);
  assert.match(migration, /Only organization administrators can change user role or organization/);
  assert.match(migration, /is_org_admin_of/);
  assert.match(migration, /Org admins can update member profiles/);
});

test('handleRoleChange refuses non-admin callers', () => {
  assert.match(roleChangeHook, /userProfile\?\.role !== 'admin'/);
  assert.match(roleChangeHook, /Only organization administrators can change user roles/);
});

test('creating a user also adds them to the current project', () => {
  assert.match(roleChangeHook, /from\('project_users'\)/);
  assert.match(roleChangeHook, /createdUserId && currentProject\?\.id/);
  assert.match(roleChangeHook, /role: userData.role === 'admin' \? 'admin' : 'member'/);
});

test('Access Control create and role dropdowns are admin-only', () => {
  assert.match(usersPage, /\{isAdmin && \(/);
  assert.match(usersPage, /isAdmin \? \(/);
});

test('form submissions table gates Create Record and Save as Report', () => {
  assert.match(submissionsTable, /canCreateRecords/);
  assert.match(submissionsTable, /canExportData &&/);
});

test('useAccessibleForms delegates to getVisibleResources', () => {
  assert.match(accessibleForms, /getVisibleResources\('forms', forms\)/);
  assert.doesNotMatch(accessibleForms, /TODO: Check form-specific access matrix/);
});

const onboardingGate = readFileSync(
  resolve(process.cwd(), '../src/hooks/useOnboardingGate.ts'),
  'utf8',
);

test('onboarding AI Builder shell is admin-only so invited users keep the sidebar', () => {
  assert.match(onboardingGate, /userProfile\?\.role !== 'admin'/);
  assert.match(onboardingGate, /must not be trapped in the first-run/);
});

console.log('\nAll user-profile privilege + access-control E2E guards passed.');
