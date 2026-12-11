import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SubscriptionStatus } from '@prisma/client';
import type { AuthPayload } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const internalRoles = ['owner', 'seo_head', 'mgr_head', 'seo_specialist', 'account_manager'] as const;

@Injectable()
export class BillingService {
  constructor(private readonly prisma: PrismaService) {}

  async getCurrent(actor: AuthPayload) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { companyId: actor.companyId },
      include: {
        invoices: { orderBy: { createdAt: 'desc' } },
        pricingPlanVersion: { include: { plan: true, entitlements: { include: { entitlement: true } } } },
      },
    });
    if (!subscription) throw new NotFoundException('Подписка не найдена');

    const [projectsUsed, membersUsed] = await Promise.all([
      this.prisma.project.count({ where: this.activeProjects(actor.companyId) }),
      this.prisma.companyMember.count({ where: this.activeStaff(actor.companyId) }),
    ]);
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
      maxMembers: subscription.maxMembers,
      invoices: subscription.invoices.map(({ id, amount, status, description, paidAt, createdAt }) => ({
        id, amount, status, description, paidAt, createdAt,
      })),
    };
  }

  async assertProjectCapacity(companyId: string) {
    const subscription = await this.requireSubscription(this.prisma, companyId);
    if (subscription.maxProjects === null) return;
    const used = await this.prisma.project.count({ where: this.activeProjects(companyId) });
    if (used >= subscription.maxProjects) throw new ForbiddenException('Лимит активных проектов исчерпан');
  }

  async assertMemberCapacity(companyId: string, db: Prisma.TransactionClient = this.prisma) {
    const subscription = await this.requireSubscription(db, companyId);
    if (subscription.maxMembers === null) return;
    const roles = [...internalRoles];
    const [members, invites] = await Promise.all([
      db.companyMember.count({ where: this.activeStaff(companyId) }),
      db.invitation.count({
        where: { companyId, role: { in: roles }, status: 'PENDING', expiresAt: { gt: new Date() } },
      }),
    ]);
    if (members + invites >= subscription.maxMembers) throw new ForbiddenException('Лимит активных сотрудников исчерпан');
  }

  private activeStaff(companyId: string): Prisma.CompanyMemberWhereInput {
    return { companyId, isActive: true, blockedAt: null, user: { blockedAt: null }, role: { in: [...internalRoles] } };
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
