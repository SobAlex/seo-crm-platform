import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SubscriptionStatus, type Role } from '@prisma/client';
import type { AuthPayload } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const internalRoles: Role[] = ['owner', 'seo_head', 'mgr_head', 'seo_specialist', 'account_manager'];

export function countsAsStaff(role: Role) {
  return internalRoles.includes(role);
}

@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService) {}

  async getCurrent(actor: AuthPayload) {
    const { subscription, projectsUsed, membersUsed, membersReserved } = await this.prisma.$transaction(async (tx) => {
      const subscription = await tx.subscription.findUnique({
        where: { companyId: actor.companyId },
        include: {
          invoices: { orderBy: { createdAt: 'desc' } },
          pricingPlanVersion: { include: { plan: true, entitlements: { include: { entitlement: true } } } },
        },
      });
      if (!subscription) throw new NotFoundException('Подписка не найдена');
      const projectsUsed = await tx.project.count({ where: this.activeProjects(actor.companyId) });
      const membersUsed = await tx.companyMember.count({ where: this.activeStaff(actor.companyId) });
      const membersReserved = await tx.invitation.count({ where: this.staffReservations(actor.companyId) });
      return { subscription, projectsUsed, membersUsed, membersReserved };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const remaining = subscription.expiresAt ? subscription.expiresAt.getTime() - Date.now() : null;
    const version = subscription.pricingPlanVersion;
    return {
      plan: subscription.plan,
      planCode: version?.plan.code ?? null,
      planVersion: version?.version ?? null,
      entitlements: version?.entitlements.map(({ entitlement }) => entitlement.code).sort() ?? [],
      status: subscription.status === SubscriptionStatus.ACTIVE && remaining !== null && remaining <= 0
        ? SubscriptionStatus.EXPIRED : subscription.status,
      expiresAt: subscription.expiresAt,
      daysLeft: remaining === null ? null : Math.max(0, Math.ceil(remaining / DAY_MS)),
      autoRenew: subscription.autoRenew,
      projectsUsed,
      maxProjects: subscription.maxProjects,
      membersUsed,
      membersReserved,
      membersAvailable: subscription.maxMembers === null
        ? null : Math.max(0, subscription.maxMembers - membersUsed - membersReserved),
      maxMembers: subscription.maxMembers,
      invoices: subscription.invoices.map(({ id, amount, status, description, paidAt, createdAt }) => ({
        id, amount, status, description, paidAt, createdAt,
      })),
    };
  }

  // Capacity checks run in the mutation transaction after taking the company row lock.
  async assertProjectCapacity(companyId: string, tx: Prisma.TransactionClient) {
    const subscription = await this.requireSubscription(tx, companyId);
    if (subscription.maxProjects === null) return;
    const used = await tx.project.count({ where: this.activeProjects(companyId) });
    if (used >= subscription.maxProjects) throw new ForbiddenException('Лимит активных проектов исчерпан');
  }

  async assertMemberCapacity(companyId: string, tx: Prisma.TransactionClient, acceptedInvitationId?: string) {
    const subscription = await this.requireSubscription(tx, companyId);
    if (subscription.maxMembers === null) return;
    const members = await tx.companyMember.count({ where: this.activeStaff(companyId) });
    const invites = await tx.invitation.count({
      where: { ...this.staffReservations(companyId), ...(acceptedInvitationId && { id: { not: acceptedInvitationId } }) },
    });
    if (members + invites >= subscription.maxMembers) throw new ForbiddenException('Лимит активных сотрудников исчерпан');
  }

  async assertEntitlement(actor: AuthPayload, code: 'ai' | 'integrations', tx: Prisma.TransactionClient = this.prisma) {
    const subscription = await tx.subscription.findFirst({
      where: {
        companyId: actor.companyId,
        status: SubscriptionStatus.ACTIVE,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        pricingPlanVersion: { entitlements: { some: { entitlement: { code } } } },
      },
      select: { companyId: true },
    });
    if (!subscription) throw new ForbiddenException('Возможность недоступна по условиям подписки');
  }

  private activeStaff(companyId: string): Prisma.CompanyMemberWhereInput {
    return { companyId, isActive: true, blockedAt: null, user: { blockedAt: null }, role: { in: internalRoles } };
  }

  private staffReservations(companyId: string): Prisma.InvitationWhereInput {
    return { companyId, role: { in: internalRoles }, status: 'PENDING', expiresAt: { gt: new Date() } };
  }

  private activeProjects(companyId: string): Prisma.ProjectWhereInput {
    return { companyId, status: 'ACTIVE', archivedAt: null, trashedAt: null };
  }

  private async requireSubscription(db: Prisma.TransactionClient, companyId: string) {
    const subscription = await db.subscription.findUnique({ where: { companyId } });
    if (!subscription) throw new ForbiddenException('Подписка компании не найдена');
    return subscription;
  }
}
