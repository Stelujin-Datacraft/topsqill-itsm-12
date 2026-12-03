import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { EntitlementsService, isMissingSchemaError } from './entitlements.service';
import { MODULE_KEYS, MODULE_NAMES, entitlementLevel, isModuleKey, type ModuleKey } from './module-catalog';
import { SolutionGrantsService } from './solution-grants.service';
import { hadTrialFromRows, offerFor, trialEndsAt, type BillingAction, type BillingKind } from './billing-offer';

export interface AccessRequestRow {
  id: string;
  organization_id: string;
  kind: BillingKind;
  module_key: string | null;
  catalog_solution_id: string | null;
  plan_key: string | null;
  action: BillingAction;
  status: string;
  message: string;
  requested_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string;
  created_at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function throwIfError(error: { message: string } | null, fallback: string): void {
  if (error) throw new BadRequestException(error.message || fallback);
}

function subjectOf(kind: BillingKind, body: { moduleKey?: string; catalogSolutionId?: string; planKey?: string }) {
  if (kind === 'module') {
    if (!isModuleKey(body.moduleKey)) throw new BadRequestException('Unknown module');
    return { module_key: body.moduleKey as ModuleKey, catalog_solution_id: null, plan_key: null };
  }
  if (kind === 'solution') {
    if (!body.catalogSolutionId || !UUID.test(body.catalogSolutionId)) throw new BadRequestException('catalogSolutionId must be a UUID');
    return { module_key: null, catalog_solution_id: body.catalogSolutionId, plan_key: null };
  }
  const planKey = String(body.planKey || '').trim();
  if (!/^[a-z][a-z0-9-]{1,48}$/.test(planKey)) throw new BadRequestException('planKey is required');
  return { module_key: null, catalog_solution_id: null, plan_key: planKey };
}

@Injectable()
export class BillingService {
  constructor(
    @Inject(SupabaseService) private readonly supabase: SupabaseService,
    @Inject(EntitlementsService) private readonly entitlements: EntitlementsService,
    @Inject(SolutionGrantsService) private readonly solutions: SolutionGrantsService,
  ) {}

  private db() {
    return this.supabase.getServiceClient();
  }

  async isOrgAdmin(userId: string, organizationId: string): Promise<boolean> {
    const { data, error } = await this.db()
      .from('user_profiles')
      .select('role, organization_id')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw error;
    return data?.organization_id === organizationId && data?.role === 'admin';
  }

  async assertOrgAdmin(userId: string, organizationId: string) {
    if (await this.entitlements.isPlatformAdmin(userId)) return;
    if (await this.isOrgAdmin(userId, organizationId)) return;
    throw new ForbiddenException('Only organisation administrators can change billing');
  }

  async catalog(organizationId: string) {
    const db = this.db();
    const [access, solutionAccess, subscription, plans, catalog, requests, entitlements] = await Promise.all([
      this.entitlements.getOrgAccess(organizationId),
      this.solutions.getOrgSolutionAccess(organizationId),
      db.from('org_subscriptions').select('*').eq('organization_id', organizationId).maybeSingle(),
      db.from('platform_plans').select('key, name, description, modules, limits, active, is_default').eq('active', true).order('sort_order'),
      db.from('solutions').select('id, name, description, color, organization_id').eq('is_catalog', true).is('catalog_solution_id', null).order('name'),
      this.listRequests(organizationId),
      db.from('org_entitlements').select('module_key, source, status').eq('organization_id', organizationId),
    ]);
    if (subscription.error && !isMissingSchemaError(subscription.error)) throw new BadRequestException(subscription.error.message);
    if (plans.error && !isMissingSchemaError(plans.error)) throw new BadRequestException(plans.error.message);
    const catalogRows = isMissingSchemaError(catalog.error) ? [] : catalog.data || [];
    if (catalog.error && !isMissingSchemaError(catalog.error)) throw new BadRequestException(catalog.error.message);
    const entitlementRows = isMissingSchemaError(entitlements.error) ? [] : entitlements.data || [];
    if (entitlements.error && !isMissingSchemaError(entitlements.error)) throw new BadRequestException(entitlements.error.message);

    const pending = requests.filter((row) => row.status === 'pending');
    const planList = (plans.data || []) as { key: string; name: string; description: string; modules: string[] }[];
    const currentPlan = subscription.data
      ? planList.find((plan) => plan.key === subscription.data.plan_key) || { key: subscription.data.plan_key, name: subscription.data.plan_key }
      : null;

    const modules = MODULE_KEYS.map((key) => {
      const entry = access.modules[key];
      const pendingRow = pending.find((row) => row.kind === 'module' && row.module_key === key);
      const offer = offerFor({
        kind: 'module',
        level: entry.level,
        source: entry.source,
        pending: !!pendingRow,
        hadTrial: hadTrialFromRows([
          ...entitlementRows.filter((row: any) => row.module_key === key),
          ...requests.filter((row) => row.kind === 'module' && row.module_key === key),
        ]),
      });
      return {
        key,
        name: MODULE_NAMES[key],
        level: entry.level,
        source: entry.source,
        endsAt: entry.endsAt,
        pendingRequestId: pendingRow?.id || null,
        ...offer,
      };
    });

    const solutions = (catalogRows as { id: string; name: string; description: string | null }[]).map((solution) => {
      const grant = solutionAccess.grants.find((row) => row.catalogSolutionId === solution.id);
      const pendingRow = pending.find((row) => row.kind === 'solution' && row.catalog_solution_id === solution.id);
      const offer = offerFor({
        kind: 'solution',
        level: grant?.level || 'none',
        source: grant?.source || null,
        pending: !!pendingRow,
        hadTrial: hadTrialFromRows([
          { source: grant?.source },
          ...requests.filter((row) => row.kind === 'solution' && row.catalog_solution_id === solution.id),
        ]),
      });
      return {
        id: solution.id,
        name: solution.name,
        description: solution.description,
        level: grant?.level || 'none',
        source: grant?.source || null,
        endsAt: grant?.endsAt || null,
        pendingRequestId: pendingRow?.id || null,
        ...offer,
      };
    });

    const planOffers = planList.map((plan) => {
      const isCurrent = currentPlan?.key === plan.key;
      const pendingRow = pending.find((row) => row.kind === 'plan' && row.plan_key === plan.key);
      return {
        ...plan,
        current: isCurrent,
        canRequest: !isCurrent && !pendingRow,
        pendingRequestId: pendingRow?.id || null,
      };
    });

    return {
      organizationId,
      subscription: subscription.data || null,
      plan: currentPlan,
      plans: planOffers,
      modules,
      solutions,
      requests,
    };
  }

