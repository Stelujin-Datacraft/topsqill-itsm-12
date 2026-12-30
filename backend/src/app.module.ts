import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { SupabaseAuthGuard } from './common/guards/supabase-auth.guard';
import { throttleSettings, UserThrottlerGuard } from './common/guards/user-throttler.guard';
import { SupabaseModule } from './supabase/supabase.module';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { MfaModule } from './mfa/mfa.module';
import { SessionsModule } from './sessions/sessions.module';
import { EmailModule } from './email/email.module';
import { UsersModule } from './users/users.module';
import { LdapModule } from './ldap/ldap.module';
import { WorkflowsModule } from './workflows/workflows.module';
import { DataFeedsModule } from './data-feeds/data-feeds.module';
import { AiModule } from './ai/ai.module';
import { SlaModule } from './sla/sla.module';
import { PerformanceModule } from './performance/performance.module';
import { ItamModule } from './itam/itam.module';
import { PoliciesModule } from './policies/policies.module';
import { PublicApiModule } from './public-api/public-api.module';
import { FormApiModule } from './form-api/form-api.module';
import { EnginesModule } from './engines/engines.module';
import { CronModule } from './cron/cron.module';
import { QueueModule } from './queue/queue.module';
import { BlogModule } from './blog/blog.module';
import { VisModule } from './vis/vis.module';
import { PromotionModule } from './promotion/promotion.module';
import { ReModule } from './re/re.module';
import { EntitlementsModule } from './entitlements/entitlements.module';
import { PackagesModule } from './packages/packages.module';
import { ModuleEntitlementGuard } from './entitlements/module-entitlement.guard';
import { HealthController } from './health.controller';
import { RegulatoryFormsBootstrap } from './regulatory/regulatory-forms.bootstrap';
import { GrcFoundationBootstrap } from './grc/grc-foundation.bootstrap';
import { EntityManagementBootstrap } from './grc/entity-management.bootstrap';
import { resolve } from 'path';

const envFilePath = [
  // Support `npm --prefix backend run start:dev` from the repository root.
  resolve(process.cwd(), 'backend/.env'),
  resolve(process.cwd(), '.env'),
  // Support commands executed from inside backend/ and compiled dist/ builds.
  resolve(__dirname, '../.env'),
  resolve(__dirname, '../../.env'),
];

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath,
      load: [() => ({
        // Prefer explicit backend env vars. Vite public vars are accepted as
        // aliases for local monorepo convenience only (never service_role).
        SUPABASE_URL: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
        SUPABASE_ANON_KEY:
          process.env.SUPABASE_ANON_KEY ||
          process.env.SUPABASE_PUBLISHABLE_KEY ||
          process.env.VITE_SUPABASE_ANON_KEY ||
          process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      })],
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [throttleSettings((key) => config.get(key))],
    }),
    ScheduleModule.forRoot(),
    SupabaseModule,
    DatabaseModule,
    AuthModule,
    MfaModule,
    SessionsModule,
    EmailModule,
    UsersModule,
    LdapModule,
    WorkflowsModule,
    DataFeedsModule,
    AiModule,
    SlaModule,
    PerformanceModule,
    ItamModule,
    PoliciesModule,
    PublicApiModule,
    FormApiModule,
    EnginesModule,
    CronModule,
    QueueModule,
    BlogModule,
    VisModule,
    PromotionModule,
    ReModule,
    EntitlementsModule,
    PackagesModule,
  ],
  controllers: [HealthController],
  providers: [
    RegulatoryFormsBootstrap,
    GrcFoundationBootstrap,
    EntityManagementBootstrap,
    {
      provide: APP_GUARD,
      useClass: UserThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SupabaseAuthGuard,
    },
    {
      provide: APP_GUARD,
      useExisting: ModuleEntitlementGuard,
    },
  ],
})
export class AppModule {}
