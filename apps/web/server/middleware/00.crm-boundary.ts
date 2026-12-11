import { createError, getRequestHeader, setResponseHeaders } from 'h3'

export default defineEventHandler((event) => {
  const host = requestHost(event)
  if (event.path.startsWith('/_nuxt/')) return
  setResponseHeaders(event, {
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY'
  })
  if (['GET', 'HEAD', 'OPTIONS'].includes(event.method)) return
  const origin = getRequestHeader(event, 'origin')
  const fetchSite = getRequestHeader(event, 'sec-fetch-site')
  if (origin !== 'https://' + host || (fetchSite && fetchSite !== 'same-origin') ||
    getRequestHeader(event, 'x-crm-request') !== '1') {
    throw createError({ statusCode: 403, statusMessage: 'Invalid request origin' })
  }
})
