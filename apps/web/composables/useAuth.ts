import { isRole, type Role } from '@crm/access'

interface Account {
  id: string
  email: string
  firstName: string
  lastName: string
  phone: string | null
  telegram: string | null
  avatar: string | null
  emailVerifiedAt: string | null
}

export interface AuthUser extends Account {
  role: Role
  companyId: string
  companyName: string
  companyInn: string | null
  companyCity: string | null
  companyAddress: string | null
  companyEmail: string | null
}

export interface WorkspaceChoice {
  slug: string
  name: string
  role: Role
  href: string
}

export function useAuth() {
  const user = useState<AuthUser | null>('auth-workspace-user', () => null)
  const account = useState<Account | null>('auth-global-account', () => null)
  const origin = useRuntimeConfig().public.centralOrigin
  const centralUrl = (path: string) => new URL(path, origin).href
  const requestFetch = useRequestFetch()
  const host = useRequestHeaders(['host']).host
  const headers = host ? { host } : undefined

  async function context() {
    return requestFetch<{ scope: 'global' | 'workspace' }>('/api/auth/context', { headers })
  }

  async function fetchUser() {
    try {
      const profile = await requestFetch<AuthUser>('/api/auth/me', { headers })
      user.value = isRole(profile.role) && profile.companyId ? profile : null
    } catch (error) {
      user.value = null
      if ((error as { statusCode?: number }).statusCode !== 401) throw error
    }
    return user.value
  }

  async function fetchAccount() {
    try {
      account.value = await requestFetch<Account>('/api/auth/me', { headers })
    } catch (error) {
      account.value = null
      if ((error as { statusCode?: number }).statusCode !== 401) throw error
    }
    return account.value
  }

  async function login(email: string, password: string, remember = false) {
    return crmFetch<{ ok: true; workspaces: WorkspaceChoice[] }>('/api/auth/login', {
      method: 'POST', body: { email, password, remember }, retry: 0, timeout: 12_000
    })
  }

  function workspaces() {
    return requestFetch<WorkspaceChoice[]>('/api/auth/workspaces', { headers })
  }

  async function logout(options?: { redirect?: boolean }) {
    await crmFetch('/api/auth/logout', { method: 'POST' })
    account.value = null
    if (options?.redirect !== false) await navigateTo(centralUrl('/login'), { external: true })
  }

  return { user, account, centralUrl, context, fetchUser, fetchAccount, login, logout, workspaces,
    isAuthenticated: computed(() => !!user.value || !!account.value) }
}
