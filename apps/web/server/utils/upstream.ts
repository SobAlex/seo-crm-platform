import { createError, getRequestHeader, getRequestIP, sendStream, setResponseHeader, type H3Event } from 'h3'
import { resolveRateSource } from './rate-source'

export function apiOrigin() {
  return useRuntimeConfig().apiBase
}

export function bffHeaders(event: H3Event): HeadersInit {
  const secret = process.env.CRM_BFF_SECRET
  if (!secret || secret.length < 32) throw createError({ statusCode: 503, statusMessage: 'Authentication unavailable' })
  const headers: Record<string, string> = {
    'x-crm-bff': secret,
    'x-crm-host': requestHost(event),
    'x-crm-rate-source': resolveRateSource(getRequestIP(event, { xForwardedFor: false }),
      getRequestHeader(event, 'x-crm-client-ip'), process.env.CRM_TRUSTED_PROXY_IPS)
  }
  const session = readSessionCookie(event)
  if (session) headers['x-crm-session'] = session
  return headers
}

export function upstreamUrl(path: string) {
  if (!path.startsWith('/api/') || path.split('/').some((part) => {
    try {
      const decoded = decodeURIComponent(part)
      return decoded === '.' || decoded === '..' || /[\\/?#%\x00-\x1f]/.test(decoded)
    } catch {
      return true
    }
  })) throw createError({ statusCode: 404 })
  return apiOrigin() + path
}

/** Nest responses are private to the BFF. Only explicit auth handlers can write cookies. */
export async function upstream<T>(path: string, options: Parameters<typeof $fetch>[1] = {}): Promise<T> {
  const url = upstreamUrl(path)
  try {
    return await $fetch(url, { ...options, redirect: 'error', retry: 0 }) as T
  } catch (error) {
    const err = error as { statusCode?: number; status?: number; data?: { message?: unknown } }
    const statusCode = err.statusCode || err.status || 503
    const message = err.data?.message
    const detail = statusCode < 500 && message
      ? (Array.isArray(message) ? message.map(String).join('. ') : String(message))
      : 'Не удалось выполнить запрос'
    throw createError({ statusCode, data: { message: detail } })
  }
}

export async function upstreamPdf(event: H3Event, path: string) {
  const response = await fetch(upstreamUrl(path), { headers: bffHeaders(event), redirect: 'error' })
  if (!response.ok || !response.body) throw createError({ statusCode: response.status })
  setResponseHeader(event, 'Content-Type', 'application/pdf')
  setResponseHeader(event, 'Content-Disposition', 'attachment; filename="seo-report.pdf"')
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  setResponseHeader(event, 'Referrer-Policy', 'no-referrer')
  setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow, noarchive')
  setResponseHeader(event, 'X-Content-Type-Options', 'nosniff')
  return sendStream(event, response.body)
}
