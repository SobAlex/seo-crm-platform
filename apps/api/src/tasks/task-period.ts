import { Prisma } from '@prisma/client';
import { scopeFor } from '../access';
import { calendarMonth, metricMonth, nextMonth } from '../analytics/metrics';
import type { AuthPayload } from '../auth/auth.types';

export function taskPeriod(raw: string, actor?: AuthPayload) {
  const month = metricMonth(raw);
  const start = new Date(month + '-01T00:00:00Z');
  const dates = { gte: start, lt: nextMonth(month) };
  const completion = { newStatus: 'DONE' } as const;
  const completed: Prisma.TaskWhereInput = {
    statusHistory: { some: { ...completion, createdAt: dates }, none: { ...completion, createdAt: { lt: start } } },
  };
  const logged = { loggedAt: dates, hours: { gt: 0 } };
  const notes = { createdAt: dates, isReportNote: true, isInternal: false, clientVisible: true, removedAt: null };
  const reportedWork: Prisma.TaskWhereInput = { OR: [
    { timeLogs: { some: logged } }, { comments: { some: notes } }, completed,
  ] };
  const planned: Prisma.TaskWhereInput = { planMonth: month, monthlyPlanId: { not: null } };
  const visibleInMonth: Prisma.TaskWhereInput[] = [
    planned,
    { monthlyPlanId: null, createdAt: dates },
    { lifecycleStatus: { not: 'DONE' }, deadline: dates },
    reportedWork,
  ];
  if (actor && scopeFor(actor, 'finance.expense.view') !== 'deny') {
    visibleInMonth.push({ projectExpenses: { some: { periodMonth: start, voidedAt: null } } });
  } else if (actor && scopeFor(actor, 'finance.expense.write') !== 'deny') {
    visibleInMonth.push({ projectExpenses: { some: { periodMonth: start, voidedAt: null, authorId: actor.sub } } });
  }
  return { month, dates, planned, visible: { OR: visibleInMonth }, reportedWork, notes };
}

export const firstTaskCompletion = {
  where: { newStatus: 'DONE' },
  orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  take: 1,
  select: { createdAt: true },
} satisfies Prisma.Task$statusHistoryArgs;

export function taskMonthOrigin(task: { monthlyPlanId: string | null; planMonth: string | null; createdAt: Date }) {
  return task.monthlyPlanId && task.planMonth ? task.planMonth : calendarMonth(task.createdAt);
}

export function taskMonthlyCounts(
  tasks: { monthlyPlanId: string | null; planMonth: string | null; statusHistory: { createdAt: Date }[] }[],
  month: string,
) {
  return {
    total: tasks.length,
    planned: tasks.filter(task => task.monthlyPlanId && task.planMonth === month).length,
    done: tasks.filter(task => task.statusHistory[0] && calendarMonth(task.statusHistory[0].createdAt) === month).length,
  };
}
