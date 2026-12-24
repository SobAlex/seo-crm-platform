import type { Role } from '@crm/access'
import type { AppIconName } from './icons'
import { LEADS, STAFF } from '~/composables/useRole'

export interface NavItem {
  id: string
  to: string
  label: string
  icon: AppIconName
  roles: Role[]
}

export const NAV: NavItem[] = [
  { id: 'index', to: '/', label: 'Главная', icon: 'home', roles: STAFF },
  { id: 'projects', to: '/projects', label: 'Проекты', icon: 'folder', roles: STAFF },
  { id: 'tasks', to: '/tasks', label: 'Задачи', icon: 'check', roles: STAFF },
  { id: 'tasks', to: '/tasks/assigned', label: 'Мои задачи', icon: 'check', roles: ['contractor'] },
  { id: 'chat', to: '/chat', label: 'Чат', icon: 'chat', roles: STAFF },
  { id: 'reports', to: '/reports', label: 'Отчёты', icon: 'report', roles: STAFF },
  { id: 'clients', to: '/clients', label: 'Клиенты', icon: 'users', roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'] },
  { id: 'executors', to: '/executors', label: 'Сотрудники', icon: 'team', roles: STAFF },
  { id: 'calendar', to: '/calendar', label: 'Календарь', icon: 'calendar', roles: STAFF },
  { id: 'lifecycle', to: '/lifecycle', label: 'Архив и корзина', icon: 'folder', roles: STAFF },
  { id: 'templates', to: '/templates', label: 'Шаблоны', icon: 'layers', roles: LEADS },
  { id: 'portal', to: '/portal', label: 'Мой проект', icon: 'home', roles: ['client'] },
]

export const NAV_FOOT: NavItem[] = [
]

export const BOTTOM = ['index', 'projects', 'tasks', 'calendar']

export function isActive(item: NavItem, path: string): boolean {
  if (item.to === '/') return path === '/'
  return path === item.to || path.startsWith(item.to + '/')
}
