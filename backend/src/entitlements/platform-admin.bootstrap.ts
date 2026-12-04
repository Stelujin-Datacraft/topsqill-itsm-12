import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { isMissingSchemaError } from './entitlements.service';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type PlatformAdminClient = {
  from: (table: string) => any;
};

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

function ilikeExact(email: string): string {
  return email.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

export async function ensurePlatformAdmins(
  db: PlatformAdminClient,
  emails: string[],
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
      note: 'Seeded from PLATFORM_ADMIN_EMAILS',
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

/**
 * Vendor operators (not customer org admins) who may open Subscriptions.
 * Add-only: removing an email from env does not revoke an existing row.
 */
@Injectable()
export class PlatformAdminBootstrap implements OnModuleInit {
  private readonly logger = new Logger(PlatformAdminBootstrap.name);

  constructor(private readonly supabase: SupabaseService) {}

  async onModuleInit(): Promise<void> {
    const emails = parsePlatformAdminEmails(process.env.PLATFORM_ADMIN_EMAILS);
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
