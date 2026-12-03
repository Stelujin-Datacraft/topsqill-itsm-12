import { Global, Module } from '@nestjs/common';
import { EntitlementsController, PlatformController } from './entitlements.controller';
import { EntitlementsService } from './entitlements.service';
import { ModuleEntitlementGuard } from './module-entitlement.guard';
import { PlatformAdminGuard } from './platform-admin.guard';
import { SolutionGrantsService } from './solution-grants.service';

@Global()
@Module({
  providers: [EntitlementsService, SolutionGrantsService, ModuleEntitlementGuard, PlatformAdminGuard],
  controllers: [EntitlementsController, PlatformController],
  exports: [EntitlementsService, SolutionGrantsService, ModuleEntitlementGuard],
})
export class EntitlementsModule {}
