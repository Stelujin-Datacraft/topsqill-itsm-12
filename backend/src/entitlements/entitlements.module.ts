import { Global, Module } from '@nestjs/common';
import { EntitlementsController, PlatformController } from './entitlements.controller';
import { BillingController, PlatformRequestsController } from './billing.controller';
import { EntitlementsService } from './entitlements.service';
import { BillingService } from './billing.service';
import { ModuleEntitlementGuard } from './module-entitlement.guard';
import { PlatformAdminGuard } from './platform-admin.guard';
import { PlatformAdminBootstrap } from './platform-admin.bootstrap';
import { SolutionGrantsService } from './solution-grants.service';

@Global()
@Module({
  providers: [
    EntitlementsService,
    SolutionGrantsService,
    BillingService,
    ModuleEntitlementGuard,
    PlatformAdminGuard,
    PlatformAdminBootstrap,
  ],
  controllers: [EntitlementsController, PlatformController, BillingController, PlatformRequestsController],
  exports: [EntitlementsService, SolutionGrantsService, BillingService, ModuleEntitlementGuard],
})
export class EntitlementsModule {}
