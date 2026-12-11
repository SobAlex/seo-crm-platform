import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { assertCan } from '../access';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { BillingService } from './billing.service';

@Controller('api/billing')
@UseGuards(WorkspaceAuthGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get('current')
  current(@Req() req: { user: AuthPayload }) {
    assertCan(req.user, 'company.billing.manage');
    return this.billing.getCurrent(req.user);
  }

}
