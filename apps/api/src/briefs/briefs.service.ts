import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BriefStatus, Prisma } from '@prisma/client';
import { assertCan } from '../access';
import { AuthPayload } from '../auth/auth.types';
import { resolveClientId } from '../clients/clients.service';
import { primaryContactEmail, primaryContactEmailSelection } from '../clients/primary-contact';
import { MailQueueService } from '../mail/mail.queue';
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
import { SubmitBriefDto } from './dto';

function briefPublicUrl(token: string): string {
  const origin = (process.env.FRONTEND_URL || process.env.WEB_ORIGIN || 'http://localhost:3000').replace(/\/$/, '');
  return `${origin}/brief-form/${token}`;
}

@Injectable()
export class BriefsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailQueue: MailQueueService,
  ) {}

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
      const uniqueSelected = Array.from(
        new Set(allowed.length ? rawSelected.filter((item) => allowed.includes(item)) : rawSelected),
      );
      const selected = type === 'RADIO' ? uniqueSelected.slice(0, 1) : uniqueSelected;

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
      const [current] = await tx.$queryRaw<Array<{ status: BriefStatus; completedAt: Date | null }>>`
        SELECT status, "completedAt" FROM "ClientBrief" WHERE id = ${brief.id} FOR UPDATE
      `;
      if (!current) throw new NotFoundException('Бриф не найден');
      if (current.status === BriefStatus.COMPLETED || current.completedAt) {
        throw new BadRequestException('Ответы на эту анкету уже сохранены');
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
    });

    const refreshed = await this.findByTokenOrFail(publicToken);
    return this.present(refreshed, true);
  }

  async getOne(actor: AuthPayload, idOrToken: string) {
    assertCan(actor, 'client.view');
    const brief = await this.prisma.clientBrief.findFirst({
      where: {
        OR: [{ id: idOrToken }, { publicToken: idOrToken }],
        archivedAt: null,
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
      },
    });
    if (!brief) throw new NotFoundException('Бриф не найден');

    return this.present(brief);
  }

  async createForClient(actor: AuthPayload, rawClientId: string) {
    assertCan(actor, 'client.manage');
    const clientId = resolveClientId(rawClientId);
    const client = await this.prisma.client.findFirst({
      where: { id: clientId, companyId: actor.companyId, trashedAt: null, archivedAt: null },
      include: {
        briefs: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { questions: { orderBy: { sortOrder: 'asc' } } },
        },
      },
    });
    if (!client) throw new NotFoundException('Клиент не найден');

    const latest = client.briefs[0];
    if (latest && (latest.status === BriefStatus.DRAFT || latest.status === BriefStatus.SENT)) {
      const questions = await ensureClientBriefQuestions(this.prisma, latest.id, latest.briefTemplateId);
      if (questions.length > 0) {
        const updated =
          latest.status === BriefStatus.DRAFT
            ? await this.prisma.clientBrief.update({
                where: { id: latest.id },
                data: { status: BriefStatus.SENT },
              })
            : latest;
        return {
          id: updated.id,
          status: updated.status,
          publicToken: updated.publicToken,
          createdAt: updated.createdAt,
          completedAt: updated.completedAt,
        };
      }
    }

    const template = await this.prisma.briefTemplate.findFirst({
      where: { companyId: actor.companyId, archivedAt: null, questions: { some: {} } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
    });
    if (!template || !template.questions.length) {
      throw new BadRequestException('В шаблонах агентства пока не добавлены вопросы брифа');
    }

    const created = await this.prisma.$transaction(async (tx) => {
      return tx.clientBrief.create({
        data: {
          clientId: client.id,
          briefTemplateId: template.id,
          status: BriefStatus.SENT,
          publicToken: generateBriefPublicToken(),
          questions: {
            create: mapTemplateQuestionsForSnapshot(template.questions),
          },
        },
      });
    });

    return {
      id: created.id,
      status: created.status,
      publicToken: created.publicToken,
      createdAt: created.createdAt,
      completedAt: created.completedAt,
    };
  }

  async markSent(actor: AuthPayload, id: string) {
    assertCan(actor, 'client.manage');
    const brief = await this.prisma.clientBrief.findFirst({
      where: { id, archivedAt: null, client: { companyId: actor.companyId, trashedAt: null, archivedAt: null } },
    });
    if (!brief) throw new NotFoundException('Бриф не найден');
    if (brief.status === BriefStatus.DRAFT) {
      const updated = await this.prisma.clientBrief.update({
        where: { id: brief.id },
        data: { status: BriefStatus.SENT },
      });
      return { id: updated.id, status: updated.status, publicToken: updated.publicToken };
    }
    return { id: brief.id, status: brief.status, publicToken: brief.publicToken };
  }

  async sendEmail(actor: AuthPayload, id: string, email?: string) {
    assertCan(actor, 'client.manage');
    const brief = await this.prisma.clientBrief.findFirst({
      where: { id, archivedAt: null, client: { companyId: actor.companyId, trashedAt: null, archivedAt: null } },
      include: {
        briefTemplate: { select: { title: true } },
        client: {
          include: {
            company: { select: { name: true } },
            contacts: primaryContactEmailSelection,
          },
        },
      },
    });
    if (!brief) throw new NotFoundException('Бриф не найден');

    const resolved = email?.trim() || primaryContactEmail(brief.client);
    const to = resolved.trim().toLowerCase();
    if (!to) {
      throw new BadRequestException('У клиента не указан email контакта');
    }

    const sentAt = new Date();
    const updated =
      brief.status === BriefStatus.DRAFT
        ? await this.prisma.clientBrief.update({
            where: { id: brief.id },
            data: { status: BriefStatus.SENT },
          })
        : brief;

    this.mailQueue.enqueueMail({
      kind: 'brief',
      to,
      data: {
        briefUrl: briefPublicUrl(brief.publicToken),
        clientName: brief.client.name,
        companyName: brief.client.company.name,
        briefTitle: brief.briefTemplate?.title || 'Бриф для старта работ',
      },
    });

    return {
      id: updated.id,
      status: updated.status,
      publicToken: updated.publicToken,
      sentToEmail: to,
      sentAt,
      message: 'Ссылка на бриф отправлена',
    };
  }

  private async findByTokenOrFail(publicToken: string) {
    const brief = await this.prisma.clientBrief.findFirst({
      where: {
        publicToken,
        status: { in: [BriefStatus.SENT, BriefStatus.COMPLETED] },
        archivedAt: null,
        client: { trashedAt: null, archivedAt: null },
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
    publicToken: string;
    status: BriefStatus;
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
  }, publicView = false) {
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
      publicToken: brief.publicToken,
      status: brief.status,
      createdAt: brief.createdAt,
      completedAt: brief.completedAt,
      title: brief.briefTemplate?.title || 'Бриф клиента',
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
