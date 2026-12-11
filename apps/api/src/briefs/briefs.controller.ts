import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { BriefsService } from './briefs.service';
import { SendBriefEmailDto, SubmitBriefDto } from './dto';

@Controller('api/briefs')
export class BriefsController {
  constructor(private readonly briefs: BriefsService) {}

  @Get('public/:token')
  getPublic(@Param('token') token: string) {
    return this.briefs.getPublic(token);
  }

  @Post('public/:token/submit')
  submitPublic(@Param('token') token: string, @Body() dto: SubmitBriefDto) {
    return this.briefs.submitPublic(token, dto);
  }

  @Post('client/:clientId')
  @UseGuards(WorkspaceAuthGuard)
  createForClient(@Req() req: { user: AuthPayload }, @Param('clientId') clientId: string) {
    return this.briefs.createForClient(req.user, clientId);
  }

  @Post(':id/send')
  @UseGuards(WorkspaceAuthGuard)
  markSent(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.briefs.markSent(req.user, id);
  }

  @Post(':id/send-email')
  @UseGuards(WorkspaceAuthGuard)
  sendEmail(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: SendBriefEmailDto) {
    return this.briefs.sendEmail(req.user, id, dto.email);
  }

  @Get(':id')
  @UseGuards(WorkspaceAuthGuard)
  getOne(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.briefs.getOne(req.user, id);
  }
}
