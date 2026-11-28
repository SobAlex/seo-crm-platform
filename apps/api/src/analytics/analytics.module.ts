import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { IntegrationsController } from './integrations.controller';
import { YandexMetrikaDriver } from './yandex-metrika.driver';

@Module({
  imports: [AuthModule],
  controllers: [AnalyticsController, IntegrationsController],
  providers: [AnalyticsService, YandexMetrikaDriver],
})
export class AnalyticsModule {}
