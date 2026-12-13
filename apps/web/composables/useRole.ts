import {
  ROLES,
  ROLE_INFO,
  can as canAccess,
  canGrantRole,
  isRole,
  profileOf,
  scopeOf,
  type AccessContext,
  type Action,
  type Role
} from '@crm/access'

export const ROLE_TONES: Record<Role, string> = {
  owner: 'bg-zinc-900 text-white',
  seo_head: 'bg-blue-50 text-blue-700',
  mgr_head: 'bg-violet-50 text-violet-700',
  seo_specialist: 'bg-emerald-50 text-emerald-700',
  account_manager: 'bg-amber-50 text-amber-700',
  contractor: 'bg-zinc-100 text-zinc-700',
  client: 'bg-cyan-50 text-cyan-700',
}

export const STAFF: Role[] = ['owner', 'seo_head', 'mgr_head', 'seo_specialist', 'account_manager']
export const LEADS: Role[] = ['owner', 'seo_head', 'mgr_head']
export const INTERNAL: Role[] = [...STAFF, 'contractor']

export const DENY_TIP = 'Недоступно для вашей роли'
export const TIP_SYSTEM = 'Доступно только руководителю SEO или владельцу компании'
export const TIP_TEAM = 'Действие доступно только участникам команды этого проекта'
export const TIP_ACCEPT = 'Принять задачу может только её постановщик или руководитель'

export function homeFor(role: Role): string {
  const home = ROLE_INFO[role].home
  return home === 'portal' ? '/portal' : home === 'tasks' ? '/tasks/assigned' : '/'
}

export function useRole() {
  const auth = useAuth()
  const role = computed<Role>(() => {
    const value = auth.user.value?.role
    if (!isRole(value)) throw createError({ statusCode: 401 })
    return value
  })
  const user = computed(() => {
    const current = auth.user.value
    return {
      id: current?.id ?? '',
      name: current ? personName(current) : '',
      initials: current ? personInitials(current) : '',
      badge: ROLE_TONES[role.value]
    }
  })
  const info = computed(() => ROLE_INFO[role.value])
  const profile = computed(() => profileOf(role.value))
  const roleLabel = computed(() => info.value.name)
  const isLead = computed(() => LEADS.includes(role.value))

  /** Право текущей роли. Без context — есть ли действие хоть в каком-то scope. */
  function can(action: Action, context?: AccessContext): boolean {
    return canAccess(role.value, action, context)
  }

  /** Хотя бы одно из действий доступно. */
  function canAny(...actions: Action[]): boolean {
    return actions.some(a => canAccess(role.value, a))
  }

  /** Видит ли роль все объекты компании по действию (а не только свою команду). */
  function seesWorkspace(action: Action = 'project.view'): boolean {
    return scopeOf(role.value, action) === 'workspace'
  }

  function hasRole(list: readonly string[]): boolean {
    return list.includes(role.value)
  }

  return {
    role,
    user,
    info,
    profile,
    roleLabel,
    isLead,
    roles: ROLES,
    can,
    canAny,
    seesWorkspace,
    hasRole,
    canGrant: (target: Role) => canGrantRole(role.value, target)
  }
}
