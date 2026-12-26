import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import bcrypt from 'bcrypt';
import { assertCan } from '../access';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { centralOrigin, day, dnsLabel, minute, normalizeEmail, normalizeSlug, registrationPlan, reservedSlugs, slugFromHost, workspaceHost } from './auth-config';
import { AccountTokensService, hashPassword, invalidEmailLink, lockAccount } from './account-tokens.service';
import type { AuthPayload } from './auth.types';
import type { BffRequest } from './bff.guard';
import type { ChangeEmailDto, ChangePasswordDto, LoginDto, RegisterCompanyDto, UpdateCompanyDto, UpdateProfileDto } from './dto';
import { globalActive, SessionService } from './session.service';

const dummyHash = '$2b$12$EwOBMZ7DoQDPaPu14Eugne6a6QvCa303m8C3gAnNAkZGRXslAZgQu';
const accepted = { accepted: true };
type CentralContext = BffRequest['crm'];

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly tokens: AccountTokensService,
    private readonly mail: MailService,
  ) {}

  async login(context: CentralContext, dto: LoginDto) {
    const email = normalizeEmail(dto.email);
    await this.tokens.limit('login-source', context.rateSource, 200, 15 * minute);
    await this.tokens.limit('login', email, 12, 15 * minute);
    const user = await this.prisma.user.findUnique({ where: { email } });
    const valid = await bcrypt.compare(dto.password, user?.passwordHash ?? dummyHash);
    if (!valid || !user || user.blockedAt) throw new UnauthorizedException('Неверный email или пароль');
    return this.prisma.$transaction(async (tx) => {
      await lockAccount(tx, user.id);
      const current = await tx.user.findUnique({ where: { id: user.id } });
      if (!current || current.blockedAt || current.passwordHash !== user.passwordHash || current.email !== email) {
        throw new UnauthorizedException('Неверный email или пароль');
      }
      const issued = await this.sessions.issue(tx, user.id, dto.remember);
      if (context.token) {
        const previous = await this.sessions.global(context, tx, false).catch((error) => {
          if (!(error instanceof UnauthorizedException)) throw error;
          return null;
        });
        if (previous) await tx.globalSession.update({ where: { id: previous.id }, data: { revokedAt: new Date() } });
      }
      return { ...issued, workspaces: await this.sessions.workspaces(user.id, tx) };
    });
  }

  async slugSuggestions(companyName: string) {
    const base = normalizeSlug(companyName) || 'company';
    const candidates = [base, ...Array.from({ length: 20 }, (_, i) => {
      const number = String(i + 2);
      return base.slice(0, 62 - number.length).replace(/-+$/, '') + '-' + number;
    })].filter((slug) => slugFromHost(workspaceHost(slug)));
    const occupied = await this.prisma.workspaceSlug.findMany({
      where: { slug: { in: candidates } }, select: { slug: true },
    });
    const taken = new Set(occupied.map(({ slug }) => slug));
    return { suggestions: candidates.filter((slug) => !taken.has(slug)).slice(0, 3) };
  }

  async beginRegistration(context: CentralContext, dto: RegisterCompanyDto) {
    const email = normalizeEmail(dto.email);
    const slug = dto.slug.toLowerCase();
    if (!dnsLabel.test(slug) || reservedSlugs.has(slug) || !slugFromHost(workspaceHost(slug))) {
      throw new BadRequestException('Выберите доступный адрес компании');
    }
    await this.tokens.limit('registration-source', context.rateSource, 100, 30 * minute);
    await this.tokens.limit('registration', email, 5, 30 * minute);
    const exists = await this.prisma.workspaceSlug.findUnique({ where: { slug }, select: { id: true } });
    if (exists) throw new ConflictException('Этот адрес занят. Выберите другой.');
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) return accepted;
    const binding = JSON.stringify({
      slug, companyName: dto.companyName.trim(), firstName: dto.firstName.trim(), lastName: dto.lastName.trim(),
    });
    const raw = await this.tokens.issue(this.prisma, 'REGISTER', email, undefined, binding);
    const delivered = await this.mail.sendAccountLink(email, this.link('/register-company', raw), 'Подтвердите email для регистрации');
    return { ...accepted, delivery: delivered ? 'submitted' : 'unavailable' };
  }

  async finishRegistration(context: CentralContext, raw: string, password: string) {
    await this.tokens.limit('registration-confirm', context.rateSource, 100, 30 * minute);
    await this.tokens.find(this.prisma, 'REGISTER', raw);
    const passwordHash = await hashPassword(password);
    const plan = registrationPlan();
    const version = Number(plan === 'trial' ? process.env.CRM_TRIAL_VERSION ?? '1' : '1');
    if (!Number.isSafeInteger(version) || version < 1) throw new Error('Invalid CRM_TRIAL_VERSION');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const record = await this.tokens.find(tx, 'REGISTER', raw);
        await this.tokens.consume(tx, record.id, record.digest);
        if (!record.binding) throw invalidEmailLink();
        const { slug, companyName, firstName, lastName } = JSON.parse(record.binding) as {
          slug: string; companyName: string; firstName: string; lastName: string;
        };
        if (!slugFromHost(workspaceHost(slug))) throw invalidEmailLink();
        const now = new Date();
        const conditions = await tx.pricingPlanVersion.findFirstOrThrow({
          where: { version, plan: { code: plan } },
        });
        if (plan === 'trial' && (!conditions.trialDays || conditions.maxActiveProjects === null || conditions.maxActiveStaff === null)) {
          throw new Error('Trial requires a duration and preliminary limits');
        }
        if (plan === 'internal-test' && (conditions.trialDays || conditions.maxActiveProjects !== null || conditions.maxActiveStaff !== null)) {
          throw new Error('Internal Test requires unlimited conditions');
        }
        const user = await tx.user.create({
          data: { email: record.email, firstName, lastName, passwordHash, emailVerifiedAt: now,
            registrationOrigin: 'SELF_SERVICE', companyCreatedAt: now },
        });
        const company = await tx.company.create({
          data: { name: companyName, workspaceSlug: { create: { slug } },
            members: { create: { userId: user.id, role: 'owner' } },
          },
        });
        await tx.subscription.create({
          data: {
            companyId: company.id, plan: 'TRIAL', pricingPlanVersionId: conditions.id, startsAt: now,
            expiresAt: conditions.trialDays ? new Date(now.getTime() + conditions.trialDays * day) : null,
            maxProjects: conditions.maxActiveProjects, maxMembers: conditions.maxActiveStaff,
          },
        });
        return { ...await this.sessions.issue(tx, user.id), href: 'https://' + workspaceHost(slug) + '/session/start' };
      });
    } catch (error) {
      this.handleConflict(error, 'Адрес компании или email уже занят. Начните регистрацию заново.');
    }
  }

  async workspaceProfile(context: CentralContext) {
    const row = await this.sessions.workspace(context);
    const company = row.member.company;
    return {
      ...this.sessions.account(row.globalSession.user), role: row.member.role,
      companyId: company.id, companyName: company.name, companyInn: company.inn, companyCity: company.city,
      companyAddress: company.address, companyEmail: company.email,
    };
  }

  async updateCompany(actor: AuthPayload, dto: UpdateCompanyDto) {
    assertCan(actor, 'company.profile.manage');
    const company = await this.prisma.company.update({
      where: { id: actor.companyId },
      data: { name: dto.name.trim(), inn: dto.inn?.trim() || null, city: dto.city?.trim() || null,
        address: dto.address?.trim() || null, email: dto.email?.trim() || null },
    });
    return { companyId: company.id, companyName: company.name, companyInn: company.inn, companyCity: company.city,
      companyAddress: company.address, companyEmail: company.email };
  }

  async updateProfile(context: CentralContext, dto: UpdateProfileDto) {
    const session = await this.sessions.global(context);
    await this.prisma.user.update({
      where: { id: session.userId },
      data: {
        firstName: dto.firstName?.trim(), lastName: dto.lastName?.trim(),
        phone: dto.phone === undefined ? undefined : dto.phone.trim() || null,
        telegram: dto.telegram === undefined ? undefined : dto.telegram.trim() || null,
      },
    });
    return this.sessions.account((await this.sessions.global(context)).user);
  }

  async requestReset(context: CentralContext, value: string) {
    const email = normalizeEmail(value);
    await this.tokens.limit('password-reset-source', context.rateSource, 150, 30 * minute);
    await this.tokens.limit('password-reset', email, 5, 30 * minute);
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, blockedAt: true } });
    const eligible = user && !user.blockedAt ? user : null;
    const raw = await this.tokens.issue(this.prisma, 'RESET_PASSWORD', email, eligible?.id);
    // MailService records SMTP outcomes without exposing recipient or token.
    if (eligible) setImmediate(() => void this.mail.sendAccountLink(email, this.link('/reset-password', raw), 'Восстановление пароля'));
    return accepted;
  }

  async resetPassword(context: CentralContext, raw: string, password: string) {
    await this.tokens.limit('reset-confirm', context.rateSource, 100, 30 * minute);
    const record = await this.tokens.find(this.prisma, 'RESET_PASSWORD', raw);
    if (!record.userId) throw invalidEmailLink();
    const userId = record.userId;
    const passwordHash = await hashPassword(password);
    await this.prisma.$transaction(async (tx) => {
      await lockAccount(tx, userId);
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user || user.blockedAt || user.email !== record.email) throw invalidEmailLink();
      await this.tokens.consume(tx, record.id, record.digest);
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? new Date() } });
      await this.revokeCredentials(tx, userId);
    });
    return { ok: true };
  }

  async changePassword(context: CentralContext, dto: ChangePasswordDto) {
    const session = await this.sessions.global(context);
    await this.tokens.limit('change-password', session.userId, 10, 30 * minute);
    const passwordHash = await hashPassword(dto.password);
    return this.prisma.$transaction(async (tx) => {
      await lockAccount(tx, session.userId);
      await this.sessions.global(context, tx, false);
      const user = await tx.user.findUniqueOrThrow({ where: { id: session.userId } });
      if (!await bcrypt.compare(dto.currentPassword, user.passwordHash)) throw new UnauthorizedException('Текущий пароль неверен');
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
      await this.revokeCredentials(tx, user.id);
      return this.sessions.issue(tx, user.id);
    });
  }

  async requestEmailChange(context: CentralContext, dto: ChangeEmailDto) {
    const session = await this.sessions.global(context);
    const email = normalizeEmail(dto.email);
    await this.tokens.limit('change-email', session.userId, 5, 30 * minute);
    await this.tokens.limit('change-email-recipient', email, 5, 30 * minute);
    const raw = await this.prisma.$transaction(async (tx) => {
      await lockAccount(tx, session.userId);
      await this.sessions.global(context, tx, false);
      const user = await tx.user.findUniqueOrThrow({ where: { id: session.userId } });
      if (!await bcrypt.compare(dto.currentPassword, user.passwordHash)) throw new UnauthorizedException('Текущий пароль неверен');
      if (await tx.user.findFirst({ where: { email, id: { not: user.id } }, select: { id: true } })) {
        throw new ConflictException('Этот email уже используется');
      }
      await tx.accountEmailToken.updateMany({
        where: { userId: user.id, purpose: 'CHANGE_EMAIL', usedAt: null }, data: { usedAt: new Date() },
      });
      return this.tokens.issue(tx, 'CHANGE_EMAIL', email, user.id, session.id);
    });
    const delivered = await this.mail.sendAccountLink(email, this.link('/profile', raw), 'Подтвердите новый email');
    return { delivery: delivered ? 'submitted' : 'unavailable' };
  }

  async confirmEmailChange(context: CentralContext, raw: string) {
    const session = await this.sessions.global(context);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockAccount(tx, session.userId);
        await this.sessions.global(context, tx, false);
        const row = await this.tokens.find(tx, 'CHANGE_EMAIL', raw);
        if (row.userId !== session.userId || row.binding !== session.id) throw invalidEmailLink();
        await this.tokens.consume(tx, row.id, row.digest);
        await tx.user.update({
          where: { id: session.userId }, data: { email: row.email, emailVerifiedAt: new Date() },
        });
        await this.revokeCredentials(tx, session.userId);
        return this.sessions.issue(tx, session.userId);
      });
    } catch (error) {
      this.handleConflict(error, 'Этот email уже используется');
    }
  }

  async listSessions(context: CentralContext) {
    const session = await this.sessions.global(context);
    const now = new Date();
    const rows = await this.prisma.globalSession.findMany({
      where: { userId: session.userId, expiresAt: { gt: now }, revokedAt: null },
      select: { id: true, createdAt: true, seenAt: true, expiresAt: true, revokedAt: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.filter((row) => globalActive(row, now))
      .map(({ id, createdAt, seenAt, expiresAt }) => ({ id, createdAt, seenAt, expiresAt, current: id === session.id }));
  }

  async revokeSessions(context: CentralContext, target: string) {
    const session = await this.sessions.global(context);
    await this.prisma.globalSession.updateMany({
      where: { userId: session.userId, revokedAt: null, id: target === 'others' ? { not: session.id } : target },
      data: { revokedAt: new Date() },
    });
    return { currentRevoked: target === session.id };
  }

  private async revokeCredentials(tx: Prisma.TransactionClient, userId: string) {
    const now = new Date();
    await tx.globalSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
    await tx.accountEmailToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
  }

  private link(path: string, raw: string) {
    const url = new URL(path, centralOrigin());
    url.hash = new URLSearchParams({ token: raw }).toString();
    return url.href;
  }

  private handleConflict(error: unknown, message: string): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(message);
    throw error;
  }
}