  async listRequests(organizationId?: string, status?: string): Promise<AccessRequestRow[]> {
    let query = this.db().from('org_access_requests').select('*').order('created_at', { ascending: false }).limit(200);
    if (organizationId) query = query.eq('organization_id', organizationId);
    if (status) query = query.eq('status', status);
    const { data, error } = await query;
    if (error) {
      if (isMissingSchemaError(error)) return [];
      throw new BadRequestException(error.message);
    }
    return (data || []) as AccessRequestRow[];
  }

  async create(input: {
    organizationId: string;
    actorId: string;
    kind: BillingKind;
    action: BillingAction;
    moduleKey?: string;
    catalogSolutionId?: string;
    planKey?: string;
    message?: string;
  }) {
    await this.assertOrgAdmin(input.actorId, input.organizationId);
    if (input.kind === 'plan' && input.action === 'trial') {
      throw new BadRequestException('Plans cannot be trialled. Request an upgrade instead.');
    }
    const subject = subjectOf(input.kind, input);
    const catalog = await this.catalog(input.organizationId);
    const offer = this.offerFromCatalog(catalog, input.kind, subject);
    if (input.action === 'trial' && !offer.canTrial) {
      throw new BadRequestException('A trial is not available for this item. Request access instead.');
    }
    if (input.action === 'subscribe' && !offer.canRequest) {
      throw new BadRequestException('A request is not available for this item.');
    }

    if (input.action === 'trial') {
      const endsAt = trialEndsAt().toISOString();
      await this.fulfill({
        organizationId: input.organizationId,
        actorId: input.actorId,
        actorSource: 'billing',
        kind: input.kind,
        subject,
        source: 'trial',
        endsAt,
        reason: '14-day trial started from Billing',
      });
      const row = await this.insertRequest({
        organization_id: input.organizationId,
        kind: input.kind,
        ...subject,
        action: 'trial',
        status: 'approved',
        message: input.message || '',
        requested_by: input.actorId,
        reviewed_by: input.actorId,
        reviewed_at: new Date().toISOString(),
        review_note: 'Auto-approved trial',
      });
      this.entitlements.invalidate(input.organizationId);
      return { ok: true, request: row, granted: true };
    }

    const row = await this.insertRequest({
      organization_id: input.organizationId,
      kind: input.kind,
      ...subject,
      action: 'subscribe',
      status: 'pending',
      message: (input.message || '').trim(),
      requested_by: input.actorId,
    });
    return { ok: true, request: row, granted: false };
  }

