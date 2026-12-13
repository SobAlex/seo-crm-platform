import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Action } from '@crm/access';
import type { Prisma } from '@prisma/client';
import { AuthPayload } from '../auth/auth.types';
import { currentActor, lockCompany } from '../auth/membership-policy';
import { BillingService } from '../billing/billing.service';
import { projectWhere } from '../object-access';
import { resolveProjectId } from '../projects/slugs';
import { PrismaService } from '../prisma/prisma.service';
import { METRIC_PROVIDER, type AnalyticsProvider } from './analytics.provider';
import type { ReadMetricProviderDto } from './dto';
import { calendarMonth, metricMonth, nextMonth, percentage, visibility } from './metrics';

const MONTHS = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
const MONTHS_FULL = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

interface ParsedQuery {
  query: string;
  targetUrl: string | null;
  frequency: number | null;
}

function parseLine(line: string): ParsedQuery | null {
  const parts = line.split(';').map((part) => part.trim());
  const query = parts[0] ?? '';
  if (!query) return null;
  let targetUrl: string | null = null;
  let frequency: number | null = null;
  for (const part of parts.slice(1)) {
    if (!part) continue;
    const numeric = part.replace(/\s/g, '').replace(',', '.');
    if (frequency == null && /^\d+(\.\d+)?$/.test(numeric) && !part.startsWith('/')) {
      frequency = Math.round(Number(numeric));
      if (frequency > 2_147_483_647) throw new BadRequestException('Слишком большая частотность фразы');
      continue;
    }
    if (!targetUrl) targetUrl = part;
  }
  return { query, targetUrl, frequency };
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    @Inject(METRIC_PROVIDER) private readonly provider: AnalyticsProvider | null,
  ) {}

  async getProjectDashboard(actor: AuthPayload, idParam: string, periodMonth?: string) {
    const project = await this.resolveProject(actor, idParam, 'metrics.view');
    const requested = metricMonth(periodMonth);
    const source = await this.prisma.projectSource.findUnique({ where: { projectId: project.id }, select: { searchEngine: true } });
    const engine = source?.searchEngine ?? 'YANDEX';
    const [rows, facts, queries] = await Promise.all([
      this.prisma.projectMonthlyMetric.findMany({ where: { projectId: project.id }, orderBy: { month: 'asc' } }),
      this.prisma.projectMetricFact.findMany({ where: { projectId: project.id }, select: {
        periodMonth: true, observedAt: true, manualFields: true,
      } }),
      this.prisma.searchQuery.findMany({
        where: { projectId: project.id, archivedAt: null },
        include: { positions: { where: { engine: { equals: engine, mode: 'insensitive' },
          checkedAt: { gte: new Date(requested + '-01T00:00:00.000Z'), lt: nextMonth(requested) } },
          orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }], take: 1 } },
      }),
    ]);
    const focus = rows.find((row) => row.month === requested);
    const observed = facts.find((row) => calendarMonth(row.periodMonth) === requested);
    const forField = (field: string, fact: number | null | undefined, plan: number | null | undefined) => {
      const manual = observed?.manualFields.includes(field) ?? false;
      return {
        fact: fact ?? null, plan: plan ?? null, pct: percentage(fact, plan),
        source: fact == null ? 'missing' : manual ? 'manual' : 'automatic',
        stale: fact != null && !manual && requested === calendarMonth() && observed?.observedAt != null
          && Date.now() - observed.observedAt.getTime() > 48 * 60 * 60 * 1000,
      };
    };
    const first = rows[0]?.month;
    const last = rows.at(-1)?.month;
    const spellMonth = (month: string, labels: string[]) => labels[Number(month.slice(5, 7)) - 1] ?? month;
    const periodLabel = first && last ? (first === last ? `${spellMonth(first, MONTHS_FULL)} ${first.slice(0, 4)}`
      : `${spellMonth(first, MONTHS_FULL)} ${first.slice(0, 4)} – ${spellMonth(last, MONTHS_FULL).toLowerCase()} ${last.slice(0, 4)}`) : '';
    return {
      projectId: project.id,
      mode: 'fallback' as const,
      month: requested,
      periodLabel,
      visibilityTop10: visibility(queries),
      months: rows.map((row) => spellMonth(row.month, MONTHS) + ' ' + row.month.slice(0, 4)),
      monthKeys: rows.map((row) => row.month),
      observedAt: observed?.observedAt ?? null,
      series: {
        traffic: { fact: rows.map((row) => row.actualTraffic), plan: rows.map((row) => row.plannedTraffic) },
        leads: { fact: rows.map((row) => row.actualLeads), plan: rows.map((row) => row.plannedLeads) },
        top10: { fact: rows.map((row) => row.actualTop10), plan: rows.map((row) => row.plannedTop10) },
      },
      kpi: {
        traffic: forField('traffic', focus?.actualTraffic, focus?.plannedTraffic),
        leads: forField('leads', focus?.actualLeads, focus?.plannedLeads),
        top10: forField('top10', focus?.actualTop10, focus?.plannedTop10),
      },
    };
  }

  async readProvider(actor: AuthPayload, idParam: string, resourceId: string, input: ReadMetricProviderDto) {
    const month = metricMonth(input.month);
    const periodMonth = new Date(month + '-01T00:00:00.000Z');
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const active = await currentActor(tx, actor);
      const project = await this.resolveProject(active, idParam, 'project.sources.link', tx);
      await this.billing.assertEntitlement(active, 'integrations', tx);
      const resource = await tx.projectIntegrationResource.findFirst({
        where: { id: resourceId, projectId: project.id, companyId: actor.companyId,
          connection: { companyId: actor.companyId, provider: 'YANDEX_METRIKA', status: 'CONNECTED' } },
        select: { id: true, connectionId: true, resourceKey: true },
      });
      if (!resource) throw new NotFoundException('Подключённый ресурс проекта не найден');
      if (!this.provider) throw new ServiceUnavailableException('Получение внешних метрик пока недоступно');

      const operationKey = `monthly-metrics:${month}:${input.requestId}`;
      const key = { resourceId: resource.id, operationKey };
      const select = { status: true, failureCode: true, observation: {
        select: { observedAt: true, traffic: true, leads: true },
      } } as const;
      const finished = await tx.integrationSyncRun.findUnique({ where: { resourceId_operationKey: key }, select });
      if (finished) return { month, ...finished };

      const startedAt = new Date();
      let result: Awaited<ReturnType<AnalyticsProvider['read']>> = null;
      try {
        result = await this.provider.read({ companyId: actor.companyId, projectId: project.id,
          connectionId: resource.connectionId, resourceId: resource.id, resourceKey: resource.resourceKey, month });
      } catch {
        const failed = await tx.integrationSyncRun.create({ data: {
          ...key, startedAt, finishedAt: new Date(), status: 'FAILED', failureCode: 'PROVIDER_ERROR',
        }, select });
        return { month, ...failed };
      }
      const observedAt = new Date();
      const valid = (value: number | null) => value === null || (Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647);
      if (result && (!valid(result.traffic) || !valid(result.leads))) {
        const failed = await tx.integrationSyncRun.create({ data: {
          ...key, startedAt, finishedAt: observedAt, status: 'FAILED', failureCode: 'PROVIDER_RESPONSE',
        }, select });
        return { month, ...failed };
      }

      const run = await tx.integrationSyncRun.create({ data: {
        ...key, startedAt, finishedAt: observedAt, status: 'SUCCEEDED',
        observation: { create: { periodMonth, observedAt, traffic: result?.traffic ?? null, leads: result?.leads ?? null } },
      }, select: { id: true, ...select } });
      const factKey = { projectId: project.id, periodMonth };
      const fact = await tx.projectMetricFact.findUnique({ where: { projectId_periodMonth: factKey }, select: { manualFields: true } });
      const values = {
        factTraffic: result?.traffic != null && !fact?.manualFields.includes('traffic') ? result.traffic : undefined,
        factLeads: result?.leads != null && !fact?.manualFields.includes('leads') ? result.leads : undefined,
      };
      if (Object.values(values).some((value) => value !== undefined)) {
        const provenance = { observedAt, sourceRef: run.id };
        await tx.projectMetricFact.upsert({ where: { projectId_periodMonth: factKey },
          create: { ...factKey, ...values, ...provenance, isManualInput: false }, update: { ...values, ...provenance },
        });
      }
      return { month, status: run.status, failureCode: run.failureCode, observation: run.observation };
    });
  }

  async getMarkerQueries(actor: AuthPayload, idParam: string) {
    const project = await this.resolveProject(actor, idParam, 'metrics.view');
    const source = await this.prisma.projectSource.findUnique({ where: { projectId: project.id }, select: { searchEngine: true } });
    const engine = source?.searchEngine ?? 'YANDEX';
    const active = await this.prisma.searchQuery.findMany({
      where: { projectId: project.id, archivedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { positions: { where: { engine: { equals: engine, mode: 'insensitive' } },
        orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }], take: 2 } },
    });
    return {
      engine,
      visibilityTop10: visibility(active),
      items: active.filter((item) => item.isMarker).slice(0, 10).map((item) => {
        const current = item.positions[0];
        const previous = item.positions[1];
        return {
          id: item.id, query: item.query, targetUrl: item.targetUrl, frequency: item.frequency,
          position: current?.position ?? null, checkedAt: current?.checkedAt ?? null,
          previousPosition: previous?.position ?? null,
          delta: current && previous ? previous.position - current.position : null,
        };
      }),
    };
  }

  async importQueries(actor: AuthPayload, idParam: string, rawText: string) {
    const parsed = rawText.split(/\r?\n/).map((line) => parseLine(line.trim())).filter((line): line is ParsedQuery => line != null);
    if (!parsed.length) throw new BadRequestException('Добавьте хотя бы одну поисковую фразу');
    if (parsed.length > 500) throw new BadRequestException('Импортируйте до 500 строк за один раз');
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const active = await currentActor(tx, actor);
      const project = await this.resolveProject(active, idParam, 'project.update', tx);
      const rows = await tx.$queryRaw<{ key: string; order: number }[]>`
        SELECT crm_search_query_key(value) AS key, ordinality::integer - 1 AS "order"
        FROM jsonb_array_elements_text(${JSON.stringify(parsed.map((row) => row.query))}::jsonb) WITH ORDINALITY
        ORDER BY ordinality
      `;
      const keyed = new Map<string, ParsedQuery>();
      for (const row of rows) {
        if (row.key && !keyed.has(row.key)) keyed.set(row.key, parsed[row.order]!);
      }
      if (!keyed.size) throw new BadRequestException('Добавьте хотя бы одну поисковую фразу');
      const found = [...keyed].map(([key, row], index) => ({ ...row, key, isMarker: index < 10 }));
      await tx.$executeRaw`
        INSERT INTO "SearchQuery" (id, "projectId", "normalizedKey", query, "targetUrl", frequency, "isMarker", "createdAt")
        SELECT gen_random_uuid()::text, ${project.id}, item.key, item.query, item."targetUrl", item.frequency, item."isMarker", CURRENT_TIMESTAMP
        FROM jsonb_to_recordset(${JSON.stringify(found)}::jsonb) AS item(key text, query text, "targetUrl" text, frequency integer, "isMarker" boolean)
        ON CONFLICT ("projectId", "normalizedKey") DO UPDATE SET
          query = EXCLUDED.query, "targetUrl" = EXCLUDED."targetUrl", frequency = EXCLUDED.frequency,
          "isMarker" = EXCLUDED."isMarker", "archivedAt" = NULL
      `;
      const archived = await tx.searchQuery.updateMany({
        where: { projectId: project.id, archivedAt: null, normalizedKey: { notIn: [...keyed.keys()] } },
        data: { archivedAt: new Date(), isMarker: false },
      });
      return { imported: found.length, markers: Math.min(found.length, 10), archived: archived.count, duplicates: parsed.length - found.length };
    });
  }

  async getSource(actor: AuthPayload, idParam: string) {
    const project = await this.resolveProject(actor, idParam, 'metrics.view');
    const source = await this.prisma.projectSource.findUnique({ where: { projectId: project.id } });
    return this.presentSource(source);
  }

  async updateSource(actor: AuthPayload, idParam: string, input: { metrikaCounter?: string; goalIds?: string[] }) {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, actor.companyId);
      const active = await currentActor(tx, actor);
      const project = await this.resolveProject(active, idParam, 'project.sources.link', tx);
      await this.billing.assertEntitlement(active, 'integrations', tx);
      const metrikaCounter = input.metrikaCounter === undefined ? undefined : input.metrikaCounter || null;
      const goalIds = input.goalIds && [...new Set(input.goalIds)];
      const source = await tx.projectSource.upsert({
        where: { projectId: project.id },
        create: { projectId: project.id, metrikaCounter: metrikaCounter ?? null, goalIds: goalIds ?? [] },
        update: {
          ...(metrikaCounter !== undefined && { metrikaCounter }), ...(goalIds !== undefined && { goalIds }),
          isAutoSync: false,
        },
      });
      return this.presentSource(source);
    });
  }

  private presentSource(source: { metrikaCounter: string | null; goalIds: string[]; searchEngine: string | null; regionId: number | null } | null) {
    return {
      metrikaCounter: source?.metrikaCounter && /^\d{1,20}$/.test(source.metrikaCounter) ? source.metrikaCounter : null,
      goalIds: source?.goalIds.filter((id) => /^\d{1,20}$/.test(id)) ?? [],
      searchEngine: source?.searchEngine ?? 'YANDEX', regionId: source?.regionId ?? null,
      isAutoSync: false, lastSyncAt: null, availability: 'MANUAL_ONLY',
    };
  }

  private async resolveProject(actor: AuthPayload, idParam: string, action: Action, db: Prisma.TransactionClient = this.prisma) {
    const project = await db.project.findFirst({
      where: { ...projectWhere(actor, action), id: resolveProjectId(idParam) },
      select: { id: true },
    });
    if (!project) throw new NotFoundException('Проект не найден');
    return project;
  }
}
