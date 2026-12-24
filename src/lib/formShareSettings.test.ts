/**
 * Run: npx tsx --tsconfig tsconfig.app.json src/lib/formShareSettings.test.ts
 */
import assert from 'node:assert/strict';
import { parseShareSettings } from '@/lib/formShareSettings';

const clean = {
  allowPublicAccess: false,
  sharedUsers: [],
  submissionsDefaultReportId: 'report-1',
};

assert.deepEqual(parseShareSettings(clean), clean);
assert.deepEqual(parseShareSettings(JSON.stringify(clean)), clean);
assert.deepEqual(parseShareSettings(JSON.stringify(JSON.stringify(clean))), clean);

const spread = {
  ...(JSON.stringify({ allowPublicAccess: false, sharedUsers: [] }) as unknown as Record<string, string>),
  submissionsDefaultReportId: 'report-2',
};
const recovered = parseShareSettings(spread);
assert.equal(recovered.submissionsDefaultReportId, 'report-2');
assert.equal(recovered.allowPublicAccess, false);
assert.deepEqual(recovered.sharedUsers, []);
assert.equal(Object.keys(recovered).some((key) => /^\d+$/.test(key)), false);

const recoveredFromString = parseShareSettings(JSON.stringify(spread));
assert.equal(recoveredFromString.submissionsDefaultReportId, 'report-2');
assert.equal(Object.keys(recoveredFromString).some((key) => /^\d+$/.test(key)), false);

assert.deepEqual(parseShareSettings(null), { allowPublicAccess: false, sharedUsers: [] });
assert.deepEqual(parseShareSettings('not-json'), { allowPublicAccess: false, sharedUsers: [] });

console.log('formShareSettings tests passed');
