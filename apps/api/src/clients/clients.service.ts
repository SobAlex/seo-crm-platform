import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { can } from '@crm/access';
import { BriefStatus, ClientStatus, Prisma } from '@prisma/client';
import { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { assertCan, scopeFor } from '../access';
import { personFullName } from '../common/helpers';
import { generateBriefPublicToken, mapTemplateQuestionsForSnapshot } from '../briefs/brief-snapshot';
import { activeBriefToken, briefLinkSelection, type BriefLinkState } from '../briefs/brief-link';
import { bindAttachments, normalizeAttachments } from '../files/attachments';
import { projectWhere } from '../object-access';
import { PrismaService } from '../prisma/prisma.service';
import { projectSlug } from '../projects/slugs';
import { ClientContactDto, ClientDocumentDto, ClientDto, CreateClientCommentDto } from './dto';

function clientScope(actor: AuthPayload): Prisma.ClientWhereInput {
  const client = { companyId: actor.companyId, trashedAt: null, archivedAt: null };
  if (scopeFor(actor, 'client.view') === 'workspace') return client;
  assertCan(actor, 'client.card.view');
  return { ...client, projects: { some: { ...projectWhere(actor, 'project.view'), archivedAt: null, status: { not: 'ARCHIVED' } } } };
}

function clientInclude(actor: AuthPayload) {
  return {
    projects: {
      where: { ...projectWhere(actor, 'project.view'), archivedAt: null, status: { not: 'ARCHIVED' } },
      select: { id: true, name: true, domain: true, status: true, monthlyBudget: true },
    },
    briefs: {
      where: { archivedAt: null, trashedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 1,
      select: { ...briefLinkSelection, id: true, revision: true, createdAt: true, completedAt: true },
    },
    contacts: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }] },
    documents: { orderBy: { createdAt: 'desc' } },
    comments: {
      orderBy: { createdAt: 'asc' },
      include: { author: { select: { firstName: true, lastName: true } } },
    },
  } satisfies Prisma.ClientInclude;
}

const CLIENT_SLUG: Record<string, string> = {
  cli_holod: 'holod',
  cli_remont: 'smirnov',
  cli_stroy: 'stroytech',
  cli_medlife: 'medlife',
  cli_alfa: 'alfa',
};

const SLUG_CLIENT: Record<string, string> = Object.fromEntries(Object.entries(CLIENT_SLUG).map(([id, slug]) => [slug, id]));

export function resolveClientId(key: string): string {
  return SLUG_CLIENT[key] ?? key;
}

function clientSlug(id: string): string {
  return CLIENT_SLUG[id] ?? id;
}

function money(value: Prisma.Decimal | null): number | null {
  return value == null ? null : Number(value);
}

