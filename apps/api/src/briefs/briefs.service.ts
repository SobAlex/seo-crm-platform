import { NotificationsService } from '../notifications/notifications.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { BriefStatus, Prisma, type ClientBrief } from '@prisma/client';
import { isEmail } from 'class-validator';
import { digest, tokenPattern } from '../auth/auth-config';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { assertCan } from '../access';
import { AuthPayload } from '../auth/auth.types';
import { resolveClientId } from '../clients/clients.service';
import { primaryContactEmail } from '../clients/primary-contact';
import { MailService, type MailResult } from '../mail/mail.service';
import { projectWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import { projectSlug } from '../projects/slugs';
import {
  ensureClientBriefQuestions,
  generateBriefPublicToken,
  mapTemplateQuestionsForSnapshot,
  normalizeBriefFieldType,
  normalizeBriefOptions,
} from './brief-snapshot';
import { activeBriefToken, briefPublicUrl, issueBriefLink, type BriefLinkState } from './brief-link';
import { SendBriefEmailDto, SubmitBriefDto } from './dto';

const delivery = { id: true, status: true, recipient: true, actorId: true, queuedAt: true,
  startedAt: true, resolvedAt: true, failureCode: true } satisfies Prisma.BriefDeliveryAttemptSelect;

@Injectable()
export class BriefsService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;

  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly notifications: NotificationsService) {}

  onModuleInit() {
    this.timer = setInterval(() => this.wake(), 2000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  private wake() {
    if (this.running) return;
    this.running = this.drain().catch(() => undefined).finally(() => { this.running = undefined; });
  }

  async getPublic(publicToken: string) {
    const brief = await this.findByTokenOrFail(publicToken);
    return this.present(brief, true);
  }

  async submitPublic(publicToken: string, dto: SubmitBriefDto) {
    const brief = await this.findByTokenOrFail(publicToken);
    if (brief.status === BriefStatus.COMPLETED || brief.completedAt) {
      throw new BadRequestException('Ответы на эту анкету уже сохранены');
    }
    const questions = await ensureClientBriefQuestions(this.prisma, brief.id, brief.briefTemplateId);
    if (!questions.length) {
      throw new BadRequestException('В этой анкете нет вопросов для заполнения');
    }

    const byQuestionId = new Map(dto.answers.map((item) => [item.questionId, item]));
    const questionIds = new Set(questions.map(({ id }) => id));
    if (byQuestionId.size !== dto.answers.length || [...byQuestionId.keys()].some(id => !questionIds.has(id))) {
      throw new BadRequestException('Ответы должны относиться к вопросам этой анкеты');
    }
    const missing: string[] = [];

    const records = questions.map((q) => {
      const type = normalizeBriefFieldType(q.fieldType);
      const allowed = normalizeBriefOptions(q.options);
      const input = byQuestionId.get(q.id);

      if (type === 'TEXT') {
        const text = (input?.textAnswer ?? input?.answerText ?? '').trim();
        if (q.isRequired && !text) missing.push(q.question);
        return {
          briefId: brief.id,
          clientQuestionId: q.id,
          answerText: text || null,
          selectedOptions: [] as string[],
        };
      }

      const rawSelected = Array.isArray(input?.selectedOptions)
        ? input!.selectedOptions.map((item) => item.trim()).filter(Boolean)
        : [];
      const selected = [...new Set(rawSelected)];
      if (selected.some(option => !allowed.includes(option)) || (type === 'RADIO' && selected.length > 1)) {
        throw new BadRequestException('Укажите допустимый вариант ответа');
      }

      if (q.isRequired && selected.length === 0) missing.push(q.question);
      return {
        briefId: brief.id,
        clientQuestionId: q.id,
        answerText: selected.length ? selected.join(', ') : null,
        selectedOptions: selected,
      };
    });

    if (missing.length > 0) {
      throw new BadRequestException(`Заполните обязательные вопросы: ${missing.join('; ')}`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ClientBrief" WHERE id = ${brief.id} FOR UPDATE`;
      const current = await this.findByTokenOrFail(publicToken, tx);
      if (current.id !== brief.id || current.status !== BriefStatus.SENT || current.completedAt) {
        throw new ConflictException('Анкета уже закрыта для ответа');
      }
      await tx.briefAnswer.deleteMany({ where: { briefId: brief.id } });
      await tx.briefAnswer.createMany({ data: records });
      await tx.clientBrief.update({
        where: { id: brief.id },
        data: {
          status: BriefStatus.COMPLETED,
          completedAt: new Date(),
        },
      });
      const owner = await tx.briefDeliveryAttempt.findFirst({ where: { briefId: brief.id, actorId: { not: null } },
        orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }], select: { actorId: true },
      }) ?? await tx.activityLog.findFirst({ where: { entity: 'ClientBrief', entityId: brief.id, action: 'brief.link.issued' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { actorId: true },
      });
      if (owner?.actorId) await this.notifications.record(tx, [{ companyId: current.client.companyId, userId: owner.actorId,
        type: 'BRIEF_COMPLETED', eventKey: 'brief:completed:' + brief.id, objectId: brief.id,
        title: 'Клиент заполнил бриф', message: 'Ответы сохранены в рабочей анкете.', link: '/brief/' + brief.id,
      }]);
    });

    const refreshed = await this.findByTokenOrFail(publicToken);
    return this.present(refreshed, true);
  }

  async getOne(actor: AuthPayload, idOrToken: string) {
    assertCan(actor, 'client.view');
    const brief = await this.prisma.clientBrief.findFirst({
      where: {
        id: idOrToken,
        archivedAt: null, trashedAt: null,
        client: { companyId: actor.companyId, trashedAt: null },
      },
      include: {
        client: {
          include: {
            company: { select: { name: true } },
            projects: { where: projectWhere(actor, 'project.view'), select: { id: true, name: true, domain: true, status: true } },
          },
        },
        briefTemplate: {
          include: {
            questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
          },
        },
        questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
        answers: true,
        deliveryAttempts: { orderBy: { queuedAt: 'desc' }, select: delivery },
      },
    });
    if (!brief) throw new NotFoundException('Бриф не найден');

    const revisions = await this.prisma.clientBrief.findMany({ where: { clientId: brief.clientId, archivedAt: null, trashedAt: null },
      select: { id: true, revision: true, status: true, completedAt: true, createdAt: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return { ...await this.present(brief), deliveries: brief.deliveryAttempts, revisions };
  }

  async createForClient(actor: AuthPayload, rawClientId: string, templateId?: string) {
    return this.withActor(actor, async (tx, live) => {
      const clientId = resolveClientId(rawClientId);
      const client = await tx.client.findFirst({ where: { id: clientId, companyId: live.companyId, trashedAt: null, archivedAt: null }, select: { id: true } });
      if (!client) throw new NotFoundException('Клиент не найден');
      const latest = await tx.clientBrief.findFirst({ where: { clientId, archivedAt: null, trashedAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      if (latest?.status === 'DRAFT' || latest?.status === 'SENT') return this.summary(latest);
      const template = await tx.briefTemplate.findFirst({
        where: { companyId: live.companyId, archivedAt: null, trashedAt: null, questions: { some: {} }, ...(templateId && { id: templateId }) },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      if (!template) throw new BadRequestException('Выберите действующий шаблон с вопросами');
      const brief = await tx.clientBrief.create({ data: { clientId, briefTemplateId: template.id, title: template.title,
        publicToken: generateBriefPublicToken(), controlledLink: true,
        questions: { create: mapTemplateQuestionsForSnapshot(template.questions) },
      } });
      await this.log(tx, live, brief, 'brief.created', 'Создан рабочий бриф');
      return this.summary(brief);
    });
  }

  async markSent(actor: AuthPayload, id: string, replace = false) {
    return this.withActor(actor, async (tx, live) => {
      const brief = await this.owned(tx, live, id);
      return this.summary(await this.enableLink(tx, live, brief, replace));
    });
  }

  async close(actor: AuthPayload, id: string, revokeOnly = false) {
    return this.withActor(actor, async (tx, live) => {
      const brief = await this.owned(tx, live, id);
      await tx.$queryRaw`SELECT id FROM "ClientBrief" WHERE id = ${id} FOR UPDATE`;
      const current = await this.owned(tx, live, id);
      if (current.status === 'CLOSED' || (revokeOnly && current.linkRevokedAt)) return this.summary(current);
      const saved = await tx.clientBrief.update({ where: { id }, data: { controlledLink: true, linkRevokedAt: new Date(),
        ...(!revokeOnly && current.status !== 'COMPLETED' && { status: 'CLOSED' }),
      } });
      await this.log(tx, live, brief, revokeOnly ? 'brief.link.revoked' : 'brief.closed', revokeOnly ? 'Ссылка отозвана' : 'Анкета закрыта');
      return this.summary(saved);
    });
  }

  async reopen(actor: AuthPayload, id: string) {
    return this.withActor(actor, async (tx, live) => {
      const brief = await this.owned(tx, live, id);
      if (!['COMPLETED', 'CLOSED'].includes(brief.status)) throw new ConflictException('Повторно открывается закрытая анкета');
      const existing = await tx.clientBrief.findUnique({ where: { priorBriefId: id } });
      if (existing) return this.summary(existing);
      const questions = await ensureClientBriefQuestions(tx, id, brief.briefTemplateId);
      if (!questions.length) throw new ConflictException('Исторические вопросы брифа недоступны');
      const saved = await tx.clientBrief.create({ data: { clientId: brief.clientId, briefTemplateId: brief.briefTemplateId,
        title: brief.title, priorBriefId: brief.id, revision: brief.revision + 1, controlledLink: true,
        publicToken: generateBriefPublicToken(), questions: { create: mapTemplateQuestionsForSnapshot(questions) },
      } });
      await this.log(tx, live, saved, 'brief.reopened', 'Открыта новая редакция брифа');
      return this.summary(saved);
    });
  }

  async sendEmail(actor: AuthPayload, id: string, dto: SendBriefEmailDto) {
    const queued = await this.withActor(actor, async (tx, live) => {
      const brief = await this.owned(tx, live, id);
      const key = { briefId: id, requestId: dto.requestId };
      const existing = await tx.briefDeliveryAttempt.findUnique({ where: { briefId_requestId: key }, select: delivery });
      if (existing) return { ...this.summary(brief), delivery: existing };
      const client = await tx.client.findUniqueOrThrow({ where: { id: brief.clientId }, select: {
        contactEmail: true, contacts: { select: { id: true, email: true, isPrimary: true } },
      } });
      const contact = dto.contactId ? client.contacts.find(row => row.id === dto.contactId) : undefined;
      if (dto.contactId && !contact) throw new NotFoundException('Контакт клиента не найден');
      const to = (dto.email ?? (contact ? contact.email : primaryContactEmail({ ...client, contacts: client.contacts.filter(row => row.isPrimary) })) ?? '').trim().toLowerCase();
      if (!isEmail(to)) throw new BadRequestException('Укажите email получателя');
      const ready = await this.enableLink(tx, live, brief, !brief.controlledLink);
      const attempt = await tx.briefDeliveryAttempt.create({ data: { ...key, recipient: to, actorId: live.sub, linkNonce: ready.linkNonce }, select: delivery });
      return { ...this.summary(ready), delivery: attempt };
    });
    this.wake();
    return queued;
  }

  private async drain() {
    await this.prisma.briefDeliveryAttempt.updateMany({ where: { status: 'SENDING', startedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
      data: { status: 'FAILED', failureCode: 'SMTP_RESULT_UNKNOWN', resolvedAt: new Date() },
    });
    const jobs = await this.prisma.briefDeliveryAttempt.findMany({ where: { status: 'QUEUED', requestId: { not: null } },
      orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }], take: 10, select: { id: true },
    });
    for (const { id } of jobs) {
      const claimed = await this.prisma.briefDeliveryAttempt.updateMany({ where: { id, status: 'QUEUED' }, data: { status: 'SENDING', startedAt: new Date() } });
      if (!claimed.count) continue;
      const job = await this.prisma.briefDeliveryAttempt.findUniqueOrThrow({ where: { id }, include: { brief: {
        include: { client: { include: { company: { select: { name: true, archivedAt: true } } } }, briefTemplate: { select: { title: true } } },
      } } });
      let result: MailResult;
      try {
        const token = activeBriefToken(job.brief);
        result = token && job.brief.linkNonce === job.linkNonce && job.brief.status === 'SENT' && !job.brief.archivedAt && !job.brief.trashedAt &&
          !job.brief.client.archivedAt && !job.brief.client.trashedAt && !job.brief.client.company.archivedAt
          ? await this.mail.deliverBrief(job.recipient, { briefUrl: briefPublicUrl(token), clientName: job.brief.client.name,
            companyName: job.brief.client.company.name, briefTitle: job.brief.title ?? job.brief.briefTemplate?.title ?? 'Бриф клиента' })
          : { accepted: false, failureCode: 'LINK_UNAVAILABLE' };
      } catch {
        result = { accepted: false, failureCode: 'MAIL_ERROR' };
      }
      await this.prisma.briefDeliveryAttempt.updateMany({ where: { id, status: 'SENDING' }, data: {
        status: result.accepted ? 'ACCEPTED' : 'FAILED', failureCode: result.accepted ? null : result.failureCode, resolvedAt: new Date(),
      } });
    }
  }

  private async enableLink(tx: Prisma.TransactionClient, actor: AuthPayload, brief: ClientBrief, replace: boolean) {
    await tx.$queryRaw`SELECT id FROM "ClientBrief" WHERE id = ${brief.id} FOR UPDATE`;
    brief = await this.owned(tx, actor, brief.id);
    if (brief.status !== 'DRAFT' && brief.status !== 'SENT') throw new ConflictException('Анкета закрыта. Создайте новую редакцию');
    if (!replace && brief.controlledLink && activeBriefToken(brief)) return brief;
    const questions = await ensureClientBriefQuestions(tx, brief.id, brief.briefTemplateId);
    if (!questions.length) throw new BadRequestException('В брифе нет вопросов');
    const ready = await tx.clientBrief.update({ where: { id: brief.id }, data: { ...issueBriefLink(), status: 'SENT' } });
    await this.log(tx, actor, ready, 'brief.link.issued', 'Выдана ссылка на анкету');
    return ready;
  }

  private async owned(db: Prisma.TransactionClient, actor: AuthPayload, id: string) {
    const brief = await db.clientBrief.findFirst({ where: { id, archivedAt: null, trashedAt: null, client: { companyId: actor.companyId, trashedAt: null, archivedAt: null } } });
    if (!brief) throw new NotFoundException('Бриф не найден');
    return brief;
  }

  private async withActor<T>(actor: AuthPayload, action: (tx: Prisma.TransactionClient, live: AuthPayload) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      assertCan(live, 'client.manage');
      return action(tx, live);
    });
  }

  private summary(brief: ClientBrief) {
    return { id: brief.id, status: brief.status, revision: brief.revision, priorBriefId: brief.priorBriefId,
      publicToken: activeBriefToken(brief), createdAt: brief.createdAt, completedAt: brief.completedAt, expiresAt: brief.linkExpiresAt };
  }

  private async log(tx: Prisma.TransactionClient, actor: AuthPayload, brief: ClientBrief, action: string, summary: string) {
    await tx.activityLog.create({ data: { companyId: actor.companyId, actorId: actor.sub, action, summary,
      entity: 'ClientBrief', entityId: brief.id, metadata: { revision: brief.revision, priorBriefId: brief.priorBriefId },
    } });
  }

  private async findByTokenOrFail(publicToken: string, db: Prisma.TransactionClient = this.prisma) {
    const brief = await db.clientBrief.findFirst({
      where: {
        OR: [{ publicToken, controlledLink: false }, ...(tokenPattern.test(publicToken) ? [{
          controlledLink: true, linkDigest: digest(publicToken), linkExpiresAt: { gt: new Date() }, linkRevokedAt: null,
        }] : [])],
        status: { in: [BriefStatus.SENT, BriefStatus.COMPLETED] },
        archivedAt: null, trashedAt: null,
        client: { trashedAt: null, archivedAt: null, company: { archivedAt: null } },
      },
      include: {
        client: {
          include: { company: { select: { name: true } } },
        },
        briefTemplate: {
          include: {
            questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
          },
        },
        questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
        answers: true,
      },
    });
    if (!brief) throw new NotFoundException('Бриф по этой ссылке не найден');
    return brief;
  }

  private async present(brief: {
    id: string;
    status: BriefStatus;
    revision: number;
    priorBriefId: string | null;
    title: string | null;
    createdAt: Date;
    completedAt: Date | null;
    briefTemplateId: string | null;
    client: {
      id: string;
      name: string;
      contactPerson: string | null;
      contactEmail: string | null;
      company: { name: string };
      projects?: { id: string; name: string; domain: string | null; status: string }[];
    };
    briefTemplate: {
      title: string;
      questions: { id: string; sortOrder: number }[];
    } | null;
    questions: Array<{
      id: string;
      question: string;
      description: string | null;
      fieldType: string;
      options: Prisma.JsonValue | null;
      sortOrder: number;
      isRequired: boolean;
    }>;
    answers: Array<{
      id: string;
      clientQuestionId: string | null;
      questionTemplateId: string | null;
      answerText: string | null;
      selectedOptions: Prisma.JsonValue | null;
    }>;
  } & BriefLinkState, publicView = false) {
    const questions =
      brief.questions.length > 0
        ? brief.questions
        : await ensureClientBriefQuestions(this.prisma, brief.id, brief.briefTemplateId);

    const byClientQuestion = new Map(
      brief.answers.filter((a) => a.clientQuestionId).map((a) => [a.clientQuestionId!, a]),
    );
    const tplOrderById = new Map((brief.briefTemplate?.questions ?? []).map((q, idx) => [q.id, idx]));
    const byTplIndex = new Map<number, (typeof brief.answers)[number]>();
    for (const ans of brief.answers) {
      if (ans.questionTemplateId && tplOrderById.has(ans.questionTemplateId)) {
        byTplIndex.set(tplOrderById.get(ans.questionTemplateId)!, ans);
      }
    }

    return {
      id: brief.id,
      ...(!publicView && { publicToken: activeBriefToken(brief), priorBriefId: brief.priorBriefId, expiresAt: brief.linkExpiresAt }),
      revision: brief.revision,
      status: brief.status,
      createdAt: brief.createdAt,
      completedAt: brief.completedAt,
      title: brief.title ?? brief.briefTemplate?.title ?? 'Бриф клиента',
      companyName: brief.client.company.name,
      client: {
        name: brief.client.name,
        contactPerson: brief.client.contactPerson ?? '',
        ...(!publicView && {
          id: brief.client.id,
          email: brief.client.contactEmail ?? '',
          projects: (brief.client.projects ?? []).map((project) => ({
            id: projectSlug(project.id),
            name: project.name,
            site: project.domain ?? '',
          })),
        }),
      },
      questions: questions.map((q, idx) => {
        const answer = byClientQuestion.get(q.id) ?? byTplIndex.get(idx);
        const selectedOptions = Array.isArray(answer?.selectedOptions)
          ? answer!.selectedOptions.filter((item): item is string => typeof item === 'string')
          : [];
        return {
          id: q.id,
          question: q.question,
          description: q.description ?? '',
          fieldType: normalizeBriefFieldType(q.fieldType),
          options: normalizeBriefOptions(q.options),
          sortOrder: q.sortOrder,
          isRequired: q.isRequired,
          textAnswer: answer?.answerText ?? '',
          selectedOptions,
        };
      }),
    };
  }
}
