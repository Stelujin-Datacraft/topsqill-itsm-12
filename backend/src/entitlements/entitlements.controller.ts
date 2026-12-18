import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Inject, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { EntitlementsService, isMissingSchemaError, platformOperatorAccess } from './entitlements.service';
import { addPlatformAdminByEmail, mapDirectoryUsers, removePlatformAdmin } from './platform-admin.bootstrap';
import { PlatformAdminGuard } from './platform-admin.guard';
import { SolutionGrantsService } from './solution-grants.service';
import {
  parseApplyPlan,
  parsePlan,
  parseSetEntitlement,
  parseSetSolutionCatalog,
  parseSetSolutionGrant,
  requireModule,
  requireReason,
  requireUuid,
} from './platform-validation';

@Controller('entitlements')
export class EntitlementsController {
  constructor(
    @Inject(EntitlementsService) private readonly entitlements: EntitlementsService,
    @Inject(SolutionGrantsService) private readonly solutions: SolutionGrantsService,
  ) {}

  /** What the signed-in user's organisation may use; drives sidebar locks and module pages. */
  @Get('me')
  async me(@Req() req: any) {
    const userId: string = req.user.id;
    const [organizationId, isPlatformAdmin] = await Promise.all([
      this.entitlements.getOrgIdForUser(userId),
      this.entitlements.isPlatformAdmin(userId),
    ]);
    if (!organizationId) throw new ForbiddenException('Your account is not linked to an organisation');
    if (isPlatformAdmin) {
      return {
        ...platformOperatorAccess(organizationId),
        usage: {},
        isPlatformAdmin: true,
        solutionGrantsEnforced: false,
        solutionGrants: [],
        hiddenFormIds: [],
        readOnlyFormIds: [],
      };
    }
    const [access, usage, solutions] = await Promise.all([
      this.entitlements.getOrgAccess(organizationId),
      this.entitlements.usageThisMonth(organizationId),
      this.solutions.getOrgSolutionAccess(organizationId),
    ]);
    return {
      ...access,
      usage,
      isPlatformAdmin,
      solutionGrantsEnforced: solutions.enforced,
      solutionGrants: solutions.grants,
      hiddenFormIds: solutions.hiddenFormIds,
      readOnlyFormIds: solutions.readOnlyFormIds,
    };
  }
}

@Controller('platform')
@UseGuards(PlatformAdminGuard)
export class PlatformController {
  constructor(
    @Inject(EntitlementsService) private readonly entitlements: EntitlementsService,
    @Inject(SolutionGrantsService) private readonly solutions: SolutionGrantsService,
    @Inject(SupabaseService) private readonly supabase: SupabaseService,
  ) {}

  private db() {
    return this.supabase.getServiceClient();
  }

  private static check<T>(result: { data: T; error: { message: string; code?: string } | null }): T {
    if (result.error) {
      if (isMissingSchemaError(result.error)) {
        throw new ForbiddenException('Subscriptions are not set up yet. Apply the module entitlements migration.');
      }
      throw new ForbiddenException(result.error.message);
    }
    return result.data;
  }

  @Get('admins')
  async listAdmins() {
    const rows = PlatformController.check(
      await this.db().from('platform_admins').select('user_id, added_at, note').order('added_at'),
    ) as { user_id: string; added_at: string; note: string }[] | null;
    const list = rows || [];
    const ids = list.map((row) => row.user_id);
    const profiles = ids.length
      ? (PlatformController.check(
          await this.db().from('user_profiles').select('id, email, first_name, last_name').in('id', ids),
        ) as { id: string; email: string; first_name: string | null; last_name: string | null }[] | null)
      : [];
    const byId = new Map((profiles || []).map((row) => [row.id, row]));
    return list.map((row) => {
      const profile = byId.get(row.user_id);
      return {
        userId: row.user_id,
        addedAt: row.added_at,
        note: row.note,
        email: profile?.email || null,
        name: [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || null,
      };
    });
  }

  @Post('admins')
  async addAdmin(@Req() req: any, @Body() body: Record<string, unknown>) {
    const email = String(body?.email || '').trim().toLowerCase();
    const note = String(body?.note || '').trim() || `Added by ${req.user?.id || 'platform admin'}`;
    try {
      return await addPlatformAdminByEmail(this.db(), email, note);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : String(error));
    }
  }