function dateLabel(date: Date): string {
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function sinceLabel(date: Date, status: ClientStatus): string {
  const formatted = dateLabel(date);
  if (status === ClientStatus.LEAD) return `добавлен ${formatted}`;
  if (status === ClientStatus.PAUSED) return `пауза с ${formatted}`;
  return `с ${formatted}`;
}

@Injectable()
export class ClientsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthPayload) {
    const rows = await this.prisma.client.findMany({
      where: clientScope(actor),
      orderBy: { createdAt: 'desc' },
      include: clientInclude(actor),
    });
    return rows.map((row) => this.present(row, actor));
  }

  async get(actor: AuthPayload, id: string) {
    const row = await this.find(actor, id);
    return this.present(row, actor);
  }

  async create(actor: AuthPayload, dto: ClientDto) {
    assertCan(actor, 'client.manage');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.client.create({
        data: {
          ...this.data(actor.companyId, dto, dto.status ?? ClientStatus.LEAD),
          contacts: {
            create: {
              name: dto.contactPerson.trim(),
              position: dto.contactPosition?.trim() || null,
              phone: dto.phone?.trim() || null,
              email: dto.email.trim(),
              isPrimary: true,
            },
          },
        },
      });

      if (dto.createBrief) {
        const template = await tx.briefTemplate.findFirst({
          where: { companyId: actor.companyId, archivedAt: null, trashedAt: null, questions: { some: {} } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          include: { questions: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
        });
        if (template && template.questions.length > 0) {
          await tx.clientBrief.create({
            data: {
              clientId: created.id,
              briefTemplateId: template.id,
              status: BriefStatus.DRAFT,
              publicToken: generateBriefPublicToken(),
              controlledLink: true,
              title: template.title,
              questions: {
                create: mapTemplateQuestionsForSnapshot(template.questions),
              },
            },
          });
        }
      }

      return tx.client.findUniqueOrThrow({
        where: { id: created.id },
        include: clientInclude(actor),
      });
    });
    return this.present(row, actor);
  }

  async update(actor: AuthPayload, id: string, dto: ClientDto) {
    assertCan(actor, 'client.manage');
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockClient(tx, actor, id);
      const primary = await tx.clientContact.findFirst({ where: { clientId: current.id, isPrimary: true } });
      await tx.client.update({
        where: { id: current.id },
        data: this.data(actor.companyId, dto, dto.status ?? current.status),
      });
      const contactData = {
        name: dto.contactPerson.trim(),
        position: dto.contactPosition?.trim() || null,
        phone: dto.phone?.trim() || null,
        email: dto.email.trim(),
      };
      if (primary) {
        await tx.clientContact.update({
          where: { id: primary.id },
          data: { ...contactData, isPrimary: true },
        });
      } else {
        await tx.clientContact.create({
          data: { clientId: current.id, ...contactData, isPrimary: true },
        });
      }
      return tx.client.findUniqueOrThrow({
        where: { id: current.id },
        include: clientInclude(actor),
      });
    });
    return this.present(row, actor);
  }

  async addContact(actor: AuthPayload, clientId: string, dto: ClientContactDto) {
    assertCan(actor, 'client.manage');
    return this.prisma.$transaction(async (tx) => {
      const client = await this.lockClient(tx, actor, clientId);
      const existingCount = await tx.clientContact.count({ where: { clientId: client.id } });
      const makePrimary = Boolean(dto.isPrimary) || existingCount === 0;
      if (makePrimary) {
        await tx.clientContact.updateMany({
          where: { clientId: client.id },
          data: { isPrimary: false },
        });
      }
      const contact = await tx.clientContact.create({
        data: {
          clientId: client.id,
          name: dto.name.trim(),
          position: dto.position?.trim() || null,
          phone: dto.phone?.trim() || null,
          email: dto.email?.trim() || null,
          telegram: dto.telegram?.trim() || null,
          isPrimary: makePrimary,
        },
      });
      await this.syncPrimaryContactFields(tx, client.id);
      return contact;
    });
  }

  async updateContact(actor: AuthPayload, clientId: string, contactId: string, dto: ClientContactDto) {
    assertCan(actor, 'client.manage');
    return this.prisma.$transaction(async (tx) => {
      const client = await this.lockClient(tx, actor, clientId);
      const existing = await tx.clientContact.findFirst({ where: { id: contactId, clientId: client.id } });
      if (!existing) throw new NotFoundException('Контакт не найден');
      if (dto.isPrimary === true) {
        await tx.clientContact.updateMany({
          where: { clientId: client.id, id: { not: existing.id } },
          data: { isPrimary: false },
        });
      }
      await tx.clientContact.update({
        where: { id: existing.id },
        data: {
          name: dto.name.trim(),
          position: dto.position?.trim() || null,
          phone: dto.phone?.trim() || null,
          email: dto.email?.trim() || null,
          telegram: dto.telegram?.trim() || null,
          isPrimary: dto.isPrimary,
        },
      });
      await this.syncPrimaryContactFields(tx, client.id);
      return tx.clientContact.findUniqueOrThrow({ where: { id: existing.id } });
    });
  }

  async removeContact(actor: AuthPayload, clientId: string, contactId: string) {
    assertCan(actor, 'client.manage');
    return this.prisma.$transaction(async (tx) => {
      const client = await this.lockClient(tx, actor, clientId);
      const removed = await tx.clientContact.deleteMany({ where: { id: contactId, clientId: client.id } });
      if (!removed.count) throw new NotFoundException('Контакт не найден');
      await this.syncPrimaryContactFields(tx, client.id);
      return { id: contactId };
    });
  }

  private async lockClient(tx: Prisma.TransactionClient, actor: AuthPayload, id: string) {
    const [client] = await tx.$queryRaw<Array<{ id: string; status: ClientStatus }>>`
      SELECT id, status FROM "Client"
      WHERE id = ${resolveClientId(id)} AND "companyId" = ${actor.companyId}
        AND "trashedAt" IS NULL AND "archivedAt" IS NULL
      FOR UPDATE
    `;
    if (!client) throw new NotFoundException('Клиент не найден');
    return client;
  }

  /** Единая синхронизация плоских полей Client с актуальным основным контактом ClientContact. */
  private async syncPrimaryContactFields(tx: Prisma.TransactionClient, clientId: string) {
    const primary = await tx.clientContact.findFirst({
      where: { clientId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    if (primary && !primary.isPrimary) {
      await tx.clientContact.update({
        where: { id: primary.id },
        data: { isPrimary: true },
      });
    }
    await tx.client.update({
      where: { id: clientId },
      data: primary
        ? {
            contactPerson: primary.name,
            contactPosition: primary.position,
            contactPhone: primary.phone,
            contactEmail: primary.email,
          }
        : {
            contactPerson: null,
            contactPosition: null,
            contactPhone: null,
            contactEmail: null,
          },
    });
  }

  async addDocument(actor: AuthPayload, clientId: string, dto: ClientDocumentDto) {
    assertCan(actor, 'client.manage');
    const client = await this.find(actor, clientId);
    return this.prisma.$transaction(async (tx) => {
      const [file] = await bindAttachments(tx, actor, 'CLIENT', client.id, [dto.url]);
      return tx.clientDocument.create({
        data: {
          clientId: client.id,
          uploadedById: actor.sub,
          title: dto.title?.trim() || file.name,
          originalName: file.name,
          url: file.url,
          size: file.size,
          mimeType: file.mimeType,
        },
      });
    });
  }

  async removeDocument(actor: AuthPayload, clientId: string, docId: string) {
    assertCan(actor, 'client.manage');
    const client = await this.find(actor, clientId);
    const existing = await this.prisma.clientDocument.findFirst({ where: { id: docId, clientId: client.id } });
    if (!existing) throw new NotFoundException('Документ не найден');
    await this.prisma.clientDocument.delete({ where: { id: existing.id } });
    return { id: existing.id };
  }

  async shareDocument(actor: AuthPayload, clientId: string, id: string, portalVisible: boolean) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      assertCan(live, 'client.manage');
      const document = await tx.clientDocument.findFirst({ where: { id, clientId: resolveClientId(clientId),
        client: { companyId: live.companyId, archivedAt: null, trashedAt: null } }, select: { id: true, portalVisible: true, url: true, clientId: true },
      });
      if (!document) throw new NotFoundException('Документ не найден');
      if (portalVisible && !await tx.workspaceFile.findFirst({ where: { companyId: live.companyId, scopeKind: 'CLIENT',
        scopeId: document.clientId, name: document.url.slice('/uploads/'.length) }, select: { id: true },
      })) throw new BadRequestException('Для открытия доступа загрузите файл заново');
      if (document.portalVisible !== portalVisible) {
        await tx.clientDocument.update({ where: { id }, data: { portalVisible } });
        await tx.activityLog.create({ data: { companyId: live.companyId, actorId: live.sub, entity: 'ClientDocument', entityId: id,
          action: 'client.document.visibility', summary: 'Изменён доступ клиента к документу', metadata: { portalVisible },
        } });
      }
      return { id, portalVisible };
    });
  }

  async addComment(actor: AuthPayload, clientId: string, dto: CreateClientCommentDto) {
    assertCan(actor, 'client.view');
    const client = await this.find(actor, clientId);
    const urls = (dto.attachments ?? []).map((attachment) => attachment.url);
    const text = (dto.text ?? '').trim() || (urls.length ? 'Вложение' : '');
    if (!text) throw new BadRequestException('Напишите сообщение или прикрепите файл');
    const row = await this.prisma.$transaction(async (tx) => {
      const attachments = await bindAttachments(tx, actor, 'CLIENT', client.id, urls);
      return tx.clientComment.create({
        data: {
          clientId: client.id,
          authorId: actor.sub,
          text,
          attachments: attachments.map((file) => ({ ...file })),
        },
        include: { author: { select: { firstName: true, lastName: true } } },
      });
    });
    return {
      id: row.id,
      text: row.text,
      attachments: normalizeAttachments(row.attachments),
      author: personFullName(row.author),
      createdAt: row.createdAt,
    };
  }

  private data(companyId: string, dto: ClientDto, status: ClientStatus): Prisma.ClientCreateInput {
    const rate = dto.ratePerHour?.trim();
    return {
      company: { connect: { id: companyId } },
      name: dto.name.trim(),
      contactPerson: dto.contactPerson.trim(),
      contactEmail: dto.email.trim(),
      contactPhone: dto.phone?.trim() || null,
      contactPosition: dto.contactPosition?.trim() || null,
      inn: dto.inn?.trim() || null,
      city: dto.city?.trim() || null,
      website: dto.website?.trim() || null,
      hourlyRate: rate === undefined ? undefined : rate || null,
      status,
    };
  }

  private async find(actor: AuthPayload, id: string) {
    const row = await this.prisma.client.findFirst({
      where: { ...clientScope(actor), id: resolveClientId(id) },
      include: clientInclude(actor),
    });
    if (!row) throw new NotFoundException('Клиент не найден');
    return row;
  }

  private present(
    row: {
      id: string;
      name: string;
      status: ClientStatus;
      inn: string | null;
      city: string | null;
      website: string | null;
      hourlyRate: Prisma.Decimal | null;
      contactPerson: string | null;
      contactPosition: string | null;
      contactPhone: string | null;
      contactEmail: string | null;
      createdAt: Date;
      projects: { id: string; name: string; domain: string | null; status: string; monthlyBudget?: Prisma.Decimal | null }[];
      briefs: (BriefLinkState & {
        id: string;
        status: BriefStatus;
        revision: number;
        createdAt: Date;
        completedAt: Date | null;
      })[];
      contacts?: {
        id: string;
        name: string;
        position: string | null;
        phone: string | null;
        email: string | null;
        telegram: string | null;
        isPrimary: boolean;
      }[];
      documents?: {
        id: string;
        title: string;
        originalName: string;
        url: string;
        size: number;
        mimeType: string;
        createdAt: Date;
        portalVisible: boolean;
      }[];
      comments?: {
        id: string;
        text: string;
        attachments: Prisma.JsonValue | null;
        createdAt: Date;
        author: { firstName: string; lastName: string } | null;
      }[];
    },
    actor: AuthPayload,
  ) {
    const fullAccess = scopeFor(actor, 'client.view') === 'workspace';
    const brief = fullAccess ? row.briefs[0] : undefined;
    const briefDate = brief
      ? (brief.completedAt ?? brief.createdAt).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })
      : undefined;
    const briefState = !brief
      ? 'none'
      : brief.status === BriefStatus.COMPLETED
        ? 'filled'
        : brief.status === BriefStatus.SENT
          ? 'sent'
          : brief.status === BriefStatus.CLOSED ? 'closed' : 'draft';
    const primaryContact = row.contacts?.find((c) => c.isPrimary) ?? row.contacts?.[0];
    const activeProjects = row.projects.filter((project) => project.status === 'ACTIVE').length;
    return {
      id: row.id,
      slug: clientSlug(row.id),
      name: row.name,
      status: row.status,
      inn: row.inn,
      city: row.city,
      website: row.website,
      ratePerHour: fullAccess && can(actor.role, 'finance.rate.view', { isMember: row.projects.length > 0 })
        ? money(row.hourlyRate) : null,
      contactPerson: primaryContact?.name ?? row.contactPerson ?? '',
      contactPosition: primaryContact?.position ?? row.contactPosition ?? '',
      phone: primaryContact?.phone ?? row.contactPhone ?? '',
      email: primaryContact?.email ?? row.contactEmail ?? '',
      contacts: row.contacts ?? [],
      documents: fullAccess ? row.documents ?? [] : [],
      comments: (fullAccess ? row.comments ?? [] : []).map((comment) => ({
        id: comment.id,
        text: comment.text,
        attachments: normalizeAttachments(comment.attachments),
        createdAt: comment.createdAt,
        author: personFullName(comment.author),
      })),
      since: sinceLabel(row.createdAt, row.status),
      createdAt: row.createdAt,
      activeProjects,
      brief: brief
        ? {
            id: brief.id,
            status: brief.status,
            state: briefState,
            publicToken: activeBriefToken(brief),
            revision: brief.revision,
            date: briefDate,
            completedAt: brief.completedAt,
          }
        : { id: null, status: null, state: 'none', publicToken: null, date: undefined, completedAt: null },
      projects: row.projects.map((project) => ({
        id: projectSlug(project.id),
        name: project.name,
        site: project.domain ?? '',
        status: project.status === 'ACTIVE' ? 'active' : 'paused',
        monthlyBudget: fullAccess && can(actor.role, 'finance.fee.view', { isMember: true })
          ? money(project.monthlyBudget ?? null) : null,
      })),
    };
  }
}
