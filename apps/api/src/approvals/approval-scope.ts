import type { Prisma } from '@prisma/client';
import type { AuthPayload } from '../auth/auth.types';

export function portalApprovalWhere(actor: AuthPayload): Prisma.ClientApprovalWhereInput {
  return {
    companyId: actor.companyId, recipientUserId: actor.sub, sentAt: { not: null },
    recipient: { id: actor.memberId, role: 'client', isActive: true, blockedAt: null, user: { blockedAt: null } },
    targetClient: { portalUserId: actor.sub, trashedAt: null, archivedAt: null },
    project: { companyId: actor.companyId, trashedAt: null, archivedAt: null, status: { not: 'ARCHIVED' },
      client: { portalUserId: actor.sub, trashedAt: null, archivedAt: null } },
  };
}
