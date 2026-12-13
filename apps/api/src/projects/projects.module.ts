import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { BudgetController } from './budget/budget.controller';
import { BudgetService } from './budget/budget.service';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

@Module({
  imports: [AuthModule, BillingModule],
  controllers: [ProjectsController, BudgetController],
  providers: [ProjectsService, BudgetService],
  exports: [BudgetService],
})
export class ProjectsModule {}