  async cancel(organizationId: string, requestId: string, actorId: string) {
    await this.assertOrgAdmin(actorId, organizationId);
    const request = await this.getRequest(requestId);
    if (request.organization_id !== organizationId) throw new NotFoundException('Request not found');
    if (request.status !== 'pending') throw new BadRequestException('Only a pending request can be cancelled');
    const { data, error } = await this.db()
      .from('org_access_requests')
      .update({ status: 'cancelled' })
      .eq('id', requestId)
      .select()
      .single();
    throwIfError(error, 'Could not cancel the request');
    return { ok: true, request: data };
  }

  async review(input: {
    requestId: string;
    actorId: string;
    decision: 'approved' | 'rejected';
    note: string;
  }) {
    const request = await this.getRequest(input.requestId);
    if (request.status !== 'pending') throw new BadRequestException('This request has already been reviewed');
    if (input.decision === 'approved') {
      const subject = {
        module_key: request.module_key,
        catalog_solution_id: request.catalog_solution_id,
        plan_key: request.plan_key,
      };
      await this.fulfill({
        organizationId: request.organization_id,
        actorId: input.actorId,
        actorSource: 'console',
        kind: request.kind,
        subject,
        source: request.kind === 'plan' ? 'plan' : 'add_on',
        endsAt: null,
        reason: input.note || `Approved request ${request.id}`,
      });
    }
    const { data, error } = await this.db()
      .from('org_access_requests')
      .update({
        status: input.decision,
        reviewed_by: input.actorId,
        reviewed_at: new Date().toISOString(),
        review_note: input.note,
      })
      .eq('id', input.requestId)
      .select()
      .single();
    throwIfError(error, 'Could not update the request');
    this.entitlements.invalidate(request.organization_id);
    return { ok: true, request: data };
  }

  private offerFromCatalog(catalog: Awaited<ReturnType<BillingService['catalog']>>, kind: BillingKind, subject: { module_key: string | null; catalog_solution_id: string | null; plan_key: string | null }) {
    if (kind === 'module') {
      const row = catalog.modules.find((item) => item.key === subject.module_key);
      if (!row) throw new BadRequestException('Unknown module');
      return row;
    }
    if (kind === 'solution') {
      const row = catalog.solutions.find((item) => item.id === subject.catalog_solution_id);
      if (!row) throw new BadRequestException('That solution is not in the catalog');
      return row;
    }
    const row = catalog.plans.find((item) => item.key === subject.plan_key);
    if (!row) throw new BadRequestException('Unknown plan');
    return { canTrial: false, canRequest: row.canRequest };
  }

  private async fulfill(input: {
    organizationId: string;
    actorId: string;
    actorSource: string;
    kind: BillingKind;
    subject: { module_key: string | null; catalog_solution_id: string | null; plan_key: string | null };
    source: string;
    endsAt: string | null;
    reason: string;
  }) {
    if (input.kind === 'module') {
      const { error } = await this.db().rpc('platform_set_entitlement', {
        _org_id: input.organizationId,
        _module: input.subject.module_key,
        _source: input.source,
        _status: 'active',
        _ends_at: input.endsAt,
        _grace_days: 14,
        _limits: {},
        _actor: input.actorId,
        _actor_source: input.actorSource,
        _reason: input.reason,
      });
      throwIfError(error, 'Could not grant the module');
      return;
    }
    if (input.kind === 'solution') {
      await this.solutions.grant({
        organizationId: input.organizationId,
        catalogSolutionId: input.subject.catalog_solution_id as string,
        source: input.source,
        status: 'active',
        endsAt: input.endsAt,
        graceDays: 14,
        actorId: input.actorId,
        reason: input.reason,
      });
      return;
    }
    const { error } = await this.db().rpc('platform_apply_plan', {
      _org_id: input.organizationId,
      _plan_key: input.subject.plan_key,
      _status: 'active',
      _period_end: null,
      _grace_days: 14,
      _actor: input.actorId,
      _source: input.actorSource,
      _reason: input.reason,
    });
    throwIfError(error, 'Could not apply the plan');
  }

  private async insertRequest(row: Record<string, unknown>) {
    const { data, error } = await this.db().from('org_access_requests').insert(row).select().single();
    if (error) {
      if (/duplicate key|unique/i.test(error.message)) {
        throw new BadRequestException('A pending request for this item already exists');
      }
      if (isMissingSchemaError(error)) {
        throw new BadRequestException('Billing requests are not set up yet. Apply the access requests migration.');
      }
      throw new BadRequestException(error.message);
    }
    return data as AccessRequestRow;
  }

  private async getRequest(id: string): Promise<AccessRequestRow> {
    if (!UUID.test(id)) throw new BadRequestException('requestId must be a UUID');
    const { data, error } = await this.db().from('org_access_requests').select('*').eq('id', id).maybeSingle();
    throwIfError(error, 'Could not read the request');
    if (!data) throw new NotFoundException('Request not found');
    return data as AccessRequestRow;
  }
}
