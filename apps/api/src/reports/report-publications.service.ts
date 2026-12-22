import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, type ReportPublicationResponse } from '@prisma/client';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { isEmail } from 'class-validator';
import { centralOrigin, digest, internalBffSecret, tokenPattern } from '../auth/auth-config';
import { assertCanWithContext, scopeFor } from '../access';
import type { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { primaryContactEmail } from '../clients/primary-contact';
import { MailService, type MailResult } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { reportWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import { responsibleMember } from '../projects/team';
import { taskPeriod } from '../tasks/task-period';
import type { RespondReportDto, SendReportDto } from './dto';
import { publicReportDocument, REPORT_METRIC_LABELS, type ReportDocument, type ReportMetric } from './report-document';
import { renderReportPdf } from './report-pdf';
import { monthLabel, readSnapshot } from './reports.service';

const DAY = 24 * 60 * 60 * 1000;
const CONTACTS = {
  select: { id: true, email: true, name: true, isPrimary: true },
  orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
} satisfies Prisma.Client$contactsArgs;

function linkToken(id: string) {
  return createHmac('sha256', internalBffSecret()).update('crm.report-link.v1:' + id).digest('base64url');
}

function publicUrl(token: string) {
  return new URL('/public/reports/' + token, centralOrigin()).href;
}

function document(value: Prisma.JsonValue): ReportDocument {
  if (!value || Array.isArray(value) || typeof value !== 'object' || value.kind !== 'report-v1') {
    throw new NotFoundException('Версия отчёта недоступна');
  }
  return value as unknown as ReportDocument;
}

const deliverySelect = { id: true, recipient: true, channel: true, status: true, actorId: true, queuedAt: true,
  startedAt: true, resolvedAt: true, failureCode: true } satisfies Prisma.ReportDeliveryAttemptSelect;
const responseSelect = { status: true, comment: true, respondedAt: true } as const;
const responseFields = (response: Pick<ReportPublicationResponse, keyof typeof responseSelect> | null) => ({
  clientResponse: response?.status ?? null, clientResponseComment: response?.comment ?? null, clientRespondedAt: response?.respondedAt ?? null,
});

@Injectable()
export class ReportPublicationsService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private draining: Promise<void> | undefined;

  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly notifications: NotificationsService) {}

  onModuleInit() {
    this.timer = setInterval(() => this.wake(), 2000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.draining;
  }

  private wake() {
    if (this.draining) return;
    this.draining = this.drain().catch(() => undefined).finally(() => { this.draining = undefined; });
  }

  async list(actor: AuthPayload, reportId: string) {
    const report = await this.prisma.report.findFirst({ where: { ...reportWhere(actor, 'report.view'), id: reportId },
      select: { id: true, status: true, project: { select: { client: { select: { contacts: CONTACTS } } } },
        publications: { orderBy: { version: 'desc' }, select: {
          id: true, version: true, publisherId: true, publishedAt: true, pdfRef: true,
          response: { select: responseSelect },
          links: { select: { id: true, expiresAt: true, revokedAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
          deliveries: { select: deliverySelect, orderBy: { queuedAt: 'desc' } },
        } },
      },
    });
    if (!report) throw new NotFoundException('Отчёт не найден');
    return { publications: report.publications.map(({ response, ...version }) => ({ ...version, ...responseFields(response) })),
      contacts: report.project.client?.contacts ?? [] };
  }

  async publish(actor: AuthPayload, reportId: string) {
    return this.prisma.$transaction(async (tx) => {
      const live = await this.lockActor(tx, actor);
      const report = await tx.report.findFirst({
        where: { ...reportWhere(live, 'report.publish'), id: reportId },
        include: { company: { select: { name: true } }, project: {
          select: { name: true, domain: true, archivedAt: true, targetKpis: true, clientId: true, client: { select: { name: true } },
            members: { where: { projectRole: 'PM', membership: { isActive: true, blockedAt: null }, user: { blockedAt: null } },
              select: { projectRole: true, isPrimary: true, user: { select: { firstName: true, lastName: true, email: true, phone: true } } },
            },
          },
        }, publications: { orderBy: { version: 'desc' }, take: 1, select: { id: true, version: true, publishedAt: true } } },
      });
      if (!report || report.project.archivedAt) throw new NotFoundException('Отчёт не найден');
      const previous = report.publications[0];
      if (report.status === 'PUBLISHED' && previous) return previous;
      if (report.status !== 'ON_REVIEW') throw new ConflictException('Передайте черновик на внутреннюю проверку');
      const snapshot = readSnapshot(report.snapshot, report.month);
      const approvedNotes = await tx.taskComment.findMany({
        where: { ...taskPeriod(report.month).notes, taskId: { in: snapshot.tasks.map(task => task.id) },
          task: { projectId: report.projectId, companyId: live.companyId, trashedAt: null } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { taskId: true, text: true },
      });
      const notesByTask = new Map<string, string[]>();
      for (const note of approvedNotes) {
        if (!notesByTask.has(note.taskId)) notesByTask.set(note.taskId, []);
        notesByTask.get(note.taskId)!.push(note.text);
      }
      const selected = Array.isArray(report.project.targetKpis)
        ? report.project.targetKpis.filter((key): key is ReportMetric => typeof key === 'string' && Object.hasOwn(REPORT_METRIC_LABELS, key)) : [];
      const keys: ReportMetric[] = selected.length ? selected : ['traffic', 'leads'];
      const manager = responsibleMember(report.project.members, 'PM')?.user;
      const version = (previous?.version ?? 0) + 1;
      const publishedAt = new Date();
      const content: ReportDocument = {
        kind: 'report-v1', title: report.title, month: report.month, monthLabel: monthLabel(report.month), version,
        publishedAt: publishedAt.toISOString(), summaryText: report.summaryText,
        agency: { name: report.company.name, managerName: manager ? [manager.firstName, manager.lastName].filter(Boolean).join(' ') : '',
          phone: manager?.phone ?? '', email: manager?.email ?? '' },
        project: { name: report.project.name, domain: report.project.domain ?? '', clientName: report.project.client?.name ?? '' },
        snapshot: { month: report.month, metrics: { visibilityTop10: snapshot.metrics.visibilityTop10,
          ...Object.fromEntries(keys.map((key) => [key, snapshot.metrics[key]])) },
          tasks: snapshot.tasks.map(({ id, title, completedAt }) => ({ title, reportNote: notesByTask.get(id)?.join('<br>') || null, completedAt })) },
        provenance: { reportId: report.id, projectId: report.projectId, draftUpdatedAt: report.updatedAt.toISOString(), period: report.month },
      };
      const pdf = await renderReportPdf(content);
      const publication = await tx.reportPublication.create({ data: {
        reportId, version, publishedAt, publisherId: live.sub, audienceClientId: report.project.clientId,
        content: content as unknown as Prisma.InputJsonValue, pdfRef: createHash('sha256').update(pdf).digest('hex'),
        pdf: { create: { bytes: new Uint8Array(pdf) } },
      }, select: { id: true, version: true, publishedAt: true } });
      await tx.report.update({ where: { id: report.id }, data: { status: 'PUBLISHED' } });
      await tx.activityLog.create({ data: { companyId: live.companyId, projectId: report.projectId, actorId: live.sub,
        entity: 'ReportPublication', entityId: publication.id, action: 'report.published', summary: 'Опубликована версия отчёта',
        metadata: { reportId, version },
      } });
      return publication;
    });
  }

  async createLink(actor: AuthPayload, reportId: string, publicationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const live = await this.lockActor(tx, actor);
      await this.ownedPublication(tx, live, reportId, publicationId, 'report.send');
      return this.newLink(tx, publicationId);
    });
  }

  async revokeLink(actor: AuthPayload, reportId: string, publicationId: string, linkId: string) {
    return this.prisma.$transaction(async (tx) => {
      const live = await this.lockActor(tx, actor);
      await this.ownedPublication(tx, live, reportId, publicationId, 'report.send');
      const link = await tx.reportPublicationLink.findFirst({ where: { id: linkId, publicationId }, select: { id: true, revokedAt: true } });
      if (!link) throw new NotFoundException('Ссылка не найдена');
      return link.revokedAt ? link : tx.reportPublicationLink.update({ where: { id: link.id }, data: { revokedAt: new Date() },
        select: { id: true, revokedAt: true },
      });
    });
  }

  async queue(actor: AuthPayload, reportId: string, dto: SendReportDto) {
    const attempt = await this.prisma.$transaction(async (tx) => {
      const live = await this.lockActor(tx, actor);
      const publication = await this.ownedPublication(tx, live, reportId, dto.publicationId, 'report.send');
      const key = { publicationId: publication.id, requestId: dto.requestId };
      const existing = await tx.reportDeliveryAttempt.findUnique({ where: { publicationId_requestId: key }, select: deliverySelect });
      if (existing) return existing;
      const client = await tx.client.findFirst({ where: { id: publication.report.project.clientId ?? '',
        companyId: live.companyId, trashedAt: null, archivedAt: null }, select: { contactEmail: true, contacts: CONTACTS } });
      const selected = dto.contactId ? client?.contacts.find(({ id }) => id === dto.contactId) : undefined;
      if (dto.contactId && !selected) throw new NotFoundException('Контакт клиента не найден');
      const recipient = (dto.email ?? (selected ? selected.email : primaryContactEmail(client && {
        contactEmail: client.contactEmail, contacts: client.contacts.filter(({ isPrimary }) => isPrimary),
      })) ?? '').trim().toLowerCase();
      if (!isEmail(recipient)) throw new BadRequestException('Укажите email получателя');
      if (dto.channel === 'PDF' && !publication.pdfRef) throw new ConflictException('PDF этой версии недоступен');
      const link = dto.channel === 'LINK' ? await this.newLink(tx, publication.id) : null;
      return tx.reportDeliveryAttempt.create({ data: { ...key, recipient, channel: dto.channel, actorId: live.sub,
        linkId: link?.id ?? null }, select: deliverySelect });
    });
    this.wake();
    return attempt;
  }

  async readPublic(token: string, companyId?: string) {
    if (!tokenPattern.test(token)) return null;
    const link = await this.prisma.reportPublicationLink.findFirst({
      where: { tokenDigest: digest(token), revokedAt: null, expiresAt: { gt: new Date() }, publication: {
        report: { archivedAt: null, trashedAt: null, ...(companyId && { companyId }),
          company: { archivedAt: null }, project: { trashedAt: null, archivedAt: null, status: { not: 'ARCHIVED' } },
        },
      } },
      include: { publication: { select: { id: true, content: true } } },
    });
    return link ? { ...publicReportDocument(document(link.publication.content)), pdfAvailable: true } : null;
  }

  async internalPdf(actor: AuthPayload, reportId: string, publicationId: string) {
    const publication = await this.ownedPublication(this.prisma, actor, reportId, publicationId, 'report.view');
    return this.pdf(publication.id);
  }

  async portalList(actor: AuthPayload) {
    const rows = await this.prisma.reportPublication.findMany({ where: this.portalWhere(actor),
      orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }], select: { id: true, content: true, pdfRef: true, response: { select: responseSelect },
        report: { select: { projectId: true } },
      },
    });
    return rows.flatMap((row) => {
      if (!row.content || Array.isArray(row.content) || typeof row.content !== 'object' || row.content.kind !== 'report-v1') return [];
      const report = document(row.content);
      return [{ id: row.id, projectId: row.report.projectId, ...publicReportDocument(report), ...responseFields(row.response), pdfAvailable: Boolean(row.pdfRef) }];
    });
  }

  async portalPdf(actor: AuthPayload, publicationId: string) {
    const row = await this.prisma.reportPublicationPdf.findFirst({ where: { publicationId,
      publication: this.portalWhere(actor) }, select: { bytes: true } });
    if (!row) throw new NotFoundException('Версия отчёта не найдена');
    return Buffer.from(row.bytes);
  }

  async respond(actor: AuthPayload, publicationId: string, dto: RespondReportDto) {
    const comment = dto.comment?.trim() || null;
    if (dto.status === 'REJECTED' && !comment) throw new BadRequestException('Укажите причину отклонения');
    return this.prisma.$transaction(async tx => {
      const live = await this.lockActor(tx, actor);
      const row = await tx.reportPublication.findFirst({ where: { ...this.portalWhere(live), id: publicationId },
        select: { response: { select: responseSelect }, version: true, publisherId: true,
          deliveries: { where: { status: { in: ['ACCEPTED', 'DELIVERED'] }, actorId: { not: null } },
            orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }], select: { actorId: true } },
          report: { select: { id: true, projectId: true, title: true, authorId: true } },
        },
      });
      if (!row) throw new NotFoundException('Версия отчёта не найдена');
      if (row.response) {
        if (row.response.status !== dto.status || row.response.comment !== comment) {
          throw new ConflictException('Ответ на эту версию уже записан');
        }
        return responseFields(row.response);
      }
      const saved = await tx.reportPublicationResponse.create({
        data: { publicationId, status: dto.status, comment, respondedById: live.sub },
        select: responseSelect,
      });
      const candidates = [...new Set([...row.deliveries.map(delivery => delivery.actorId), row.report.authorId, row.publisherId]
        .filter((id): id is string => Boolean(id)))];
      const staff = candidates.length ? await tx.companyMember.findMany({
        where: { companyId: live.companyId, userId: { in: candidates }, isActive: true, blockedAt: null, user: { blockedAt: null } },
        select: { userId: true, role: true, projectMemberMembershipRefs: { where: { projectId: row.report.projectId }, select: { id: true } } },
      }) : [];
      const recipient = candidates.find(id => staff.some(member => {
        if (member.userId !== id) return false;
        const scope = scopeFor({ ...live, role: member.role }, 'report.view');
        return scope === 'workspace' || scope === 'member' && member.projectMemberMembershipRefs.length > 0;
      }));
      const title = dto.status === 'APPROVED' ? 'Клиент согласовал отчёт' : 'Клиент отклонил отчёт';
      await tx.activityLog.create({ data: { companyId: live.companyId, projectId: row.report.projectId, actorId: live.sub,
        entity: 'ReportPublication', entityId: publicationId, action: 'report.client.responded', summary: title,
        metadata: { reportId: row.report.id, version: row.version, status: dto.status },
      } });
      if (recipient) await this.notifications.record(tx, [{ companyId: live.companyId, userId: recipient,
        type: 'REPORT_READY', title, message: `${row.report.title} · версия ${row.version}`, link: '/reports/' + row.report.id,
        eventKey: 'report:client:' + publicationId, objectId: row.report.id, actorId: live.sub,
      }]);
      return responseFields(saved);
    });
  }

  private portalWhere(actor: AuthPayload): Prisma.ReportPublicationWhereInput {
    assertCanWithContext(actor, 'portal.view', { isPortalClient: true });
    const client = { companyId: actor.companyId, portalUserId: actor.sub, trashedAt: null, archivedAt: null,
      portalMembership: { is: { id: actor.memberId, role: 'client' as const, isActive: true, blockedAt: null } } };
    return { audienceClient: client, report: { companyId: actor.companyId, archivedAt: null, trashedAt: null, project: {
      companyId: actor.companyId, trashedAt: null, archivedAt: null, status: { not: 'ARCHIVED' },
      client,
    } } };
  }

  async publicPdf(token: string) {
    if (!tokenPattern.test(token)) throw new NotFoundException('Отчёт не найден');
    const row = await this.prisma.reportPublicationPdf.findFirst({ where: { publication: {
      report: { archivedAt: null, trashedAt: null, company: { archivedAt: null },
        project: { trashedAt: null, archivedAt: null, status: { not: 'ARCHIVED' } } },
      links: { some: { tokenDigest: digest(token), revokedAt: null, expiresAt: { gt: new Date() } } },
    } }, select: { bytes: true } });
    if (!row) throw new NotFoundException('Отчёт не найден');
    return Buffer.from(row.bytes);
  }

  private async pdf(publicationId: string) {
    const row = await this.prisma.reportPublicationPdf.findUnique({ where: { publicationId }, select: { bytes: true } });
    if (!row) throw new NotFoundException('PDF не найден');
    return Buffer.from(row.bytes);
  }

  private async lockActor(tx: Prisma.TransactionClient, actor: AuthPayload) {
    await lockCompany(tx, actor.companyId);
    return currentActor(tx, actor);
  }

  private async ownedPublication(tx: Prisma.TransactionClient, actor: AuthPayload, reportId: string, publicationId: string,
    action: 'report.view' | 'report.send',
  ) {
    const row = await tx.reportPublication.findFirst({ where: { id: publicationId, reportId, report: reportWhere(actor, action) },
      select: { id: true, pdfRef: true, report: { select: { project: { select: { clientId: true } } } } } });
    if (!row) throw new NotFoundException('Версия отчёта не найдена');
    return row;
  }

  private async newLink(tx: Prisma.TransactionClient, publicationId: string) {
    const days = Number(process.env.CRM_REPORT_LINK_DAYS ?? 30);
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('CRM_REPORT_LINK_DAYS must be between 1 and 365');
    const id = randomUUID();
    const token = linkToken(id);
    const expiresAt = new Date(Date.now() + days * DAY);
    await tx.reportPublicationLink.create({ data: { id, publicationId, tokenDigest: digest(token), expiresAt } });
    return { id, url: publicUrl(token), expiresAt };
  }

  private async drain() {
    const cutoff = new Date(Date.now() - 5 * 60_000);
    await this.prisma.reportDeliveryAttempt.updateMany({ where: { status: 'SENDING', startedAt: { lt: cutoff } },
      data: { status: 'FAILED', failureCode: 'SMTP_RESULT_UNKNOWN', resolvedAt: new Date() },
    });
    const jobs = await this.prisma.reportDeliveryAttempt.findMany({ where: { status: 'QUEUED', requestId: { not: null } },
      orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }], take: 10, select: { id: true } });
    for (const { id } of jobs) await this.dispatch(id);
  }

  private async dispatch(id: string) {
    const claimed = await this.prisma.reportDeliveryAttempt.updateMany({ where: { id, status: 'QUEUED' },
      data: { status: 'SENDING', startedAt: new Date() } });
    if (!claimed.count) return;
    const job = await this.prisma.reportDeliveryAttempt.findUniqueOrThrow({ where: { id },
      include: { publication: { select: { content: true, report: { select: {
        archivedAt: true, trashedAt: true, company: { select: { archivedAt: true } }, project: { select: { trashedAt: true } },
      } } } },
        link: { select: { id: true, tokenDigest: true, expiresAt: true, revokedAt: true } },
      },
    });
    let result: MailResult;
    try {
      const content = document(job.publication.content);
      const info = { title: content.title, companyName: content.agency.name };
      if (job.publication.report.archivedAt || job.publication.report.trashedAt || job.publication.report.project.trashedAt ||
        job.publication.report.company.archivedAt) {
        result = { accepted: false, failureCode: 'REPORT_UNAVAILABLE' };
      } else if (job.channel === 'PDF') {
        result = await this.mail.deliverReport(job.recipient, { ...info, pdf: await this.pdf(job.publicationId) });
      } else {
        const token = job.link ? linkToken(job.link.id) : '';
        const valid = job.link && !job.link.revokedAt && job.link.expiresAt && job.link.expiresAt > new Date() && digest(token) === job.link.tokenDigest;
        result = valid ? await this.mail.deliverReport(job.recipient, { ...info, url: publicUrl(token) })
          : { accepted: false, failureCode: 'LINK_UNAVAILABLE' };
      }
    } catch {
      result = { accepted: false, failureCode: 'MAIL_ERROR' };
    }
    await this.prisma.reportDeliveryAttempt.updateMany({ where: { id, status: 'SENDING' }, data: {
      status: result.accepted ? 'ACCEPTED' : 'FAILED', failureCode: result.accepted ? null : result.failureCode, resolvedAt: new Date(),
    } });
  }
}
