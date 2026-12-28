/**
 *   npx tsx test/entitlements/platform-admin-bootstrap.test.ts
 */
import assert from 'node:assert/strict';
import {
  addPlatformAdminByEmail,
  ensurePlatformAdmins,
  mapDirectoryUsers,
  parsePlatformAdminEmails,
  platformAdminSeedEmails,
  removePlatformAdmin,
} from '../../src/entitlements/platform-admin.bootstrap';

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
  const deletes: string[] = [];
  const idByEmail = profiles;
  const emailById = Object.fromEntries(Object.entries(profiles).map(([email, id]) => [id, email]));
  return {
    inserts,
    deletes,
    from(table: string) {
      return {
        select() {
          const listed = {
            data: table === 'platform_admins' ? [...admins].map((user_id) => ({ user_id })) : [],
            error: null as { message: string } | null,
            ilike(_col: string, email: string) {
              return {
                async maybeSingle() {
                  const id = idByEmail[email.toLowerCase()];
                  return { data: id ? { id, email } : null, error: null };
                },
              };
            },
            eq(_col: string, value: string) {
              return {
                async maybeSingle() {
                  if (table === 'user_profiles') {
                    const email = emailById[value];
                    return { data: email ? { id: value, email } : null, error: null };
                  }
                  return { data: admins.has(value) ? { user_id: value } : null, error: null };
                },
              };
            },
            then(resolve: (value: { data: unknown; error: null }) => unknown, reject?: (reason: unknown) => unknown) {
              return Promise.resolve({ data: listed.data, error: null }).then(resolve, reject);
            },
          };
          return listed;
        },
        async insert(row: { user_id: string; note: string }) {
          inserts.push(row);
          admins.add(row.user_id);
          return { error: null };
        },
        delete() {
          return {
            eq(_col: string, userId: string) {
              deletes.push(userId);
              admins.delete(userId);
              return Promise.resolve({ error: null });
            },
          };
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

  await test('always seeds contact@topsqill.com plus env emails', () => {
    assert.deepEqual(platformAdminSeedEmails('ops@topsqill.com'), [
      'ops@topsqill.com',
      'contact@topsqill.com',
    ]);
    assert.deepEqual(platformAdminSeedEmails(''), ['contact@topsqill.com']);
    assert.deepEqual(platformAdminSeedEmails('contact@topsqill.com'), ['contact@topsqill.com']);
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

  await test('addPlatformAdminByEmail inserts a signed-up user', async () => {
    const db = fakeDb({
      profiles: { 'contact@topsqill.com': 'u-contact' },
    });
    const added = await addPlatformAdminByEmail(db, 'contact@topsqill.com', 'Requested');
    assert.equal(added.userId, 'u-contact');
    assert.equal(added.added, true);
    assert.equal((db.inserts[0] as { note: string }).note, 'Requested');
  });

  await test('addPlatformAdminByEmail rejects unknown emails', async () => {
    const db = fakeDb({ profiles: {} });
    await assert.rejects(
      () => addPlatformAdminByEmail(db, 'nobody@topsqill.com'),
      /No user account/,
    );
  });

  await test('removePlatformAdmin deletes a row when another operator remains', async () => {
    const db = fakeDb({
      profiles: { 'ops@topsqill.com': 'u-ops', 'contact@topsqill.com': 'u-contact' },
      admins: new Set(['u-ops', 'u-contact']),
    });
    const result = await removePlatformAdmin(db, 'u-ops');
    assert.equal(result.removed, true);
    assert.equal(result.email, 'ops@topsqill.com');
    assert.deepEqual(db.deletes, ['u-ops']);
  });

  await test('removePlatformAdmin refuses the last operator', async () => {
    const db = fakeDb({
      profiles: { 'contact@topsqill.com': 'u-contact' },
      admins: new Set(['u-contact']),
    });
    await assert.rejects(() => removePlatformAdmin(db, 'u-contact'), /last platform admin/);
    assert.equal(db.deletes.length, 0);
  });

  await test('removePlatformAdmin rejects unknown operators', async () => {
    const db = fakeDb({
      profiles: { 'ops@topsqill.com': 'u-ops' },
      admins: new Set(['u-contact']),
    });
    await assert.rejects(() => removePlatformAdmin(db, 'u-ops'), /not a platform admin/);
  });

  await test('mapDirectoryUsers marks only existing platform admins', () => {
    const users = mapDirectoryUsers(
      [
        {
          id: 'u-contact',
          email: 'contact@topsqill.com',
          first_name: 'Contact',
          last_name: 'Topsqill',
          role: 'admin',
          status: 'active',
          organization_id: 'org-1',
        },
        {
          id: 'u-member',
          email: 'member@topsqill.com',
          first_name: 'Org',
          last_name: 'User',
          role: 'admin',
          status: 'active',
          organization_id: 'org-1',
        },
      ],
      [{ user_id: 'u-contact', added_at: '2026-12-18', note: 'Seeded' }],
      [{ id: 'org-1', name: 'Topsqill Pvt Ltd' }],
    );
    assert.equal(users[0].isPlatformAdmin, true);
    assert.equal(users[1].isPlatformAdmin, false);
    assert.equal(users[1].organizationName, 'Topsqill Pvt Ltd');
  });

  console.log('\nAll platform admin bootstrap tests passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
