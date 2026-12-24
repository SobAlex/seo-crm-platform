import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { GlobalSession, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { authLifetime, callbackFor, centralHost, challengeFor, digest, safeReturnPath, secretMatches, slugFromHost, token, tokenPattern, workspaceHost } from './auth-config';
import { lockCompany } from './membership-policy';
import type { BffRequest } from './bff.guard';

const accountFields = {
  id: true, email: true, firstName: true, lastName: true, phone: true, telegram: true,
  avatar: true, emailVerifiedAt: true, blockedAt: true,
} satisfies Prisma.UserSelect;

const companyFields = {
  id: true, name: true, archivedAt: true, workspaceSlug: { select: { slug: true } },
  inn: true, city: true, address: true, email: true,
} satisfies Prisma.CompanySelect;

export function globalActive(session: Pick<GlobalSession, 'createdAt' | 'expiresAt' | 'seenAt' | 'revokedAt'>, now: Date) {
  const remembered = session.expiresAt.getTime() - session.createdAt.getTime() > authLifetime.global;
  const idle = remembered ? authLifetime.rememberIdle : authLifetime.globalIdle;
  return !session.revokedAt && session.expiresAt > now && now.getTime() - session.seenAt.getTime() < idle;
}

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  async issue(tx: Prisma.TransactionClient, userId: string, remember = false) {
    const sessionToken = token();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + (remember ? authLifetime.remember : authLifetime.global));
    await tx.globalSession.create({
      data: { userId, digest: digest(sessionToken), expiresAt, createdAt: now, seenAt: now },
    });
    return { sessionToken, expiresAt };
  }

  async global(context: BffRequest['crm'], db: Prisma.TransactionClient = this.prisma, touch = true) {
    if (context.host !== centralHost() || !tokenPattern.test(context.token)) throw new UnauthorizedException();
    const row = await db.globalSession.findUnique({
      where: { digest: digest(context.token) },
      include: { user: { select: accountFields } },
    });
    const now = new Date();
    if (!row || row.user.blockedAt || !globalActive(row, now)) throw new UnauthorizedException();
    if (touch) await this.touchGlobal(db, row, now);
    return row;
  }

  async workspace(context: BffRequest['crm']) {
    const slug = slugFromHost(context.host);
    if (!slug || !tokenPattern.test(context.token)) throw new UnauthorizedException();
    const row = await this.prisma.workspaceSession.findUnique({
      where: { digest: digest(context.token) },
      include: {
        globalSession: { include: { user: { select: accountFields } } },
        member: { include: { company: { select: companyFields } } },
      },
    });
    const now = new Date();
    if (!row || row.host !== context.host || row.revokedAt || row.expiresAt <= now ||
      now.getTime() - row.seenAt.getTime() >= authLifetime.workspaceIdle ||
      !this.membershipActive(row.member, row.globalSession.user, slug) || !globalActive(row.globalSession, now)) {
      throw new UnauthorizedException();
    }
    if (now.getTime() - row.seenAt.getTime() > 60_000) {
      await this.prisma.workspaceSession.updateMany({
        where: { id: row.id, revokedAt: null, seenAt: { lt: now } }, data: { seenAt: now },
      });
    }
    await this.touchGlobal(this.prisma, row.globalSession, now);
    return row;
  }

  async workspaces(userId: string, db: Prisma.TransactionClient = this.prisma) {
    const rows = await db.companyMember.findMany({
      where: { userId, isActive: true, blockedAt: null, company: { archivedAt: null, workspaceSlug: { isNot: null } } },
      select: { role: true, company: { select: companyFields } },
      orderBy: [{ company: { name: 'asc' } }, { companyId: 'asc' }],
    });
    return rows.flatMap(({ role, company }) => {
      const slug = company.workspaceSlug?.slug;
      if (!slug || !slugFromHost(workspaceHost(slug))) return [];
      return [{ slug, name: company.name, role, href: 'https://' + workspaceHost(slug) + '/session/start' }];
    });
  }

  async resolveHost(host: string) {
    const slug = slugFromHost(host);
    const reservation = slug && await this.prisma.workspaceSlug.findUnique({
      where: { slug },
      select: { company: { select: { archivedAt: true } } },
    });
    if (!reservation || !reservation.company || reservation.company.archivedAt) throw new NotFoundException();
  }

  async authorize(context: BffRequest['crm'], input: { target: string; state: string; challenge: string; returnPath: string }) {
    const slug = slugFromHost(input.target);
    if (!slug) throw new NotFoundException();
    const redirectPath = safeReturnPath(input.returnPath);
    const session = await this.global(context);
    const member = await this.prisma.companyMember.findFirst({
      where: { userId: session.userId, company: { workspaceSlug: { slug } } },
      include: { company: { select: companyFields } },
    });
    if (!member || !this.membershipActive(member, session.user, slug)) throw new NotFoundException();
    const code = token();
    const callback = callbackFor(input.target);
    try {
      await this.prisma.workspaceCode.create({
        data: {
          digest: digest(code), globalSessionId: session.id, memberId: member.id, host: input.target,
          callback, state: input.state, challenge: input.challenge, returnPath: redirectPath,
          expiresAt: new Date(Date.now() + authLifetime.code),
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ForbiddenException('Начните переход заново');
      }
      throw error;
    }
    const url = new URL(callback);
    url.searchParams.set('code', code);
    url.searchParams.set('state', input.state);
    return { redirect: url.href };
  }

  async exchange(context: BffRequest['crm'], input: { code: string; verifier: string; state: string; callback: string }) {
    const slug = slugFromHost(context.host);
    if (!slug || input.callback !== callbackFor(context.host)) throw new UnauthorizedException();
    const company = await this.prisma.company.findFirst({
      where: { workspaceSlug: { slug }, archivedAt: null }, select: { id: true },
    });
    if (!company) throw new UnauthorizedException();
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, company.id);
      const row = await tx.workspaceCode.findUnique({
        where: { digest: digest(input.code) },
        include: {
          member: { include: { company: { select: companyFields } } },
          globalSession: { include: { user: { select: accountFields } } },
        },
      });
      const now = new Date();
      if (!row || row.host !== context.host || row.callback !== input.callback || row.usedAt || row.expiresAt <= now ||
        !secretMatches(input.state, row.state) || !secretMatches(challengeFor(input.verifier), row.challenge) ||
        !this.membershipActive(row.member, row.globalSession.user, slug) || !globalActive(row.globalSession, now)) {
        throw new UnauthorizedException();
      }
      const claimed = await tx.workspaceCode.updateMany({
        where: { id: row.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now },
      });
      if (claimed.count !== 1) throw new UnauthorizedException();
      const sessionToken = token();
      const expiresAt = new Date(Math.min(row.globalSession.expiresAt.getTime(), now.getTime() + authLifetime.workspace));
      if (tokenPattern.test(context.token)) {
        await tx.workspaceSession.updateMany({
          where: { digest: digest(context.token), host: context.host, revokedAt: null },
          data: { revokedAt: now },
        });
      }
      await tx.workspaceSession.create({
        data: {
          digest: digest(sessionToken), expiresAt, host: row.host, memberId: row.memberId,
          globalSessionId: row.globalSessionId,
        },
      });
      const role = row.member.role;
      const home = role === 'client' ? '/portal' : role === 'contractor' ? '/tasks' : '/';
      const redirect = role === 'client' || role === 'contractor' || row.returnPath === '/' ? home : row.returnPath;
      return { sessionToken, expiresAt, redirect };
    });
  }

  async logout(context: BffRequest['crm']) {
    if (!tokenPattern.test(context.token)) return;
    const parent = context.host === centralHost()
      ? await this.prisma.globalSession.findUnique({ where: { digest: digest(context.token) } })
      : (await this.prisma.workspaceSession.findFirst({
          where: { digest: digest(context.token), host: context.host, revokedAt: null, expiresAt: { gt: new Date() } },
          include: { globalSession: true },
        }))?.globalSession;
    if (parent) await this.prisma.globalSession.updateMany({ where: { id: parent.id, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  account(user: Prisma.UserGetPayload<{ select: typeof accountFields }>) {
    const { blockedAt: _blockedAt, ...profile } = user;
    return profile;
  }

  private membershipActive(
    member: { userId: string; isActive: boolean; blockedAt: Date | null; company: Prisma.CompanyGetPayload<{ select: typeof companyFields }> },
    user: { id: string; blockedAt: Date | null },
    slug: string,
  ) {
    return member.userId === user.id && member.isActive && !member.blockedAt &&
      !user.blockedAt && !member.company.archivedAt && member.company.workspaceSlug?.slug === slug;
  }

  private async touchGlobal(db: Prisma.TransactionClient, session: GlobalSession, now: Date) {
    if (now.getTime() - session.seenAt.getTime() <= 60_000) return;
    await db.globalSession.updateMany({
      where: { id: session.id, revokedAt: null, seenAt: { lt: now } }, data: { seenAt: now },
    });
  }
}
