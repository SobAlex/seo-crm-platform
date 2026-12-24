import { ForbiddenException } from '@nestjs/common';
import type { Action } from '@crm/access';
import type { Prisma } from '@prisma/client';
import { scopeFor } from './access';
import type { AuthPayload } from './auth/auth.types';

const projectChanges = new Set<Action>([
  'project.update', 'project.settings.update', 'project.apply_template', 'project.archive', 'project.assign_team', 'project.sources.link',
  'task.create', 'task.update', 'task.assign',
  'finance.expense.write', 'finance.expense.correct', 'finance.budget.manage',
  'report.draft', 'report.review', 'report.publish', 'report.send', 'portal.request.create',
]);

export function workingProjectMember(actor: AuthPayload): Prisma.ProjectMemberWhereInput {
  return { companyId: actor.companyId, userId: actor.sub, projectRole: { not: 'GUEST' } };
}

export function projectWhere(
  actor: AuthPayload,
  action: Action,
  onlyMine = false,
): Prisma.ProjectWhereInput {
  const scope = scopeFor(actor, action);
  const company = { companyId: actor.companyId, trashedAt: null };

  if (scope === 'member' || (scope === 'workspace' && onlyMine)) {
    const membership = scope === 'member' && projectChanges.has(action)
      ? workingProjectMember(actor) : { companyId: actor.companyId, userId: actor.sub };
    return { ...company, members: { some: membership } };
  }
  if (scope === 'workspace') return company;

  throw new ForbiddenException('Недостаточно прав на проект');
}

export function taskAssignmentWhere(actor: AuthPayload): Prisma.TaskWhereInput {
  return {
    OR: [
      { assigneeId: actor.sub },
      { assignees: { some: {
        companyId: actor.companyId,
        userId: actor.sub,
        role: { in: ['ASSIGNEE', 'COLLABORATOR'] },
      } } },
    ],
  };
}

export function taskViewWhere(actor: AuthPayload): Prisma.TaskWhereInput {
  const task = { companyId: actor.companyId, trashedAt: null, archivedAt: null };
  if (scopeFor(actor, 'task.view') === 'assigned') {
    return {
      ...task,
      archivedAt: null,
      project: { companyId: actor.companyId, trashedAt: null, archivedAt: null, status: { not: 'ARCHIVED' } },
      ...taskAssignmentWhere(actor),
    };
  }
  return { ...task, project: { ...projectWhere(actor, 'task.view'), archivedAt: null, status: { not: 'ARCHIVED' } } };
}

export function reportWhere(actor: AuthPayload, action: Action): Prisma.ReportWhereInput {
  return { companyId: actor.companyId, archivedAt: null, trashedAt: null, project: projectWhere(actor, action) };
}
