import { createHmac } from 'node:crypto';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { can, canGrantRole } from '@crm/access';
import {
  centralOrigin,
  digest,
  internalBffSecret,
  minute,
} from '../auth/auth-config';
import { roleLabel } from '../auth/role-map';
import { MailService, type MailResult } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';

export function invitationToken(invitationId: string) {
  return createHmac('sha256', internalBffSecret())
    .update('crm.invitation-link.v1:' + invitationId)
    .digest('base64url');
}

@Injectable()
export class InvitationDeliveryService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(InvitationDeliveryService.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => this.wake(), 2_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  wake() {
    if (this.running) return;
    this.running = this.drain()
      .catch(() =>
        this.logger.warn('Не удалось обработать очередь приглашений'),
      )
      .finally(() => {
        this.running = undefined;
      });
  }

  private async drain() {
    const now = new Date();
    await this.prisma.invitationDeliveryAttempt.updateMany({
      where: {
        status: 'SENDING',
        startedAt: { lt: new Date(now.getTime() - 5 * minute) },
      },
      data: {
        status: 'FAILED',
        failureCode: 'SMTP_RESULT_UNKNOWN',
        resolvedAt: now,
      },
    });
    const jobs = await this.prisma.invitationDeliveryAttempt.findMany({
      where: { status: 'QUEUED' },
      orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
      take: 10,
      select: { id: true },
    });
    for (const { id } of jobs) {
      const claimed = await this.prisma.invitationDeliveryAttempt.updateMany({
        where: { id, status: 'QUEUED' },
        data: { status: 'SENDING', startedAt: new Date() },
      });
      if (!claimed.count) continue;
      const result = await this.deliver(id).catch((): MailResult => ({
        accepted: false,
        failureCode: 'MAIL_ERROR',
      }));
      await this.prisma.invitationDeliveryAttempt.updateMany({
        where: { id, status: 'SENDING' },
        data: {
          status: result.accepted ? 'ACCEPTED' : 'FAILED',
          failureCode: result.accepted ? null : result.failureCode,
          resolvedAt: new Date(),
        },
      });
    }
  }

  private async deliver(id: string): Promise<MailResult> {
    const job = await this.prisma.invitationDeliveryAttempt.findUniqueOrThrow({
      where: { id },
      include: {
        invitation: {
          include: {
            company: {
              select: {
                name: true,
                archivedAt: true,
                workspaceSlug: { select: { slug: true } },
              },
            },
            issuedBy: { select: { firstName: true, lastName: true } },
            client: {
              select: { archivedAt: true, trashedAt: true, portalUserId: true },
            },
          },
        },
      },
    });
    const invite = job.invitation;
    const unavailable: MailResult = {
      accepted: false,
      failureCode: 'LINK_UNAVAILABLE',
    };
    if (
      invite.status !== 'PENDING' ||
      invite.expiresAt <= new Date() ||
      invite.company.archivedAt ||
      !invite.company.workspaceSlug ||
      !invite.issuedById ||
      !invite.issuedBy ||
      (invite.role === 'client' &&
        (!invite.client ||
          invite.client.archivedAt ||
          invite.client.trashedAt ||
          invite.client.portalUserId))
    )
      return unavailable;
    const issuer = await this.prisma.companyMember.findFirst({
      where: {
        companyId: invite.companyId,
        userId: invite.issuedById,
        isActive: true,
        blockedAt: null,
        user: { blockedAt: null },
      },
      select: { role: true },
    });
    if (
      !issuer ||
      !can(issuer.role, 'users.invite') ||
      !canGrantRole(issuer.role, invite.role)
    )
      return unavailable;
    const token = invitationToken(invite.id);
    if (digest(token) !== invite.tokenDigest) return unavailable;
    const url = new URL('/register', centralOrigin());
    url.hash = new URLSearchParams({ token }).toString();
    return this.mail.deliverInvite(invite.email, {
      inviteUrl: url.href,
      inviterName: [invite.issuedBy.firstName, invite.issuedBy.lastName]
        .join(' ')
        .trim(),
      companyName: invite.company.name,
      roleName: roleLabel(invite.role),
      recipientName: [invite.firstName, invite.lastName]
        .filter(Boolean)
        .join(' '),
    });
  }
}
