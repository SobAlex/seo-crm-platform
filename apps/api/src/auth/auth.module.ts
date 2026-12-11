import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { MailModule } from '../mail/mail.module';
import { AccountTokensService } from './account-tokens.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { BffGuard } from './bff.guard';
import { SessionService } from './session.service';
import { WorkspaceAuthGuard } from './workspace-auth.guard';

@Global()
@Module({
  imports: [MailModule],
  controllers: [AuthController],
  providers: [AuthService, SessionService, AccountTokensService, WorkspaceAuthGuard, { provide: APP_GUARD, useClass: BffGuard }],
  exports: [SessionService, AccountTokensService, WorkspaceAuthGuard],
})
export class AuthModule {}
