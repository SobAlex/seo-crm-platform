import { Module } from '@nestjs/common';
import { LifecycleModule } from '../lifecycle/lifecycle.module';
import { AuthModule } from '../auth/auth.module';
import { MailModule } from '../mail/mail.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PortalReportsController, PublicReportsController } from './public-reports.controller';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { ReportPublicationsService } from './report-publications.service';

@Module({
  imports: [LifecycleModule, AuthModule, MailModule, NotificationsModule],
  controllers: [ReportsController, PublicReportsController, PortalReportsController],
  providers: [ReportsService, ReportPublicationsService],
})
export class ReportsModule {}
