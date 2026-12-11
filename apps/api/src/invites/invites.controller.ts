import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { BffRequest } from '../auth/bff.guard';
import { RegisterByInviteDto, TokenDto } from '../auth/dto';
import { WorkspaceAuthGuard, type TenantRequest } from '../auth/workspace-auth.guard';
import { CreateInviteDto } from './dto';
import { InvitesService } from './invites.service';

@Controller()
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  @Post('api/invites')
  @UseGuards(WorkspaceAuthGuard)
  create(@Req() req: TenantRequest, @Body() dto: CreateInviteDto) {
    return this.invites.create(req.user, dto);
  }

  @Get('api/invites')
  @UseGuards(WorkspaceAuthGuard)
  list(@Req() req: TenantRequest) {
    return this.invites.list(req.user);
  }

  @Delete('api/invites/:id')
  @UseGuards(WorkspaceAuthGuard)
  revoke(@Req() req: TenantRequest, @Param('id') id: string) {
    return this.invites.revoke(req.user, id);
  }

  @Post('api/auth/invitation')
  validate(@Req() req: BffRequest, @Body() dto: TokenDto) {
    return this.invites.validate(req.crm, dto.token);
  }

  @Post('api/auth/register-by-invite')
  accept(@Req() req: BffRequest, @Body() dto: RegisterByInviteDto) {
    return this.invites.accept(req.crm, dto);
  }
}
