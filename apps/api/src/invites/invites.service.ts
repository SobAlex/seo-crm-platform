import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { can, canGrantRole, ROLES } from '@crm/access';
import { Prisma, type Invitation } from '@prisma/client';
import { AccountTokensService, hashPassword, lockAccount } from '../auth/account-tokens.service';
import {
  authLifetime,
  centralHost,
  digest,
  minute,
  normalizeEmail,
  tokenPattern,
  workspaceHost,
} from '../auth/auth-config';
import type { TenantContext } from '../auth/auth.types';
import type { BffRequest } from '../auth/bff.guard';
import type { RegisterByInviteDto } from '../auth/dto';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { toDbRole } from '../auth/role-map';
import { SessionService } from '../auth/session.service';
import { BillingService, countsAsStaff } from '../billing/billing.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateInviteDto } from './dto';
import {
  InvitationDeliveryService,
  invitationToken,
} from './invitation-delivery.service';

const invitationSummary = {
  id: true, role: true, email: true, firstName: true, lastName: true, expiresAt: true,
  status: true, clientId: true, createdAt: true, revokedAt: true, acceptedAt: true,
  deliveries: {
    orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }],
    take: 1,
    select: { status: true, failureCode: true },
  },
} satisfies Prisma.InvitationSelect;

type InvitationSummary = Prisma.InvitationGetPayload<{
  select: typeof invitationSummary;
}>;

function present({ deliveries: [attempt], ...invite }: InvitationSummary) {
  return {
    ...invite,
    status:
      invite.status === 'PENDING' && invite.expiresAt <= new Date()
        ? ('EXPIRED' as const)
        : invite.status,
    deliveryStatus: attempt?.status ?? null,
    deliveryFailure: attempt?.failureCode ?? null,
  };
}

