import { ForbiddenException } from '@nestjs/common';
import type { Action } from '@crm/access';
import type { Prisma } from '@prisma/client';
import { scopeFor } from './access';
import type { AuthPayload } from './auth/auth.types';

function projectMembership(actor: AuthPayload): Prisma.ProjectMemberListRelationFilter {
  return { some: { companyId: actor.companyId, userId: actor.sub } };
}

export function projectWhere(
  actor: AuthPayload,
  action: Action,
  onlyMine = false,
): Prisma.ProjectWhereInput {
  const scope = scopeFor(actor, action);
  const company = { companyId: actor.companyId, trashedAt: null };

  if (scope === 'member' || (scope === 'workspace' && onlyMine)) {
    return { ...company, members: projectMembership(actor) };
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
