import { BadRequestException, NotFoundException } from '@nestjs/common';
import { type Action } from '@crm/access';
import { Prisma } from '@prisma/client';
import { scopeFor } from '../access';
import type { AuthPayload } from '../auth/auth.types';
import { projectWhere } from '../object-access';

const STAFF = ['owner', 'seo_head', 'mgr_head', 'seo_specialist', 'account_manager'] as const;
type FilterRule = readonly string[] | 'month' | 'year' | 'project' | 'member' | 'workflow' | 'stage' | 'roadmapStage' | 'day' | 'work' | 'city' | 'lifecycleKind';
type Column = string | { key: string; action: Action };
interface Screen {
  action: Action;
  roles?: readonly string[];
  columns: readonly Column[];
  sort: readonly string[];
  modes?: readonly string[];
  filters: Readonly<Record<string, FilterRule>>;
}
const screens: Record<string, Screen> = {
  projects: { action: 'project.view', columns: ['name', 'status', 'traffic', 'leads', 'top10', 'works', 'hours',
    { key: 'fee', action: 'finance.fee.view' }], sort: ['name', 'status', 'traffic', 'leads', 'top10', 'works', 'hours'],
    filters: { scope: ['all', 'mine'], month: 'month' } },
  clients: { action: 'client.card.view', columns: ['name', 'contact', 'brief', 'projects', { key: 'actions', action: 'client.manage' }], sort: ['name', 'brief', 'projects'],
    filters: { coop: ['all', 'active', 'paused', 'lead'], city: 'city' } },
  employees: { action: 'directory.view', columns: ['name', 'role', 'department', 'projects', 'active', 'load', 'done', { key: 'actions', action: 'users.assign_role' }],
    sort: ['name', 'role', 'department', 'projects', 'active', 'load', 'done'], modes: ['list', 'load'],
    filters: { role: ['', ...STAFF, 'contractor', 'client'] } },
  tasks: { action: 'task.view', columns: ['select', 'name', 'project', 'assignee', 'deadline', { key: 'time', action: 'time.view' }, 'actions'],
    sort: ['name', 'project', 'assignee', 'deadline', 'time'], modes: ['list', 'board'],
    filters: { focus: ['all', 'exec', 'set'], projectId: 'project', processId: 'workflow', stageId: 'stage',
      assigneeId: 'member', flag: ['', 'attention', 'review', 'overdue', 'waiting'], work: 'work',
      status: ['', 'planned', 'progress', 'review', 'rework', 'waiting', 'done'], roadmapStageId: 'roadmapStage',
      due: ['', 'overdue', 'none'], from: 'day', to: 'day' } },
  reports: { action: 'report.view', columns: ['name', 'period', 'status', 'actions'], sort: ['name', 'period', 'status'],
    filters: { projectId: 'project', status: ['all', 'draft', 'review', 'published', 'sent'], year: 'year', month: ['all', ...Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'))] } },
  expenses: { action: 'finance.hours.view', columns: ['date', 'description', 'category', 'source', 'amount', 'attachment', 'actions'],
    sort: ['date', 'description', 'category', 'amount'], filters: { month: 'month',
      source: ['', 'PROJECT_BUDGET', 'CLIENT_SEPARATE'], category: ['', 'DEVELOPMENT', 'COPYWRITING', 'PROMOTION', 'SERVICES', 'DESIGN', 'OTHER'] } },
  approvals: { action: 'project.view', columns: ['name', 'status', 'date', 'description', 'materials', 'actions'],
    sort: ['name', 'status', 'date'], filters: { status: ['', 'DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'REVOKED'] } },
  templates: { action: 'project.view', roles: ['owner', 'seo_head', 'mgr_head'],
    columns: ['name', 'description', { key: 'actions', action: 'templates.manage' }], sort: ['name'],
    modes: ['types', 'roadmap', 'month', 'workflows', 'brief'], filters: {} },
  lifecycle: { action: 'project.view', columns: ['name', 'date', 'actions'], sort: ['name', 'date'], modes: ['archive', 'trash', 'legacy'],
    filters: { kind: 'lifecycleKind' } },
};

const lifecycleAccess: Record<string, Action> = {
  'project-type': 'templates.manage', 'roadmap-template': 'templates.manage', 'plan-template': 'templates.manage',
  'workflow-template': 'workflows.manage', 'brief-template': 'brief.manage',
  project: 'project.archive', client: 'client.manage', task: 'task.delete',
  roadmap: 'project.update', stage: 'project.update', work: 'project.update', plan: 'project.update',
  report: 'report.draft', brief: 'client.manage',
};

export const registryPageSizes = [10, 20, 50, 100, 0];

const ownRecord = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : {};

export function registryPolicy(actor: AuthPayload, screen: string) {
  const policy = Object.hasOwn(screens, screen) ? screens[screen] : undefined;
  if (!policy || !(policy.roles ?? STAFF).some(role => role === actor.role) || scopeFor(actor, policy.action) === 'deny') {
    throw new NotFoundException('Настройки экрана недоступны');
  }
  const columns = policy.columns.flatMap(column => typeof column === 'string' ? [column]
    : scopeFor(actor, column.action) !== 'deny' ? [column.key] : []);
  return { ...policy, columns };
}

export async function registrySettings(db: Prisma.TransactionClient, actor: AuthPayload, screen: string, raw: unknown, strict = false) {
  const policy = registryPolicy(actor, screen);
  const input = ownRecord(raw);
  const valid = (condition: boolean) => {
    if (!condition && strict) throw new BadRequestException('Недопустимая настройка реестра');
    return condition;
  };
  if (strict) valid(Object.keys(input).every(key => ['columns', 'widths', 'sort', 'pageSize', 'mode', 'filters', 'presets'].includes(key)));
  const output: Record<string, Prisma.InputJsonValue> = {};
  if (input.columns !== undefined && valid(Array.isArray(input.columns) && input.columns.length <= 20)) {
    output.columns = [...new Set((input.columns as unknown[]).filter((key): key is string =>
      valid(typeof key === 'string' && policy.columns.includes(key))))];
  }
  if (input.widths !== undefined) {
    const entries = Object.entries(ownRecord(input.widths));
    valid(entries.length <= 20 && input.widths !== null && typeof input.widths === 'object' && !Array.isArray(input.widths));
    output.widths = Object.fromEntries(entries.slice(0, 20).filter(([key, width]) =>
      valid(policy.columns.includes(key) && typeof width === 'number' && Number.isInteger(width) && width >= 80 && width <= 600))) as Record<string, number>;
  }
  if (input.sort !== undefined) {
    const { key, direction } = ownRecord(input.sort);
    if (valid(typeof key === 'string' && policy.sort.includes(key) && (direction === 'asc' || direction === 'desc'))) {
      output.sort = { key: key as string, direction: direction as string };
    }
  }
  if (input.pageSize !== undefined && valid(typeof input.pageSize === 'number' && registryPageSizes.includes(input.pageSize))) {
    output.pageSize = input.pageSize as number;
  }
  if (input.mode !== undefined && valid(typeof input.mode === 'string' && Boolean(policy.modes?.includes(input.mode)))) {
    output.mode = input.mode as string;
  }
  const lookup = new Map<string, Promise<boolean>>();
  async function validateFilter(key: string, value: string) {
    const rule = policy.filters[key];
    if (!rule || value.length > 80) return false;
    if (screen === 'employees' && key === 'role' && value === 'client' && scopeFor(actor, 'users.deactivate') === 'deny') return false;
    if (typeof rule !== 'string') return rule.includes(value);
    if (!value) return true;
    if (rule === 'month') return /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
    if (rule === 'year') return value === 'all' || /^(?!0000)\d{4}$/.test(value);
    if (rule === 'lifecycleKind') return Object.hasOwn(lifecycleAccess, value) && scopeFor(actor, lifecycleAccess[value]) !== 'deny';
    if (rule === 'project') return Boolean(await db.project.findFirst({ where: { ...projectWhere(actor, 'project.view'), id: value, archivedAt: null }, select: { id: true } }));
    if (rule === 'member') return Boolean(await db.companyMember.findFirst({ where: { companyId: actor.companyId, userId: value,
      isActive: true, blockedAt: null, role: { not: 'client' }, user: { blockedAt: null } }, select: { id: true } }));
    if (rule === 'workflow') return value === '__none__' || Boolean(await db.workflowCategory.findFirst({
      where: { companyId: actor.companyId, id: value, archivedAt: null }, select: { id: true } }));
    if (rule === 'day') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const date = new Date(value + 'T00:00:00Z');
      return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }
    if (rule === 'roadmapStage') return Boolean(await db.projectRoadmapStage.findFirst({ where: { id: value,
      archivedAt: null, trashedAt: null, project: { ...projectWhere(actor, 'project.view'), archivedAt: null } }, select: { id: true } }));
    if (rule === 'work') return Boolean(await db.projectRoadmapItem.findFirst({ where: { id: value,
      archivedAt: null, trashedAt: null, project: { ...projectWhere(actor, 'project.view'), archivedAt: null } }, select: { id: true } }));
    if (rule === 'stage') return Boolean(await db.workflowStatus.findFirst({ where: { id: value, archivedAt: null,
      category: { companyId: actor.companyId, archivedAt: null } }, select: { id: true } }));
    if (rule === 'city') return value === 'all' || Boolean(await db.client.findFirst({ where: { companyId: actor.companyId, city: value,
      archivedAt: null, trashedAt: null }, select: { id: true } }));
    return false;
  }
  async function filters(rawFilters: unknown) {
    const entries = Object.entries(ownRecord(rawFilters));
    valid(entries.length <= Object.keys(policy.filters).length && rawFilters !== null && typeof rawFilters === 'object' && !Array.isArray(rawFilters));
    const fields = await Promise.all(entries.slice(0, 12).map(async ([key, value]) => {
      if (!valid(typeof value === 'string')) return null;
      const text = value as string;
      const cacheKey = key + ':' + text;
      if (!lookup.has(cacheKey)) lookup.set(cacheKey, validateFilter(key, text));
      return valid(await lookup.get(cacheKey)!) ? [key, text] as const : null;
    }));
    return Object.fromEntries(fields.filter(field => field !== null));
  }
  if (input.filters !== undefined) output.filters = await filters(input.filters);
  if (input.presets !== undefined && valid(Array.isArray(input.presets) && input.presets.length <= 8)) {
    const entries = (input.presets as unknown[]).slice(0, 8);
    const presets = await Promise.all(entries.map(async item => {
      const { name, filters: fields } = ownRecord(item);
      if (!valid(typeof name === 'string' && name.trim().length >= 1 && name.trim().length <= 60)) return null;
      return { name: (name as string).trim(), filters: await filters(fields) };
    }));
    output.presets = presets.filter(preset => preset !== null);
  }
  return output;
}
