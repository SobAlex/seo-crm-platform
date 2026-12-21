import { Module } from '@nestjs/common';
import { LifecycleModule } from '../lifecycle/lifecycle.module';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BudgetController } from './budget/budget.controller';
import { BudgetService } from './budget/budget.service';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

@Module({
  imports: [LifecycleModule, AuthModule, BillingModule, NotificationsModule],
  controllers: [ProjectsController, BudgetController],
  providers: [ProjectsService, BudgetService],
  exports: [BudgetService],
})
export class ProjectsModule {}
