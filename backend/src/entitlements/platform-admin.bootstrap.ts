import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { isMissingSchemaError } from './entitlements.service';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type PlatformAdminClient = {
  from: (table: string) => any;
};

export const BUILTIN_PLATFORM_ADMIN_EMAILS = ['contact@topsqill.com'];

export function parsePlatformAdminEmails(raw: string | undefined | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const part of raw.split(/[,;\s]+/)) {
    const email = part.trim().toLowerCase();
    if (!email || !EMAIL_RE.test(email)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    emails.push(email);
  }
  return emails;
}

export function platformAdminSeedEmails(raw: string | undefined | null): string[] {
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const email of [...parsePlatformAdminEmails(raw), ...BUILTIN_PLATFORM_ADMIN_EMAILS]) {
    if (seen.has(email)) continue;
    seen.add(email);
    emails.push(email);
  }
  return emails;
}

function ilikeExact(email: string): string {
  return email.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

export async function ensurePlatformAdmins(
  db: PlatformAdminClient,
  emails: string[],
  note = 'Seeded from PLATFORM_ADMIN_EMAILS',
): Promise<{ added: string[]; already: string[]; missing: string[] }> {
  const added: string[] = [];
  const already: string[] = [];
  const missing: string[] = [];

  for (const email of emails) {
    const profile = await db.from('user_profiles').select('id, email').ilike('email', ilikeExact(email)).maybeSingle();
    if (profile.error) {
      if (isMissingSchemaError(profile.error)) {
        missing.push(email);
        continue;
      }
      throw new Error(profile.error.message);
    }
    if (!profile.data?.id) {
      missing.push(email);
      continue;
    }

    const existing = await db.from('platform_admins').select('user_id').eq('user_id', profile.data.id).maybeSingle();
    if (existing.error) {
      if (isMissingSchemaError(existing.error)) {
        missing.push(email);
        continue;
      }
      throw new Error(existing.error.message);
    }
    if (existing.data?.user_id) {
      already.push(email);
      continue;
    }

    const inserted = await db.from('platform_admins').insert({
      user_id: profile.data.id,
      note,
    });
    if (inserted?.error) {
      if (inserted.error.code === '23505') {
        already.push(email);
        continue;
      }
      if (isMissingSchemaError(inserted.error)) {
        missing.push(email);
        continue;
      }
      throw new Error(inserted.error.message);
    }
    added.push(email);
  }

  return { added, already, missing };
}

export type DirectoryProfile = {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  role: string | null;
  status: string | null;
  organization_id: string | null;
};

export type DirectoryAdmin = { user_id: string; added_at: string; note: string };
export type DirectoryOrg = { id: string; name: string };

/** Org members for the Operators tab. Creating a user never sets isPlatformAdmin. */
export function mapDirectoryUsers(
  profiles: DirectoryProfile[],
  admins: DirectoryAdmin[],
  orgs: DirectoryOrg[],
) {
  const adminById = new Map(admins.map((row) => [row.user_id, row]));
  const orgById = new Map(orgs.map((row) => [row.id, row.name]));
  return profiles.map((row) => {
    const admin = adminById.get(row.id);
    return {
      userId: row.id,
      email: row.email,
      name: [row.first_name, row.last_name].filter(Boolean).join(' ') || null,
      role: row.role,
      status: row.status,
      organizationId: row.organization_id,
      organizationName: row.organization_id ? orgById.get(row.organization_id) || null : null,
      isPlatformAdmin: Boolean(admin),
      addedAt: admin?.added_at || null,
      note: admin?.note || null,
    };
  });
}

export async function addPlatformAdminByEmail(
  db: PlatformAdminClient,
  email: string,
  note = 'Added as platform operator',
): Promise<{ userId: string; email: string; added: boolean }> {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized || !EMAIL_RE.test(normalized)) {
    throw new Error('A valid email is required');
  }
  const result = await ensurePlatformAdmins(db, [normalized], note);
  if (result.missing.includes(normalized)) {
    throw new Error(`No user account for ${normalized}. Create the account first.`);
  }
  const profile = await db.from('user_profiles').select('id, email').ilike('email', ilikeExact(normalized)).maybeSingle();
  if (profile.error) throw new Error(profile.error.message);
  if (!profile.data?.id) {
    throw new Error(`No user account for ${normalized}. Create the account first.`);
  }
  return { userId: profile.data.id, email: normalized, added: result.added.includes(normalized) };
}

export async function removePlatformAdmin(
  db: PlatformAdminClient,
  userId: string,
): Promise<{ userId: string; email: string | null; removed: boolean }> {
  const id = String(userId || '').trim();
  if (!id) {
    throw new Error('A user id is required');
  }

  const existing = await db.from('platform_admins').select('user_id').eq('user_id', id).maybeSingle();
  if (existing.error) throw new Error(existing.error.message);
  if (!existing.data?.user_id) {
    throw new Error('That user is not a platform admin');
  }

  const listed = await db.from('platform_admins').select('user_id');
  if (listed.error) throw new Error(listed.error.message);
  const count = Array.isArray(listed.data) ? listed.data.length : 0;
  if (count <= 1) {
    throw new Error('Cannot revoke the last platform admin');
  }

  const deleted = await db.from('platform_admins').delete().eq('user_id', id);
  if (deleted?.error) throw new Error(deleted.error.message);

  const profile = await db.from('user_profiles').select('id, email').eq('id', id).maybeSingle();
  if (profile.error) throw new Error(profile.error.message);
  return { userId: id, email: profile.data?.email || null, removed: true };
}

/**
 * Vendor operators (not customer org admins) who may open Subscriptions.
 * Env/bootstrap is add-only: removing an email from env does not revoke an existing row.
 * Operators can still revoke a row from Subscriptions (except the last operator).
 */
@Injectable()
export class PlatformAdminBootstrap implements OnModuleInit {
  private readonly logger = new Logger(PlatformAdminBootstrap.name);

  constructor(private readonly supabase: SupabaseService) {}

  async onModuleInit(): Promise<void> {
    const emails = platformAdminSeedEmails(process.env.PLATFORM_ADMIN_EMAILS);
    if (!emails.length) {
      this.logger.log('PLATFORM_ADMIN_EMAILS is empty; not seeding platform admins.');
      return;
    }

    try {
      const result = await ensurePlatformAdmins(this.supabase.getServiceClient() as unknown as PlatformAdminClient, emails);
      if (result.missing.length) {
        this.logger.warn(
          `No user_profiles row for platform admin email(s): ${result.missing.join(', ')}. Create the account first, then restart.`,
        );
      }
      if (result.added.length) {
        this.logger.log(`Seeded platform admin(s): ${result.added.join(', ')}`);
      }
      if (result.already.length) {
        this.logger.log(`Platform admin(s) already present: ${result.already.join(', ')}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Could not seed platform admins: ${message}`);
    }
  }
}
