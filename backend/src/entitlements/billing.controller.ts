import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Headers, Inject, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { EntitlementsService } from './entitlements.service';
import { BillingService } from './billing.service';
import { PlatformAdminGuard } from './platform-admin.guard';
import { requireReason, requireUuid } from './platform-validation';
import type { BillingAction, BillingKind } from './billing-offer';

function parseCreate(body: Record<string, unknown>) {
  const kind = String(body.kind || '');
  if (kind !== 'module' && kind !== 'solution' && kind !== 'plan') {
    throw new BadRequestException('kind must be module, solution or plan');
  }
  const action = String(body.action || '');
  if (action !== 'trial' && action !== 'subscribe') {
    throw new BadRequestException('action must be trial or subscribe');
  }
  return {
    kind: kind as BillingKind,
    action: action as BillingAction,
    moduleKey: typeof body.moduleKey === 'string' ? body.moduleKey : undefined,
    catalogSolutionId: typeof body.catalogSolutionId === 'string' ? body.catalogSolutionId : undefined,
    planKey: typeof body.planKey === 'string' ? body.planKey : undefined,
    message: typeof body.message === 'string' ? body.message.trim().slice(0, 500) : '',
  };
}

@Controller('billing')
export class BillingController {
  constructor(
    @Inject(EntitlementsService) private readonly entitlements: EntitlementsService,
    @Inject(BillingService) private readonly billing: BillingService,
  ) {}

  @Get('catalog')
  async catalog(@Req() req: any) {
    const organizationId = await this.entitlements.getOrgIdForUser(req.user.id);
    if (!organizationId) throw new ForbiddenException('Your account is not linked to an organisation');
    const [catalog, isOrgAdmin, isPlatformAdmin] = await Promise.all([
      this.billing.catalog(organizationId),
      this.billing.isOrgAdmin(req.user.id, organizationId),
      this.entitlements.isPlatformAdmin(req.user.id),
    ]);
    return { ...catalog, isOrgAdmin: isOrgAdmin || isPlatformAdmin };
  }

  @Post('requests')
  async create(@Req() req: any, @Body() body: Record<string, unknown>) {
    const organizationId = await this.entitlements.getOrgIdForUser(req.user.id);
    if (!organizationId) throw new ForbiddenException('Your account is not linked to an organisation');
    const input = parseCreate(body || {});
    return this.billing.create({ organizationId, actorId: req.user.id, ...input });
  }

  @Delete('requests/:id')
  async cancel(@Req() req: any, @Param('id') id: string) {
    const organizationId = await this.entitlements.getOrgIdForUser(req.user.id);
    if (!organizationId) throw new ForbiddenException('Your account is not linked to an organisation');
    return this.billing.cancel(organizationId, requireUuid(id, 'id'), req.user.id);
  }

  @Post('checkout')
  async checkout(@Req() req: any, @Body() body: Record<string, unknown>) {
    const organizationId = await this.entitlements.getOrgIdForUser(req.user.id);
    if (!organizationId) throw new ForbiddenException('Your account is not linked to an organisation');
    const kind = String(body.kind || '');
    if (kind !== 'module' && kind !== 'solution' && kind !== 'plan') {
      throw new BadRequestException('kind must be module, solution or plan');
    }
    return this.billing.startCheckout({
      organizationId,
      actorId: req.user.id,
      kind: kind as BillingKind,
      moduleKey: typeof body.moduleKey === 'string' ? body.moduleKey : undefined,
      catalogSolutionId: typeof body.catalogSolutionId === 'string' ? body.catalogSolutionId : undefined,
      planKey: typeof body.planKey === 'string' ? body.planKey : undefined,
      customerEmail: req.user.email,
    });
  }

  @Post('checkout/:id/confirm')
  async confirm(@Req() req: any, @Param('id') id: string) {
    return this.billing.confirmDevPayment(requireUuid(id, 'id'), req.user.id);
  }

  @Public()
  @Post('webhooks/stripe')
  async stripeWebhook(@Req() req: any, @Headers('stripe-signature') signature?: string) {
    const raw = typeof req.rawBody === 'string' ? req.rawBody : Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    return this.billing.handleStripeWebhook(raw, signature);
  }
}

@Controller('platform/requests')
@UseGuards(PlatformAdminGuard)
export class PlatformRequestsController {
  constructor(@Inject(BillingService) private readonly billing: BillingService) {}

  @Get()
  async list(@Query('status') status?: string) {
    const requests = await this.billing.listRequests(undefined, status || undefined);
    return requests;
  }

  @Post(':id/approve')
  async approve(@Req() req: any, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.billing.review({
      requestId: requireUuid(id, 'id'),
      actorId: req.user.id,
      decision: 'approved',
      note: requireReason(body?.note ?? body?.reason ?? 'Approved from Subscriptions'),
    });
  }

  @Post(':id/reject')
  async reject(@Req() req: any, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.billing.review({
      requestId: requireUuid(id, 'id'),
      actorId: req.user.id,
      decision: 'rejected',
      note: requireReason(body?.note ?? body?.reason),
    });
  }
}
