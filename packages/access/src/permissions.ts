import type { Profile } from './roles';
import type { Scope } from './scopes';

export const ACTIONS = [
  'dashboard.view',
  'company.profile.manage',
  'company.billing.manage',
  'company.delete',
  'users.invite',
  'users.deactivate',
  'users.assign_role',
  'directory.view',
  'templates.manage',
  'workflows.manage',
  'integrations.manage',
  'project.sources.link',
  'metrics.view',
  'client.view',
  'client.manage',
  'project.create',
  'project.view',
  'project.update',
  'project.apply_template',
  'project.archive',
  'project.delete',
  'project.assign_team',
  'task.create',
  'task.view',
  'task.update',
  'task.delete',
  'task.assign',
  'task.review',
  'comment.internal.write',
  'comment.client.write',
  'time.log',
  'time.view',
  'time.approve',
  'finance.fee.view',
  'finance.rate.view',
  'finance.hours.view',
  'finance.cost.view',
  'finance.payout.manage',
  'finance.payout.view',
  'report.view',
  'report.draft',
  'report.review',
  'report.publish',
  'brief.manage',
  'brief.respond',
  'portal.view',
  'portal.preview',
  'portal.request.create',
  'portal.request.respond',
  'audit.run',
  'audit.view',
  'audit.apply',
] as const;

export type Action = (typeof ACTIONS)[number];

type Grant = Readonly<Record<Profile, Scope>>;

function grant(
  seoHead: Scope,
  mgrHead: Scope,
  seoSpecialist: Scope,
  accountManager: Scope,
  contractor: Scope = 'deny',
  owner: Scope = 'workspace',
  client: Scope = 'deny',
): Grant {
  return {
    owner,
    seo_head: seoHead,
    mgr_head: mgrHead,
    seo_specialist: seoSpecialist,
    account_manager: accountManager,
    contractor,
    client,
  };
}

const staffAll = (employee: Scope, contractor: Scope = 'deny'): Grant =>
  grant('workspace', 'workspace', employee, employee, contractor);

const ownerOnly: Grant = grant('deny', 'deny', 'deny', 'deny');

const clientOnly: Grant = grant('deny', 'deny', 'deny', 'deny', 'deny', 'deny', 'portal');

/** Матрица из struktura_dostupov.json v1.4.0. Всё, чего здесь нет, — deny. */
export const GRANTS: Readonly<Record<Action, Grant>> = {
  'dashboard.view': staffAll('member'),
  'company.profile.manage': ownerOnly,
  'company.billing.manage': ownerOnly,
  'company.delete': ownerOnly,
  'users.invite': staffAll('deny'),
  'users.deactivate': staffAll('deny'),
  'users.assign_role': ownerOnly,
  'directory.view': staffAll('workspace'),
  'templates.manage': grant('workspace', 'deny', 'deny', 'deny'),
  'workflows.manage': grant('workspace', 'deny', 'deny', 'deny'),
  'integrations.manage': staffAll('deny'),
  'project.sources.link': staffAll('member'),
  'metrics.view': staffAll('member'),
  'client.view': grant('workspace', 'workspace', 'deny', 'workspace'),
  'client.manage': grant('deny', 'workspace', 'deny', 'workspace'),
  'project.create': grant('workspace', 'workspace', 'deny', 'workspace'),
  'project.view': staffAll('member'),
  'project.update': staffAll('member'),
  'project.apply_template': staffAll('member'),
  'project.archive': grant('workspace', 'workspace', 'deny', 'member'),
  'project.delete': ownerOnly,
  'project.assign_team': grant('workspace', 'workspace', 'deny', 'member'),
  'task.create': staffAll('member'),
  'task.view': staffAll('member', 'assigned'),
  'task.update': staffAll('member', 'assigned'),
  'task.delete': staffAll('self'),
  'task.assign': staffAll('member'),
  'task.review': staffAll('setter'),
  'comment.internal.write': staffAll('member', 'assigned'),
  'comment.client.write': staffAll('member'),
  'time.log': staffAll('member', 'assigned'),
  'time.view': staffAll('member', 'assigned'),
  'time.approve': staffAll('setter'),
  'finance.fee.view': grant('workspace', 'workspace', 'deny', 'member'),
  'finance.rate.view': grant('workspace', 'workspace', 'deny', 'member'),
  'finance.hours.view': staffAll('member'),
  'finance.cost.view': ownerOnly,
  'finance.payout.manage': grant('workspace', 'workspace', 'deny', 'member'),
  'finance.payout.view': staffAll('member', 'assigned'),
  'report.view': staffAll('member'),
  'report.draft': staffAll('member'),
  'report.review': grant('workspace', 'workspace', 'deny', 'member'),
  'report.publish': grant('deny', 'workspace', 'deny', 'member'),
  'brief.manage': grant('workspace', 'workspace', 'deny', 'member'),
  'brief.respond': clientOnly,
  'portal.view': clientOnly,
  'portal.preview': staffAll('member'),
  'portal.request.create': grant('workspace', 'workspace', 'deny', 'member'),
  'portal.request.respond': clientOnly,
  'audit.run': staffAll('member'),
  'audit.view': staffAll('member'),
  'audit.apply': staffAll('member'),
};

export function isAction(value: unknown): value is Action {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(GRANTS, value);
}
