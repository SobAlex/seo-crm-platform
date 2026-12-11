import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { centralHost } from './auth-config';
import type { BffRequest } from './bff.guard';
import {
  ChangeEmailDto, ChangePasswordDto, CompanyNameDto, EmailDto, LoginDto, PasswordTokenDto,
  RegisterCompanyDto, TokenDto, UpdateCompanyDto, UpdateProfileDto, WorkspaceAuthorizeDto, WorkspaceExchangeDto,
} from './dto';
import { SessionService } from './session.service';
import { WorkspaceAuthGuard, type TenantRequest } from './workspace-auth.guard';

@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly sessions: SessionService) {}

  @Post('login')
  login(@Req() req: BffRequest, @Body() dto: LoginDto) {
    return this.auth.login(this.central(req), dto);
  }

  @Get('me')
  async me(@Req() req: BffRequest) {
    if (req.crm.host !== centralHost()) return this.auth.workspaceProfile(req.crm);
    return this.sessions.account((await this.sessions.global(req.crm)).user);
  }

  @Get('workspaces')
  async workspaces(@Req() req: BffRequest) {
    const session = await this.sessions.global(this.central(req));
    return this.sessions.workspaces(session.userId);
  }

  @Get('workspace-host')
  async workspaceHost(@Req() req: BffRequest) {
    await this.sessions.resolveHost(req.crm.host);
    return { ok: true };
  }

  @Post('workspace-authorize')
  authorize(@Req() req: BffRequest, @Body() dto: WorkspaceAuthorizeDto) {
    return this.sessions.authorize(this.central(req), dto);
  }

  @Post('workspace-exchange')
  exchange(@Req() req: BffRequest, @Body() dto: WorkspaceExchangeDto) {
    return this.sessions.exchange(req.crm, dto);
  }

  @Post('slug-suggestions')
  slug(@Req() req: BffRequest, @Body() dto: CompanyNameDto) {
    this.central(req);
    return this.auth.slugSuggestions(dto.companyName);
  }

  @Post('register-company')
  register(@Req() req: BffRequest, @Body() dto: RegisterCompanyDto) {
    return this.auth.beginRegistration(this.central(req), dto);
  }

  @Post('register-confirm')
  confirmRegistration(@Req() req: BffRequest, @Body() dto: PasswordTokenDto) {
    return this.auth.finishRegistration(this.central(req), dto.token, dto.password);
  }

  @Put('profile')
  profile(@Req() req: BffRequest, @Body() dto: UpdateProfileDto) {
    return this.auth.updateProfile(this.central(req), dto);
  }

  @Put('company')
  @UseGuards(WorkspaceAuthGuard)
  company(@Req() req: TenantRequest, @Body() dto: UpdateCompanyDto) {
    return this.auth.updateCompany(req.user, dto);
  }

  @Post('forgot-password')
  forgot(@Req() req: BffRequest, @Body() dto: EmailDto) {
    return this.auth.requestReset(this.central(req), dto.email);
  }

  @Post('reset-password')
  reset(@Req() req: BffRequest, @Body() dto: PasswordTokenDto) {
    return this.auth.resetPassword(this.central(req), dto.token, dto.password);
  }

  @Post('change-password')
  changePassword(@Req() req: BffRequest, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(this.central(req), dto);
  }

  @Post('email-change')
  emailChange(@Req() req: BffRequest, @Body() dto: ChangeEmailDto) {
    return this.auth.requestEmailChange(this.central(req), dto);
  }

  @Post('email-confirm')
  emailConfirm(@Req() req: BffRequest, @Body() dto: TokenDto) {
    return this.auth.confirmEmailChange(this.central(req), dto.token);
  }

  @Get('sessions')
  listSessions(@Req() req: BffRequest) {
    return this.auth.listSessions(this.central(req));
  }

  @Post('sessions/others')
  revokeOthers(@Req() req: BffRequest) {
    return this.auth.revokeSessions(this.central(req), 'others');
  }

  @Post('sessions/:id')
  revokeSession(@Req() req: BffRequest, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.auth.revokeSessions(this.central(req), id);
  }

  @Post('logout')
  async logout(@Req() req: BffRequest) {
    await this.sessions.logout(req.crm);
    return { ok: true };
  }

  private central(req: BffRequest) {
    if (req.crm.host !== centralHost()) throw new NotFoundException();
    return req.crm;
  }
}
