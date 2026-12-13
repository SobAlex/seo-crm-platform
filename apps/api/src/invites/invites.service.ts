import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { can, canGrantRole, ROLES } from '@crm/access';
import { Prisma } from '@prisma/client';
import { AccountTokensService, hashPassword, lockAccount } from '../auth/account-tokens.service';
import { authLifetime, centralHost, centralOrigin, digest, minute, normalizeEmail, token, tokenPattern, workspaceHost } from '../auth/auth-config';
import type { TenantContext } from '../auth/auth.types';
import type { BffRequest } from '../auth/bff.guard';
import type { RegisterByInviteDto } from '../auth/dto';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { roleLabel, toDbRole } from '../auth/role-map';
import { SessionService } from '../auth/session.service';
import { BillingService, countsAsStaff } from '../billing/billing.service';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateInviteDto } from './dto';

const invitationSummary = {
  id: true, role: true, email: true, firstName: true, lastName: true, expiresAt: true,
  status: true, clientId: true, createdAt: true, revokedAt: true, acceptedAt: true,
} satisfies Prisma.InvitationSelect;

@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
    private readonly billing: BillingService,
    private readonly tokens: AccountTokensService,
  ) {}

  async create(actor: TenantContext, dto: CreateInviteDto) {
    await this.tokens.limit('invite-sender', actor.memberId, 40, 30 * minute);
    const role = toDbRole(dto.role);
    if (!role || role === 'owner') throw new BadRequestException('Эту роль нельзя выдать приглашением');
    if ((role === 'client') !== Boolean(dto.clientId)) {
      throw new BadRequestException('Для роли клиента выберите клиентскую карточку');
    }
    const email = normalizeEmail(dto.email);
    const raw = token();
    const result = await this.prisma.$transaction(async (tx) => {
      const company = await lockCompany(tx, actor.companyId);
      const current = await currentActor(tx, actor);
      if (!can(current.role, 'users.invite') || !canGrantRole(current.role, role)) throw new ForbiddenException('Эта роль недоступна');
      if (dto.clientId && !await tx.client.findFirst({
        where: { id: dto.clientId, companyId: company.id, archivedAt: null, trashedAt: null, portalUserId: null },
        select: { id: true },
      })) throw new NotFoundException('Доступная клиентская карточка не найдена');

      const now = new Date();
      await tx.invitation.updateMany({
        where: { companyId: company.id, email, status: 'PENDING' },
        data: { status: 'REVOKED', revokedAt: now },
      });
      if (countsAsStaff(role)) await this.billing.assertMemberCapacity(company.id, tx);
      const invite = await tx.invitation.create({
        data: {
          companyId: company.id, email, role, firstName: dto.firstName?.trim() || null,
          lastName: dto.lastName?.trim() || null, clientId: dto.clientId,
          tokenDigest: digest(raw), issuedById: current.sub, expiresAt: new Date(now.getTime() + authLifetime.invite),
        },
        select: invitationSummary,
      });
      const issuer = await tx.user.findUniqueOrThrow({
        where: { id: actor.sub }, select: { firstName: true, lastName: true },
      });
      await this.log(tx, company.id, actor.sub, invite.id, 'invitation.issued');
      return { invite, issuer, company };
    });

    const url = new URL('/register', centralOrigin());
    url.hash = new URLSearchParams({ token: raw }).toString();
    const { invite, issuer, company } = result;
    const delivery = await this.mail.sendInvite(email, {
      inviteUrl: url.href, inviterName: [issuer.firstName, issuer.lastName].join(' ').trim(),
      companyName: company.name, roleName: roleLabel(role),
      recipientName: [invite.firstName, invite.lastName].filter(Boolean).join(' '),
    });
    return { ...invite, success: true, delivery: delivery ? 'submitted' : 'unavailable',
      message: delivery ? 'SMTP принял приглашение' : 'Приглашение сохранено. Отправка не удалась.' };
  }

  async list(actor: TenantContext) {
    if (!can(actor.role, 'users.invite')) throw new ForbiddenException();
    const visibleRoles = ROLES.filter((role) => canGrantRole(actor.role, role));
    const rows = await this.prisma.invitation.findMany({
      where: { companyId: actor.companyId, role: { in: visibleRoles } },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: invitationSummary,
    });
    return rows.map((row) => ({
      ...row, status: row.status === 'PENDING' && row.expiresAt <= new Date() ? 'EXPIRED' : row.status,
    }));
  }

  async revoke(actor: TenantContext, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const current = await currentActor(tx, actor);
      const invite = await tx.invitation.findFirst({ where: { id, companyId: actor.companyId, status: 'PENDING' } });
      if (!invite) throw this.unavailable();
      if (!can(current.role, 'users.invite') || !canGrantRole(current.role, invite.role)) throw new ForbiddenException();
      await tx.invitation.update({ where: { id }, data: { status: 'REVOKED', revokedAt: new Date() } });
      await this.log(tx, actor.companyId, actor.sub, id, 'invitation.revoked');
      return { ok: true };
    });
  }

  async validate(context: BffRequest['crm'], raw: string) {
    this.assertCentral(context);
    const invite = await this.findOpen(this.prisma, raw);
    return { email: invite.email, role: invite.role, firstName: invite.firstName, lastName: invite.lastName,
      companyName: invite.company.name };
  }

  async accept(context: BffRequest['crm'], dto: RegisterByInviteDto) {
    this.assertCentral(context);
    await this.tokens.limit('invite-confirm', context.rateSource, 100, 30 * minute);
    const invitation = await this.findOpen(this.prisma, dto.token);
    const profile = context.token ? await this.sessions.global(context, this.prisma, false).catch((error) => {
      if (!(error instanceof UnauthorizedException)) throw error;
      return null;
    }) : null;
    if (profile && (profile.user.email !== invitation.email || !profile.user.emailVerifiedAt)) {
      throw new ForbiddenException('Войдите с подтверждённым адресом приглашения');
    }
    const passwordHash = !profile && dto.password ? await hashPassword(dto.password) : null;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockCompany(tx, invitation.companyId);
        const invite = await this.findOpen(tx, dto.token);
        const issuer = invite.issuedById ? await tx.companyMember.findFirst({
          where: { companyId: invite.companyId, userId: invite.issuedById, isActive: true, blockedAt: null, user: { blockedAt: null } },
          select: { role: true },
        }) : null;
        if (!issuer || !can(issuer.role, 'users.invite') || !canGrantRole(issuer.role, invite.role)) throw this.unavailable();

        const now = new Date();
        let userId: string;
        if (profile) {
          await lockAccount(tx, profile.userId);
          const current = await this.sessions.global(context, tx, false);
          if (!current.user.emailVerifiedAt || current.user.email !== invite.email) throw this.unavailable();
          userId = current.userId;
        } else {
          const firstName = dto.firstName?.trim();
          if (!passwordHash || !firstName) throw new BadRequestException('Войдите или заполните форму регистрации');
          const user = await tx.user.create({
            data: { email: invite.email, firstName, lastName: dto.lastName?.trim() ?? '', passwordHash,
              emailVerifiedAt: now, registrationOrigin: 'INVITATION' },
          });
          userId = user.id;
        }

        const existing = await tx.companyMember.findUnique({
          where: { companyId_userId: { companyId: invite.companyId, userId } },
        });
        if (existing && (!existing.isActive || existing.blockedAt)) {
          throw new ForbiddenException('Доступ к компании может восстановить её руководитель');
        }
        if (!existing) {
          if (countsAsStaff(invite.role)) await this.billing.assertMemberCapacity(invite.companyId, tx, invite.id);
          await tx.companyMember.create({ data: { companyId: invite.companyId, userId, role: invite.role } });
          if (invite.role === 'client') {
            const target = await tx.client.updateMany({
              where: { id: invite.clientId!, companyId: invite.companyId, portalUserId: null, archivedAt: null, trashedAt: null },
              data: { portalUserId: userId },
            });
            if (target.count !== 1) throw this.unavailable();
          }
        }
        const claim = await tx.invitation.updateMany({
          where: { id: invite.id, status: 'PENDING', expiresAt: { gt: now } },
          data: { status: 'ACCEPTED', acceptedAt: now },
        });
        if (claim.count !== 1) throw this.unavailable();
        await this.log(tx, invite.companyId, userId, invite.id, 'invitation.accepted');
        const href = 'https://' + workspaceHost(invite.company.workspaceSlug!.slug) + '/session/start';
        return { href, ...(profile ? {} : await this.sessions.issue(tx, userId)) };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Не удалось завершить регистрацию. Если у вас есть аккаунт, войдите и подтвердите приглашение.');
      }
      throw error;
    }
  }

  private assertCentral(context: BffRequest['crm']) {
    if (context.host !== centralHost()) throw new NotFoundException();
  }

  private async findOpen(db: Prisma.TransactionClient, raw: string) {
    if (!tokenPattern.test(raw)) throw this.unavailable();
    const invite = await db.invitation.findUnique({
      where: { tokenDigest: digest(raw) },
      include: { company: { select: { name: true, archivedAt: true, workspaceSlug: { select: { slug: true } } } } },
    });
    if (!invite || invite.status !== 'PENDING' || invite.expiresAt <= new Date() || invite.company.archivedAt ||
      !invite.company.workspaceSlug || (invite.role === 'client') !== Boolean(invite.clientId) || invite.role === 'owner') {
      throw this.unavailable();
    }
    return invite;
  }

  private unavailable() {
    return new NotFoundException('Приглашение недоступно или устарело');
  }

  private log(tx: Prisma.TransactionClient, companyId: string, actorId: string, id: string, action: string) {
    return tx.activityLog.create({ data: { companyId, actorId, entity: 'Invitation', entityId: id, action, summary: action } });
  }
}
