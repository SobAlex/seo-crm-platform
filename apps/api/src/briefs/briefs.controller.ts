import { Body, Controller, Get, Header, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthPayload } from '../auth/auth.types';
import { WorkspaceAuthGuard } from '../auth/workspace-auth.guard';
import { BriefsService } from './briefs.service';
import { CreateBriefDto, SendBriefEmailDto, SubmitBriefDto } from './dto';

@Controller('api/briefs')
export class BriefsController {
  constructor(private readonly briefs: BriefsService) {}

  @Get('public/:token')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  getPublic(@Param('token') token: string) {
    return this.briefs.getPublic(token);
  }

  @Post('public/:token/submit')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  submitPublic(@Param('token') token: string, @Body() dto: SubmitBriefDto) {
    return this.briefs.submitPublic(token, dto);
  }

  @Post('client/:clientId')
  @UseGuards(WorkspaceAuthGuard)
  createForClient(@Req() req: { user: AuthPayload }, @Param('clientId') clientId: string, @Body() dto?: CreateBriefDto) {
    return this.briefs.createForClient(req.user, clientId, dto?.templateId);
  }

  @Post(':id/send')
  @UseGuards(WorkspaceAuthGuard)
  markSent(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.briefs.markSent(req.user, id);
  }

  @Post(':id/link/replace')
  @UseGuards(WorkspaceAuthGuard)
  replaceLink(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.briefs.markSent(req.user, id, true);
  }

  @Post(':id/link/revoke')
  @UseGuards(WorkspaceAuthGuard)
  revokeLink(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.briefs.close(req.user, id, true);
  }

  @Post(':id/close')
  @UseGuards(WorkspaceAuthGuard)
  close(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.briefs.close(req.user, id);
  }

  @Post(':id/reopen')
  @UseGuards(WorkspaceAuthGuard)
  reopen(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.briefs.reopen(req.user, id);
  }

  @Post(':id/send-email')
  @UseGuards(WorkspaceAuthGuard)
  sendEmail(@Req() req: { user: AuthPayload }, @Param('id') id: string, @Body() dto: SendBriefEmailDto) {
    return this.briefs.sendEmail(req.user, id, dto);
  }

  @Get(':id')
  @UseGuards(WorkspaceAuthGuard)
  getOne(@Req() req: { user: AuthPayload }, @Param('id') id: string) {
    return this.briefs.getOne(req.user, id);
  }
}