@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly delivery: InvitationDeliveryService,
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
    const firstName = dto.firstName?.trim() || null;
    const lastName = dto.lastName?.trim() || null;
    const result = await this.prisma.$transaction(async (tx) => {
      const company = await lockCompany(tx, actor.companyId);
      const current = await currentActor(tx, actor);
      if (!can(current.role, 'users.invite') || !canGrantRole(current.role, role)) throw new ForbiddenException('Эта роль недоступна');
      if (dto.requestId) {
        const previous = await tx.invitation.findUnique({
          where: {
            companyId_issuedById_requestId: {
              companyId: company.id,
              issuedById: current.sub,
              requestId: dto.requestId,
            },
          },
          select: invitationSummary,
        });
        if (previous) {
          if (
            previous.email !== email ||
            previous.role !== role ||
            previous.clientId !== (dto.clientId ?? null) ||
            previous.firstName !== firstName ||
            previous.lastName !== lastName
          ) {
            throw new ConflictException(
              'Этот запрос уже использован для другого приглашения',
            );
          }
          return previous;
        }
      }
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
      const id = randomUUID();
      const invite = await tx.invitation.create({
        data: {
          id,
          companyId: company.id,
          email,
          role,
          firstName,
          lastName,
          clientId: dto.clientId,
          requestId: dto.requestId,
          tokenDigest: digest(invitationToken(id)),
          issuedById: current.sub,
          expiresAt: new Date(now.getTime() + authLifetime.invite),
          deliveries: { create: {} },
        },
        select: invitationSummary,
      });
      await this.log(tx, company.id, actor.sub, invite.id, 'invitation.issued');
      return invite;
    });

    this.delivery.wake();
    const invite = present(result);
    const delivery =
      invite.deliveryStatus === 'ACCEPTED'
        ? 'submitted'
        : invite.deliveryStatus === 'FAILED'
          ? 'unavailable'
          : 'queued';
    const message =
      delivery === 'submitted'
        ? 'SMTP принял приглашение'
        : delivery === 'unavailable'
          ? 'Приглашение сохранено. Отправьте письмо повторно из списка приглашений.'
          : 'Приглашение создано, письмо ожидает отправки.';
    return { ...invite, success: true, delivery, message };
  }

  async list(actor: TenantContext, clientId?: string, scope?: string) {
    if (!can(actor.role, 'users.invite')) throw new ForbiddenException();
    const visibleRoles = ROLES.filter(
      (role) =>
        canGrantRole(actor.role, role) &&
        (clientId ? role === 'client' : scope !== 'staff' || role !== 'client'),
    );
    const rows = await this.prisma.invitation.findMany({
      where: {
        companyId: actor.companyId,
        role: { in: visibleRoles },
        ...(clientId && { clientId }),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: invitationSummary,
    });
    return rows.map(present);
  }

  async retry(actor: TenantContext, id: string, requestId: string) {
    await this.tokens.limit('invite-sender', actor.memberId, 40, 30 * minute);
    const queued = await this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const current = await currentActor(tx, actor);
      const row = await tx.invitation.findFirst({
        where: { id, companyId: actor.companyId },
        select: invitationSummary,
      });
      if (!row) throw this.unavailable();
      if (
        !can(current.role, 'users.invite') ||
        !canGrantRole(current.role, row.role)
      )
        throw new ForbiddenException();
      const previous = await tx.invitationDeliveryAttempt.findUnique({
        where: { invitationId_requestId: { invitationId: id, requestId } },
      });
      if (previous) return present(row);
      if (row.status !== 'PENDING' || row.expiresAt <= new Date())
        throw this.unavailable();
      const latest = row.deliveries[0];
      if (latest?.status === 'QUEUED' || latest?.status === 'SENDING')
        return present(row);
      const invite = await tx.invitation.update({
        where: { id },
        data: {
          tokenDigest: digest(invitationToken(id)),
          deliveries: { create: { requestId } },
        },
        select: invitationSummary,
      });
      await this.log(
        tx,
        actor.companyId,
        actor.sub,
        id,
        'invitation.delivery_retried',
      );
      return present(invite);
    });
    this.delivery.wake();
    return queued;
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
    await this.tokens.limit(
      'invite-validate',
      context.rateSource,
      100,
      30 * minute,
    );
    const invite = await this.findInvitation(this.prisma, raw);
    const profile = await this.currentProfile(context);
    const matching = profile?.user.email === invite.email;
    let mode: 'create' | 'login' | 'accept' | 'continue' | 'switch' | 'verify';
    if (invite.status === 'ACCEPTED') {
      if (
        !matching ||
        !profile?.user.emailVerifiedAt ||
        !(await this.resumeAccepted(this.prisma, invite, profile.userId))
      ) {
        throw new NotFoundException(
          'Приглашение уже использовано. Войдите в свой аккаунт или запросите новое приглашение.',
        );
      }
      mode = 'continue';
    } else if (profile) {
      mode = !matching
        ? 'switch'
        : profile.user.emailVerifiedAt
          ? 'accept'
          : 'verify';
    } else {
      const account = await this.prisma.user.findUnique({
        where: { email: invite.email },
        select: { id: true },
      });
      mode = account ? 'login' : 'create';
    }
    return { email: invite.email, role: invite.role, firstName: invite.firstName, lastName: invite.lastName,
      companyName: invite.company.name,
      mode,
    };
  }

  async accept(context: BffRequest['crm'], dto: RegisterByInviteDto) {
    this.assertCentral(context);
    await this.tokens.limit('invite-confirm', context.rateSource, 100, 30 * minute);
    const invitation = await this.findInvitation(this.prisma, dto.token);
    const profile = await this.currentProfile(context);
    if (profile && (profile.user.email !== invitation.email || !profile.user.emailVerifiedAt)) {
      throw new ForbiddenException('Войдите с подтверждённым адресом приглашения');
    }
    const passwordHash =
      !profile && invitation.status === 'PENDING' && dto.password
        ? await hashPassword(dto.password)
        : null;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockCompany(tx, invitation.companyId);
        const invite = await this.findInvitation(tx, dto.token);
        if (invite.status === 'ACCEPTED') {
          if (profile) {
            const account = await this.sessions.global(context, tx, false);
            if (
              account.user.email === invite.email &&
              account.user.emailVerifiedAt &&
              (await this.resumeAccepted(tx, invite, account.userId))
            ) {
              return {
                href: this.workspaceUrl(invite.company.workspaceSlug!.slug),
              };
            }
          }
          throw new NotFoundException('Приглашение уже использовано');
        }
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
        if (
          existing &&
          (existing.role !== invite.role ||
            (invite.role === 'client' &&
              !(await this.resumeAccepted(tx, invite, userId))))
        ) {
          throw new ConflictException(
            'Действующий доступ не соответствует приглашению. Обратитесь к руководителю компании.',
          );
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
        const href = this.workspaceUrl(invite.company.workspaceSlug!.slug);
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

  private async findInvitation(db: Prisma.TransactionClient, raw: string) {
    if (!tokenPattern.test(raw)) throw this.unavailable();
    const invite = await db.invitation.findUnique({
      where: { tokenDigest: digest(raw) },
      include: { company: { select: { name: true, archivedAt: true, workspaceSlug: { select: { slug: true } } } } },
    });
    if (
      !invite ||
      invite.company.archivedAt ||
      !invite.company.workspaceSlug || (invite.role === 'client') !== Boolean(invite.clientId) || invite.role === 'owner') {
      throw this.unavailable();
    }
    if (invite.status === 'REVOKED')
      throw new NotFoundException(
        'Приглашение отозвано. Запросите новое приглашение.',
      );
    if (
      invite.status === 'EXPIRED' ||
      (invite.status === 'PENDING' && invite.expiresAt <= new Date())
    ) {
      throw new NotFoundException(
        'Срок приглашения истёк. Запросите новое приглашение.',
      );
    }
    return invite;
  }

  private currentProfile(context: BffRequest['crm']) {
    return context.token
      ? this.sessions.global(context, this.prisma, false).catch((error) => {
          if (!(error instanceof UnauthorizedException)) throw error;
          return null;
        })
      : Promise.resolve(null);
  }

  private resumeAccepted(
    db: Prisma.TransactionClient,
    invite: Pick<Invitation, 'companyId' | 'clientId' | 'role'>,
    userId: string,
  ) {
    return db.companyMember.findFirst({
      where: {
        companyId: invite.companyId,
        userId,
        role: invite.role,
        isActive: true,
        blockedAt: null,
        user: { blockedAt: null },
        ...(invite.role === 'client' && {
          portalCard: {
            is: {
              id: invite.clientId!,
              archivedAt: null,
              trashedAt: null,
            },
          },
        }),
      },
      select: { id: true },
    });
  }

  private workspaceUrl(slug: string) {
    return 'https://' + workspaceHost(slug) + '/session/start';
  }

  private unavailable() {
    return new NotFoundException('Приглашение недоступно или устарело');
  }

  private log(tx: Prisma.TransactionClient, companyId: string, actorId: string, id: string, action: string) {
    return tx.activityLog.create({ data: { companyId, actorId, entity: 'Invitation', entityId: id, action, summary: action } });
  }
}
