const CENTRAL_PUBLIC = new Set(['/login', '/register', '/register-company', '/landing', '/forgot-password', '/reset-password'])
const CENTRAL_PRIVATE = new Set(['/workspaces', '/profile'])

function publicLink(path: string) {
  return path === '/brief-form' || path.startsWith('/brief-form/') || path.startsWith('/public/reports/')
}

export default defineNuxtRouteMiddleware(async (to) => {
  if (to.path.replace(/\/+$/, '').toLowerCase() === '/superadmin') {
    throw createError({ statusCode: 404, fatal: true })
  }
  const auth = useAuth()
  const { scope } = await auth.context()
  if (publicLink(to.path)) return
  if (scope === 'global') {
    if (CENTRAL_PUBLIC.has(to.path)) return
    if (CENTRAL_PRIVATE.has(to.path)) {
      if (!await auth.fetchAccount()) return navigateTo('/login')
      return
    }
    if (to.path === '/') return navigateTo('/workspaces')
    throw createError({ statusCode: 404, fatal: true })
  }

  if (CENTRAL_PUBLIC.has(to.path) || CENTRAL_PRIVATE.has(to.path)) {
    return navigateTo(auth.centralUrl(to.path), { external: true })
  }
  const user = await auth.fetchUser()
  if (!user) return navigateTo('/session/start?return=' + encodeURIComponent(to.fullPath), { external: true })
  if (user.role === 'client' && to.path !== '/portal') return navigateTo('/portal')
  if (user.role === 'contractor' && to.path !== '/tasks/assigned') return navigateTo('/tasks/assigned')
  if (user.role !== 'client' && to.path === '/portal') throw createError({ statusCode: 404, fatal: true })
})
