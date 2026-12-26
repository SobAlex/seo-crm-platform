import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Action } from '@crm/access';
import { Prisma, type ProjectStatus } from '@prisma/client';
import { scopeFor } from '../access';
import type { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { BillingService } from '../billing/billing.service';
import { PrismaService } from '../prisma/prisma.service';
import { resolveClientId } from '../clients/clients.service';
import { resolveProjectId } from '../projects/slugs';
import { TEMPLATE_KINDS, type ChangeLifecycleDto, type LifecycleOperation, type RecordKind } from './dto';

const DAY = 86_400_000;
const RETENTION = 30 * DAY;

type Registry = { table: string; title: string; join: Prisma.Sql; tenant: Prisma.Sql; project: Prisma.Sql; action: Action };
const directTenant = Prisma.sql`r."companyId"`;
const noProject = Prisma.sql`NULL::text`;
const projectRef = Prisma.sql`r."projectId"`;
const projectJoin = Prisma.sql`JOIN "Project" p ON p.id = r."projectId"`;
const projectTenant = Prisma.sql`p."companyId"`;
const typeJoin = Prisma.sql`JOIN "ProjectType" t ON t.id = r."projectTypeId"`;
const typeTenant = Prisma.sql`t."companyId"`;
const templateKinds = new Set<RecordKind>(TEMPLATE_KINDS);
const registry: Record<RecordKind, Registry> = {
  'project-type': { table: 'ProjectType', title: 'name', join: Prisma.empty, tenant: directTenant, project: noProject, action: 'templates.manage' },
  'roadmap-template': { table: 'RoadmapTemplate', title: 'name', join: typeJoin, tenant: typeTenant, project: noProject, action: 'templates.manage' },
  'plan-template': { table: 'MonthlyPlanTemplate', title: 'name', join: typeJoin, tenant: typeTenant, project: noProject, action: 'templates.manage' },
  'workflow-template': { table: 'WorkflowCategory', title: 'name', join: Prisma.empty, tenant: directTenant, project: noProject, action: 'workflows.manage' },
  'brief-template': { table: 'BriefTemplate', title: 'title', join: Prisma.empty, tenant: directTenant, project: noProject, action: 'brief.manage' },
  client: { table: 'Client', title: 'name', join: Prisma.empty, tenant: directTenant, project: noProject, action: 'client.manage' },
  project: { table: 'Project', title: 'name', join: Prisma.empty, tenant: directTenant, project: Prisma.sql`r.id`, action: 'project.archive' },
  task: { table: 'Task', title: 'title', join: Prisma.empty, tenant: directTenant, project: projectRef, action: 'task.delete' },
  roadmap: { table: 'ProjectRoadmap', title: '', join: projectJoin, tenant: projectTenant, project: projectRef, action: 'project.update' },
  stage: { table: 'ProjectRoadmapStage', title: 'title', join: projectJoin, tenant: projectTenant, project: projectRef, action: 'project.update' },
  work: { table: 'ProjectRoadmapItem', title: 'title', join: projectJoin, tenant: projectTenant, project: projectRef, action: 'project.update' },
  plan: { table: 'ProjectMonthlyPlan', title: 'name', join: projectJoin, tenant: projectTenant, project: projectRef, action: 'project.update' },
  report: { table: 'Report', title: 'title', join: Prisma.empty, tenant: directTenant, project: projectRef, action: 'report.review' },
  brief: { table: 'ClientBrief', title: 'title', join: Prisma.sql`JOIN "Client" c ON c.id = r."clientId"`, tenant: Prisma.sql`c."companyId"`, project: noProject, action: 'client.manage' },
};
const identifier = (value: string) => Prisma.raw('"' + value + '"');

type Current = { id: string; archivedAt: Date | null; trashedAt: Date | null; projectId: string | null; name: string };

@Injectable()
export class LifecycleService {
  constructor(private readonly prisma: PrismaService, private readonly billing: BillingService) {}

  async list(actor: AuthPayload, kind: RecordKind, state: 'archive' | 'trash' | 'legacy') {
    const rule = registry[kind];
    const access = this.scope(actor, kind);
    if (state !== 'trash' && (state === 'archive') !== templateKinds.has(kind)) return [];
    const where = state === 'trash' ? Prisma.sql`r."trashedAt" IS NOT NULL`
      : Prisma.sql`r."trashedAt" IS NULL AND r."archivedAt" IS NOT NULL`;
    const rows = await this.prisma.$queryRaw<Current[]>`
      ${this.select(kind)} WHERE ${rule.tenant} = ${actor.companyId} AND ${access} AND ${where}
      ORDER BY COALESCE(r."trashedAt", r."archivedAt") DESC, r.id::text`;
    return rows.map(row => ({ ...row, restoreUntil: row.trashedAt ? new Date(row.trashedAt.getTime() + RETENTION) : null }));
  }

  async archiveCompany(actor: AuthPayload, companyName?: string) {
    return this.prisma.$transaction(async (tx) => {
      const company = await lockCompany(tx, actor.companyId);
      const live = await currentActor(tx, actor);
      if (live.role !== 'owner') throw new ForbiddenException('Компания архивируется владельцем');
      if (companyName?.trim() !== company.name.trim()) throw new BadRequestException('Введите название компании для подтверждения');
      const now = new Date();
      await tx.company.update({ where: { id: company.id }, data: { archivedAt: now } });
      await tx.workspaceSession.updateMany({ where: { member: { companyId: company.id }, revokedAt: null }, data: { revokedAt: now } });
      await tx.activityLog.create({ data: { companyId: company.id, actorId: live.sub, action: 'lifecycle.archive',
        entity: 'Company', entityId: company.id, summary: 'Компания архивирована', createdAt: now,
      } });
      return { id: company.id, archivedAt: now };
    });
  }

  async change(actor: AuthPayload, rawId: string, command: ChangeLifecycleDto, now = new Date()) {
    const { kind, operation } = command;
    if (operation === 'archive' && !templateKinds.has(kind)) {
      throw new BadRequestException('Архивирование доступно только для шаблонов');
    }
    const id = kind === 'project' ? resolveProjectId(rawId) : kind === 'client' ? resolveClientId(rawId) : rawId;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockCompany(tx, actor.companyId);
        const live = await currentActor(tx, actor);
        const rule = registry[kind];
        const [row] = await tx.$queryRaw<Current[]>`${this.select(kind)}
          WHERE ${rule.tenant} = ${live.companyId} AND r.id::text = ${id} AND ${this.scope(live, kind)} FOR UPDATE OF r`;
        if (!row) throw new NotFoundException('Объект не найден');
        if (operation === 'purge') {
          if (live.role !== 'owner') throw new ForbiddenException('Окончательное удаление доступно владельцу');
          if (command.confirmation !== 'DELETE') throw new BadRequestException('Подтвердите окончательное удаление');
          if (!row.trashedAt) throw new ConflictException('Сначала переместите объект в корзину');
          await this.assertPurge(tx, kind, row);
          await tx.$executeRaw`DELETE FROM ${identifier(rule.table)} WHERE id::text = ${row.id}`;
        } else if (operation === 'restore') {
          if (row.trashedAt && now.getTime() - row.trashedAt.getTime() >= RETENTION) {
            throw new ConflictException('Срок восстановления из корзины истёк');
          }
          if (!row.archivedAt && !row.trashedAt) return row;
          await this.assertRestore(tx, live, kind, row);
          await this.writeState(tx, kind, row, operation, now);
        } else {
          if (operation === 'archive' && row.archivedAt && !row.trashedAt || operation === 'trash' && row.trashedAt) return row;
          if (kind === 'task' && await tx.task.count({ where: { parentTaskId: row.id, archivedAt: null, trashedAt: null } })) {
            throw new ConflictException('Сначала обработайте действующие подзадачи');
          }
          await this.writeState(tx, kind, row, operation, now);
        }
        await this.log(tx, live.companyId, live.sub, kind, row, operation, now);
        return { id: row.id, operation };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2003' || error.code === 'P2002' ||
        error.code === 'P2010' && ['23503', '23505', '23514'].includes(String(error.meta?.code)))) {
        throw new ConflictException('Операция недоступна из-за связанных данных или действующего экземпляра');
      }
      throw error;
    }
  }

  private select(kind: RecordKind) {
    const rule = registry[kind];
    const title = rule.title ? Prisma.sql`r.${identifier(rule.title)}`
      : Prisma.sql`'Дорожная карта · ' || p.name`;
    return Prisma.sql`SELECT r.id::text AS id, r."archivedAt", r."trashedAt", ${rule.project} AS "projectId",
      COALESCE(${title}, 'Бриф') AS name FROM ${identifier(rule.table)} r ${rule.join}`;
  }

  private scope(actor: AuthPayload, kind: RecordKind) {
    const rule = registry[kind];
    const grant = scopeFor(actor, rule.action);
    if (grant === 'workspace') return Prisma.sql`true`;
    const membership = Prisma.sql`EXISTS (SELECT 1 FROM "ProjectMember" m
      WHERE m."companyId" = ${actor.companyId} AND m."userId" = ${actor.sub} AND m."projectId" = ${rule.project}
        AND m."projectRole" <> 'GUEST')`;
    if (grant === 'member') return membership;
    if (grant === 'self' && kind === 'task') return Prisma.sql`${membership} AND (r."reporterId" = ${actor.sub} OR r."creatorId" = ${actor.sub})`;
    if (kind === 'report' && scopeFor(actor, 'report.draft') === 'member') return Prisma.sql`${membership} AND r."authorId" = ${actor.sub}`;
    throw new ForbiddenException('Недостаточно прав для изменения состояния объекта');
  }

  private async writeState(tx: Prisma.TransactionClient, kind: RecordKind, row: Current, operation: Exclude<LifecycleOperation, 'purge'>, now: Date) {
    const values = operation === 'archive' ? { archivedAt: row.archivedAt ?? now, trashedAt: null }
      : operation === 'trash' ? { archivedAt: row.archivedAt, trashedAt: now }
        : { archivedAt: row.trashedAt ? row.archivedAt : null, trashedAt: null };
    if (kind === 'project' && operation !== 'trash') {
      const project = await tx.project.findUniqueOrThrow({ where: { id: row.id }, select: { status: true, statusBeforeArchive: true } });
      const status: ProjectStatus = values.archivedAt ? 'ARCHIVED'
        : project.status === 'ARCHIVED' ? project.statusBeforeArchive ?? 'ON_HOLD' : project.status;
      const statusBeforeArchive = values.archivedAt && project.status !== 'ARCHIVED' ? project.status : project.statusBeforeArchive;
      await tx.project.update({ where: { id: row.id }, data: { ...values, status, statusBeforeArchive: values.archivedAt ? statusBeforeArchive : null } });
      return;
    }
    await tx.$executeRaw`UPDATE ${identifier(registry[kind].table)} SET "archivedAt" = ${values.archivedAt}, "trashedAt" = ${values.trashedAt}
      WHERE id::text = ${row.id}`;
  }

  private async assertRestore(tx: Prisma.TransactionClient, actor: AuthPayload, kind: RecordKind, row: Current) {
    if (row.projectId && kind !== 'project' && !await tx.project.findFirst({ where: { id: row.projectId, archivedAt: null, trashedAt: null,
      status: { not: 'ARCHIVED' }, client: { isNot: { OR: [{ archivedAt: { not: null } }, { trashedAt: { not: null } }] } },
    }, select: { id: true } })) throw new ConflictException('Сначала восстановите проект и связанную карточку клиента');
    if (kind === 'project') {
      const project = await tx.project.findUniqueOrThrow({ where: { id: row.id }, select: { status: true, statusBeforeArchive: true,
        client: { select: { archivedAt: true, trashedAt: true } },
      } });
      if (project.client?.archivedAt || project.client?.trashedAt) throw new ConflictException('Сначала восстановите карточку клиента');
      const willBeActive = project.status === 'ACTIVE' || (project.status === 'ARCHIVED' && project.statusBeforeArchive === 'ACTIVE');
      if (willBeActive && !(row.trashedAt && row.archivedAt)) await this.billing.assertProjectCapacity(actor.companyId, tx);
    }
    if (kind === 'task') {
      const task = await tx.task.findUniqueOrThrow({ where: { id: row.id }, select: { parentTask: { select: { archivedAt: true, trashedAt: true } } } });
      if (task.parentTask?.archivedAt || task.parentTask?.trashedAt) throw new ConflictException('Сначала восстановите родительскую задачу');
    }
    if (kind === 'stage') {
      const stage = await tx.projectRoadmapStage.findUniqueOrThrow({ where: { id: row.id }, select: { roadmap: { select: { archivedAt: true, trashedAt: true } } } });
      if (stage.roadmap?.archivedAt || stage.roadmap?.trashedAt) throw new ConflictException('Сначала восстановите дорожную карту');
    }
    if (kind === 'work') {
      const work = await tx.projectRoadmapItem.findUniqueOrThrow({ where: { id: row.id }, select: { stage: { select: { archivedAt: true, trashedAt: true,
        roadmap: { select: { archivedAt: true, trashedAt: true } },
      } } } });
      if (work.stage.archivedAt || work.stage.trashedAt || work.stage.roadmap?.archivedAt || work.stage.roadmap?.trashedAt) {
        throw new ConflictException('Сначала восстановите этап и дорожную карту');
      }
    }
    if (kind === 'brief' && !await tx.clientBrief.findFirst({ where: { id: row.id, client: { archivedAt: null, trashedAt: null } }, select: { id: true } })) {
      throw new ConflictException('Сначала восстановите карточку клиента');
    }
    if (row.trashedAt && row.archivedAt) return;
    if (kind === 'roadmap' && await tx.projectRoadmap.count({ where: { id: { not: row.id }, projectId: row.projectId!, archivedAt: null, trashedAt: null } })) {
      throw new ConflictException('Сначала переместите действующую дорожную карту в корзину');
    }
    if (kind === 'plan') {
      const plan = await tx.projectMonthlyPlan.findUniqueOrThrow({ where: { id: row.id }, select: { periodMonth: true } });
      if (await tx.projectMonthlyPlan.count({ where: { id: { not: row.id }, projectId: row.projectId!, periodMonth: plan.periodMonth, archivedAt: null, trashedAt: null } })) {
        throw new ConflictException('На этот месяц уже есть действующий план');
      }
    }
  }

  private async assertDraft(tx: Prisma.TransactionClient, kind: 'report' | 'brief', id: string) {
    const draft = kind === 'report'
      ? await tx.report.findFirst({ where: { id, status: 'DRAFT', sentAt: null, publications: { none: {} } }, select: { id: true } })
      : await tx.clientBrief.findFirst({ where: { id, status: 'DRAFT', completedAt: null, priorBriefId: null,
        answers: { none: {} }, deliveryAttempts: { none: {} },
      }, select: { id: true } });
    if (!draft) throw new ConflictException('Исторический объект нельзя удалить окончательно');
  }

  private async assertPurge(tx: Prisma.TransactionClient, kind: RecordKind, row: Current) {
    const id = row.id;
    const hasTemplateLinks =
      (kind === 'project-type' && await tx.projectType.findFirst({ where: { id, OR: [
        { projects: { some: {} } }, { roadmaps: { some: {} } }, { monthlyPlans: { some: {} } },
      ] }, select: { id: true } })) ||
      (kind === 'roadmap-template' && (
        await tx.projectRoadmap.findFirst({ where: { sourceTemplateId: id }, select: { id: true } }) ||
        await tx.projectRoadmapStage.findFirst({ where: { roadmapTemplateId: id }, select: { id: true } }) ||
        await tx.roadmapTemplate.findFirst({ where: { id, OR: [
          { projects: { some: {} } }, { stages: { some: { tasks: { some: { monthlyPlanTasks: { some: {} } } } } } },
        ] }, select: { id: true } })
      )) ||
      (kind === 'plan-template' && await tx.projectMonthlyPlan.findFirst({ where: { monthlyPlanTemplateId: id }, select: { id: true } })) ||
      (kind === 'workflow-template' && await tx.workflowCategory.findFirst({ where: { id, OR: [
        { tasks: { some: {} } }, { projectRoadmaps: { some: {} } },
      ] }, select: { id: true } })) ||
      (kind === 'brief-template' && await tx.clientBrief.findFirst({ where: { briefTemplateId: id }, select: { id: true } }));
    if (hasTemplateLinks) throw new ConflictException('Шаблон связан с записями, которые нужно сохранить');
    if (kind === 'report' || kind === 'brief') await this.assertDraft(tx, kind, row.id);
    if (kind === 'task' && await tx.task.findFirst({ where: { id: row.id, OR: [
      { statusHistory: { some: {} } }, { timeLogs: { some: {} } }, { comments: { some: {} } }, { approvals: { some: {} } },
      { subtasks: { some: {} } }, { reportLinks: { some: {} } }, { projectExpenses: { some: {} } },
      { assignees: { some: {} } }, { participantHistory: { some: {} } },
    ] }, select: { id: true } })) throw new ConflictException('Задача содержит защищаемую рабочую историю');
    if (kind === 'project' && await tx.project.findFirst({ where: { id: row.id, OR: [
      { tasks: { some: {} } }, { metricPlans: { some: {} } }, { metricFacts: { some: {} } }, { queries: { some: {} } },
      { members: { some: {} } }, { source: { isNot: null } }, { reports: { some: {} } },
    ] }, select: { id: true } })) throw new ConflictException('Проект содержит данные, которые нужно сохранить');
    if (kind === 'client' && await tx.client.findFirst({ where: { id: row.id, OR: [
      { portalUserId: { not: null } }, { contacts: { some: {} } }, { projects: { some: {} } }, { briefs: { some: {} } },
    ] }, select: { id: true } })) throw new ConflictException('Карточка клиента содержит связанные данные');
  }

  private async log(tx: Prisma.TransactionClient, companyId: string, actorId: string | null, kind: RecordKind,
    row: Current, operation: LifecycleOperation, at: Date,
  ) {
    await tx.activityLog.create({ data: { companyId, actorId, action: 'lifecycle.' + operation, entity: registry[kind].table,
      entityId: row.id, summary: { archive: 'Объект архивирован', trash: 'Объект перемещён в корзину',
        restore: 'Объект восстановлен', purge: 'Пустой объект удалён' }[operation],
      metadata: { previousArchive: row.archivedAt?.toISOString() ?? null, previousTrash: row.trashedAt?.toISOString() ?? null,
        scheduled: actorId === null }, createdAt: at,
    } });
  }
}
