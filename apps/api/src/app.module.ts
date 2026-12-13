import { Module } from '@nestjs/common';
import { AnalyticsModule } from './analytics/analytics.module';
import { ApprovalsModule } from './approvals/approvals.module';
import { AuthModule } from './auth/auth.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { BillingModule } from './billing/billing.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { CalendarModule } from './calendar/calendar.module';
import { BriefsModule } from './briefs/briefs.module';
import { ChatModule } from './chat/chat.module';
import { InvitesModule } from './invites/invites.module';
import { PrismaModule } from './prisma/prisma.module';
import { ClientsModule } from './clients/clients.module';
import { FilesModule } from './files/files.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ProjectsModule } from './projects/projects.module';
import { ReportsModule } from './reports/reports.module';
import { TasksModule } from './tasks/tasks.module';
import { TemplatesModule } from './templates/templates.module';

@Module({
  imports: [PrismaModule, AuthModule, InvitesModule, AnalyticsModule, ApprovalsModule, BillingModule, BriefsModule, CalendarModule, ChatModule, ClientsModule, DashboardModule, FilesModule, ProjectsModule, ReportsModule, NotificationsModule, TasksModule, TemplatesModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
