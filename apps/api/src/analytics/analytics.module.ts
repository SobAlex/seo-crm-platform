import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { AnalyticsController } from './analytics.controller';
import { METRIC_PROVIDER } from './analytics.provider';
import { AnalyticsService } from './analytics.service';
import { IntegrationsController } from './integrations.controller';

@Module({
  imports: [AuthModule, BillingModule],
  controllers: [AnalyticsController, IntegrationsController],
  providers: [AnalyticsService, { provide: METRIC_PROVIDER, useValue: null }],
})
export class AnalyticsModule {}
