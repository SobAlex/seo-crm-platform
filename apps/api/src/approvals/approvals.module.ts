import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ApprovalsController, PortalApprovalsController } from './approvals.controller';
import { ApprovalsService } from './approvals.service';

@Module({ imports: [AuthModule], controllers: [ApprovalsController, PortalApprovalsController], providers: [ApprovalsService] })
export class ApprovalsModule {}
