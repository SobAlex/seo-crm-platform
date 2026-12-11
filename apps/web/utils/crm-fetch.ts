type CrmFetchOptions = NonNullable<Parameters<typeof $fetch>[1]>

export function crmFetch<T = unknown>(path: string, options: CrmFetchOptions = {}): Promise<T> {
  const method = options.method?.toUpperCase() || 'GET'
  const headers = new Headers(options.headers)
  if (method !== 'GET' && method !== 'HEAD') headers.set('x-crm-request', '1')
  if (import.meta.server) {
    const event = tryUseNuxtApp()?.ssrContext?.event
    if (event) {
      const host = event.node.req.headers.host
      if (host) headers.set('host', host)
      return event.$fetch(path, { ...options, headers }) as Promise<T>
    }
  }
  return $fetch(path, { ...options, headers }) as Promise<T>
}
