import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { TenantContext } from './auth.types';
import type { BffRequest } from './bff.guard';
import { SessionService } from './session.service';

const externalRoles = 'workspace-external-roles';
export const AllowExternalRoles = (...roles: ('client' | 'contractor')[]) => SetMetadata(externalRoles, roles);

export type TenantRequest = BffRequest & { user: TenantContext };

@Injectable()
export class WorkspaceAuthGuard implements CanActivate {
  constructor(private readonly sessions: SessionService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<TenantRequest>();
    const session = await this.sessions.workspace(req.crm);
    const role = session.member.role;
    if (role === 'client' || role === 'contractor') {
      const allowed = this.reflector.getAllAndOverride<string[]>(externalRoles, [context.getHandler(), context.getClass()]);
      if (!allowed?.includes(role)) throw new ForbiddenException('Раздел недоступен для вашей роли');
    }
    req.user = {
      sub: session.globalSession.userId, email: session.globalSession.user.email,
      companyId: session.member.companyId, role, memberId: session.memberId, host: session.host,
      globalSessionId: session.globalSessionId,
    };
    return true;
  }
}
