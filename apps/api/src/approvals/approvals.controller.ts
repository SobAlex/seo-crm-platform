import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AllowExternalRoles, type TenantRequest, WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { ApprovalsService } from './approvals.service';
import { ApprovalDraftDto, ApprovalResponseDto, SendApprovalDto } from './dto';

@Controller('api/projects/:projectId/approvals')
@UseGuards(WorkspaceAuthGuard)
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  list(@Req() req: TenantRequest, @Param('projectId') projectId: string, @Query('taskId') taskId?: string) {
    return this.approvals.list(req.user, projectId, taskId);
  }

  @Post()
  draft(@Req() req: TenantRequest, @Param('projectId') projectId: string, @Body() dto: ApprovalDraftDto) {
    return this.approvals.draft(req.user, projectId, dto);
  }

  @Patch(':id')
  update(@Req() req: TenantRequest, @Param('projectId') projectId: string, @Param('id') id: string, @Body() dto: ApprovalDraftDto) {
    return this.approvals.draft(req.user, projectId, dto, id);
  }

  @Post(':id/ready')
  ready(@Req() req: TenantRequest, @Param('projectId') projectId: string, @Param('id') id: string) {
    return this.approvals.ready(req.user, projectId, id);
  }

  @Post(':id/send')
  send(@Req() req: TenantRequest, @Param('projectId') projectId: string, @Param('id') id: string, @Body() dto: SendApprovalDto) {
    return this.approvals.send(req.user, projectId, id, dto?.recipientUserId);
  }

  @Post(':id/decision')
  decide(@Req() req: TenantRequest, @Param('projectId') projectId: string, @Param('id') id: string, @Body() dto: ApprovalResponseDto) {
    return this.approvals.decide(req.user, projectId, id, dto);
  }

  @Post(':id/revoke')
  revoke(@Req() req: TenantRequest, @Param('projectId') projectId: string, @Param('id') id: string) {
    return this.approvals.revoke(req.user, projectId, id);
  }
}

@Controller('api/portal/approvals')
@UseGuards(WorkspaceAuthGuard)
@AllowExternalRoles('client')
export class PortalApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  list(@Req() req: TenantRequest) {
    return this.approvals.portal(req.user);
  }

  @Post(':id/respond')
  respond(@Req() req: TenantRequest, @Param('id') id: string, @Body() dto: ApprovalResponseDto) {
    return this.approvals.respond(req.user, id, dto);
  }
}
