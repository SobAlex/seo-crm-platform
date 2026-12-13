export default defineEventHandler((event) => {
  const token = getRouterParam(event, 'token')
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  setResponseHeader(event, 'Referrer-Policy', 'no-referrer')
  setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow, noarchive')
  return upstream(`/api/public/reports/${encodeURIComponent(token || '')}`, { headers: bffHeaders(event) })
})
