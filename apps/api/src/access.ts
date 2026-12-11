import { ForbiddenException } from '@nestjs/common';
import { can, isRole, profileOf, scopeOf, type AccessContext, type Action, type Role, type Scope } from '@crm/access';
import { AuthPayload } from './auth/auth.types';

export function accessRole(role: string): Role {
  if (isRole(role)) return role;
  throw new ForbiddenException('Некорректная роль');
}

export function scopeFor(actor: AuthPayload, action: Action): Scope {
  return scopeOf(accessRole(actor.role), action);
}

export function assertCan(actor: AuthPayload, action: Action): Role {
  const role = accessRole(actor.role);
  if (!can(role, action)) throw new ForbiddenException('Недостаточно прав');
  return role;
}

export function assertCanWithContext(actor: AuthPayload, action: Action, context: AccessContext): Role {
  const role = accessRole(actor.role);
  if (!can(role, action, context)) throw new ForbiddenException('Недостаточно прав');
  return role;
}

export function assertOwnerOrHead(actor: AuthPayload): void {
  const profile = profileOf(accessRole(actor.role));
  if (profile !== 'owner' && profile !== 'seo_head' && profile !== 'mgr_head') {
    throw new ForbiddenException('Только владелец или руководитель могут выполнить это действие');
  }
}
