import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';
import { MembersController } from './members.controller';
import { PortalController } from './portal.controller';
import { VacationsController } from './vacations.controller';

@Module({
  imports: [AuthModule, BillingModule],
  controllers: [ClientsController, MembersController, PortalController, VacationsController],
  providers: [ClientsService],
  exports: [ClientsService],
})
export class ClientsModule {}
