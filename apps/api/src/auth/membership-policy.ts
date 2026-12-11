import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { TenantContext } from './auth.types';

export async function lockCompany(tx: Prisma.TransactionClient, companyId: string) {
  const [company] = await tx.$queryRaw<{ id: string; name: string }[]>`
    SELECT id, name FROM "Company" WHERE id = ${companyId} AND "archivedAt" IS NULL FOR UPDATE`;
  if (!company) throw new ForbiddenException('Рабочее пространство недоступно');
  return company;
}

export async function currentActor(tx: Prisma.TransactionClient, actor: TenantContext): Promise<TenantContext> {
  const member = await tx.companyMember.findFirst({
    where: { id: actor.memberId, companyId: actor.companyId, userId: actor.sub, isActive: true, blockedAt: null,
      user: { blockedAt: null }, company: { archivedAt: null } },
  });
  if (!member) throw new ForbiddenException('Доступ к компании прекращён');
  return { ...actor, role: member.role };
}
