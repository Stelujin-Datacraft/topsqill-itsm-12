/**
 *   npx tsx test/entitlements/platform-admin-bootstrap.test.ts
 */
import assert from 'node:assert/strict';
import { ensurePlatformAdmins, parsePlatformAdminEmails } from '../../src/entitlements/platform-admin.bootstrap';

function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(() => fn())
    .then(() => console.log(`  ✓ ${name}`))
    .catch((e) => {
      console.error(`  ✗ ${name}`);
      throw e;
    });
}

function fakeDb(opts: {
  profiles?: Record<string, string>;
  admins?: Set<string>;
}) {
  const profiles = opts.profiles || {};
  const admins = opts.admins || new Set<string>();
  const inserts: Record<string, unknown>[] = [];
  return {
    inserts,
    from(table: string) {
      return {
        select() {
          return {
            ilike(_col: string, email: string) {
              return {
                async maybeSingle() {
                  const id = profiles[email.toLowerCase()];
                  return { data: id ? { id, email } : null, error: null };
                },
              };
            },
            eq(_col: string, userId: string) {
              return {
                async maybeSingle() {
                  return { data: admins.has(userId) ? { user_id: userId } : null, error: null };
                },
              };
            },
          };
        },
        async insert(row: { user_id: string; note: string }) {
          inserts.push(row);
          admins.add(row.user_id);
          return { error: null };
        },
      };
    },
  };
}

async function main() {
  console.log('platform admin bootstrap');

  await test('parses comma, semicolon and whitespace emails', () => {
    assert.deepEqual(
      parsePlatformAdminEmails('A@X.com, b@x.com; C@X.com  a@x.com'),
      ['a@x.com', 'b@x.com', 'c@x.com'],
    );
  });

  await test('ignores blank and invalid tokens', () => {
    assert.deepEqual(parsePlatformAdminEmails(' , not-an-email, ok@topsqill.com '), ['ok@topsqill.com']);
    assert.deepEqual(parsePlatformAdminEmails(''), []);
    assert.deepEqual(parsePlatformAdminEmails(undefined), []);
  });

  await test('inserts missing platform admins and skips existing', async () => {
    const db = fakeDb({
      profiles: { 'ops@topsqill.com': 'u-ops', 'already@topsqill.com': 'u-already' },
      admins: new Set(['u-already']),
    });
    const result = await ensurePlatformAdmins(db, ['ops@topsqill.com', 'already@topsqill.com', 'missing@topsqill.com']);
    assert.deepEqual(result.added, ['ops@topsqill.com']);
    assert.deepEqual(result.already, ['already@topsqill.com']);
    assert.deepEqual(result.missing, ['missing@topsqill.com']);
    assert.equal(db.inserts.length, 1);
    assert.equal((db.inserts[0] as { user_id: string }).user_id, 'u-ops');
  });

  console.log('\nAll platform admin bootstrap tests passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