  @Delete('admins/:userId')
  async removeAdmin(@Param('userId') userId: string) {
    try {
      const result = await removePlatformAdmin(this.db(), requireUuid(userId, 'userId'));
      this.entitlements.invalidate();
      return result;
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : String(error));
    }
  }

  /** Organisation members a platform operator can grant. Creating a user does not make them a platform admin. */
  @Get('users')
  async listUsers(@Req() req: any, @Query('orgId') orgId?: string) {
    const db = this.db();
    let organizationId: string | null = null;
    if (orgId && orgId !== 'all') {
      organizationId = requireUuid(orgId, 'orgId');
    } else if (orgId !== 'all') {
      organizationId = await this.entitlements.getOrgIdForUser(req.user.id);
    }

    let profilesQuery = db
      .from('user_profiles')
      .select('id, email, first_name, last_name, role, status, organization_id');
    if (organizationId) {
      profilesQuery = profilesQuery.eq('organization_id', organizationId);
    }
    const profiles = PlatformController.check(
      await profilesQuery.order('email').limit(500),
    ) as {
      id: string;
      email: string | null;
      first_name: string | null;
      last_name: string | null;
      role: string | null;
      status: string | null;
      organization_id: string | null;
    }[] | null;

    const admins = PlatformController.check(
      await db.from('platform_admins').select('user_id, added_at, note'),
    ) as { user_id: string; added_at: string; note: string }[] | null;

    const orgIds = [...new Set((profiles || []).map((row) => row.organization_id).filter((id): id is string => Boolean(id)))];
    const orgs = orgIds.length
      ? (PlatformController.check(
          await db.from('organizations').select('id, name').in('id', orgIds),
        ) as { id: string; name: string }[] | null)
      : [];

    return {
      organizationId,
      users: mapDirectoryUsers(profiles || [], admins || [], orgs || []),
    };
  }

  @Get('overview')
  async overview() {
    const db = this.db();
    const periodStart = new Date();
    periodStart.setUTCDate(1);
    const [modules, plans, orgs, subscriptions, entitlements, usage, catalog, grants, projects] = await Promise.all([
      db.from('platform_modules').select('*').order('sort_order'),
      db.from('platform_plans').select('*').order('sort_order'),
      db.from('organizations').select('id, name, status, created_at').order('name'),
      db.from('org_subscriptions').select('*'),
      db.from('org_entitlements').select('*'),
      db.from('module_usage_counters').select('*').eq('period_start', periodStart.toISOString().slice(0, 10)),
      db.from('solutions').select('id, name, description, color, organization_id, project_id, is_catalog').eq('is_catalog', true).order('name'),
      db.from('org_solution_grants').select('*'),
      db.from('projects').select('id, name, organization_id, created_at').order('created_at'),
    ]);
    return {
      modules: PlatformController.check(modules),
      plans: PlatformController.check(plans),
      organizations: PlatformController.check(orgs),
      subscriptions: PlatformController.check(subscriptions),
      entitlements: PlatformController.check(entitlements),
      usage: PlatformController.check(usage),
      catalogSolutions: isMissingSchemaError(catalog.error) ? [] : PlatformController.check(catalog),
      solutionGrants: isMissingSchemaError(grants.error) ? [] : PlatformController.check(grants),
      projects: PlatformController.check(projects),
    };
  }

  @Get('solutions')
  async listSolutions() {
    return this.solutions.listCatalogCandidates();
  }

  @Put('solutions/:id/catalog')
  async setCatalog(@Req() req: any, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    const solutionId = requireUuid(id, 'id');
    const input = parseSetSolutionCatalog(body || {});
    await this.solutions.setCatalog(solutionId, input.isCatalog, req.user.id, input.reason);
    return { ok: true };
  }

  @Put('orgs/:orgId/solutions/:solutionId')
  async grantSolution(
    @Req() req: any,
    @Param('orgId') orgId: string,
    @Param('solutionId') solutionId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const organizationId = requireUuid(orgId, 'orgId');
    const catalogSolutionId = requireUuid(solutionId, 'solutionId');
    const input = parseSetSolutionGrant(body || {});
    const result = await this.solutions.grant({
      organizationId,
      catalogSolutionId,
      projectId: input.projectId,
      source: input.source,
      status: input.status,
      endsAt: input.endsAt,
      graceDays: input.graceDays,
      actorId: req.user.id,
      reason: input.reason,
    });
    this.entitlements.invalidate(organizationId);
    return result;
  }

  @Delete('orgs/:orgId/solutions/:solutionId')
  async revokeSolution(
    @Req() req: any,
    @Param('orgId') orgId: string,
    @Param('solutionId') solutionId: string,
    @Query('reason') reason: string,
  ) {
    const organizationId = requireUuid(orgId, 'orgId');
    const catalogSolutionId = requireUuid(solutionId, 'solutionId');
    await this.solutions.revoke(organizationId, catalogSolutionId, req.user.id, requireReason(reason));
    this.entitlements.invalidate(organizationId);
    return { ok: true };
  }

  @Put('plans/:key')
  async upsertPlan(@Req() req: any, @Param('key') key: string, @Body() body: Record<string, unknown>) {
    const plan = parsePlan(key, body || {});
    const applied = PlatformController.check(
      await this.db().rpc('platform_upsert_plan', {
        _key: plan.key,
        _name: plan.name,
        _description: plan.description,
        _modules: plan.modules,
        _limits: plan.limits,
        _active: plan.active,
        _apply_to_subscribers: plan.applyToSubscribers,
        _actor: req.user.id,
        _actor_source: 'console',
        _reason: plan.reason,
      }),
    );
    this.entitlements.invalidate();
    return { ok: true, organizationsUpdated: applied ?? 0 };
  }

  @Post('orgs/:orgId/plan')
  async applyPlan(@Req() req: any, @Param('orgId') orgId: string, @Body() body: Record<string, unknown>) {
    const organizationId = requireUuid(orgId, 'orgId');
    const input = parseApplyPlan(body || {});
    PlatformController.check(
      await this.db().rpc('platform_apply_plan', {
        _org_id: organizationId,
        _plan_key: input.planKey,
        _status: input.status,
        _period_end: input.periodEnd,
        _grace_days: input.graceDays,
        _actor: req.user.id,
        _source: 'console',
        _reason: input.reason,
      }),
    );
    this.entitlements.invalidate(organizationId);
    return { ok: true };
  }

  @Put('orgs/:orgId/modules/:module')
  async setEntitlement(
    @Req() req: any,
    @Param('orgId') orgId: string,
    @Param('module') module: string,
    @Body() body: Record<string, unknown>,
  ) {
    const organizationId = requireUuid(orgId, 'orgId');
    const moduleKey = requireModule(module);
    const input = parseSetEntitlement(body || {});
    PlatformController.check(
      await this.db().rpc('platform_set_entitlement', {
        _org_id: organizationId,
        _module: moduleKey,
        _source: input.source,
        _status: input.status,
        _ends_at: input.endsAt,
        _grace_days: input.graceDays,
        _limits: input.limits,
        _actor: req.user.id,
        _actor_source: 'console',
        _reason: input.reason,
      }),
    );
    this.entitlements.invalidate(organizationId);
    return { ok: true };
  }

  @Delete('orgs/:orgId/modules/:module')
  async removeEntitlement(
    @Req() req: any,
    @Param('orgId') orgId: string,
    @Param('module') module: string,
    @Query('reason') reason: string,
  ) {
    const organizationId = requireUuid(orgId, 'orgId');
    PlatformController.check(
      await this.db().rpc('platform_remove_entitlement', {
        _org_id: organizationId,
        _module: requireModule(module),
        _actor: req.user.id,
        _actor_source: 'console',
        _reason: requireReason(reason),
      }),
    );
    this.entitlements.invalidate(organizationId);
    return { ok: true };
  }

  @Get('audit')
  async audit(@Query('orgId') orgId?: string, @Query('limit') limit?: string) {
    let query = this.db()
      .from('entitlement_audit_log')
      .select('*')
      .order('occurred_at', { ascending: false })
      .limit(Math.min(Math.max(Number(limit) || 200, 1), 1000));
    if (orgId) query = query.eq('organization_id', requireUuid(orgId, 'orgId'));
    return PlatformController.check(await query);
  }
}
