import { getQuery, getRouterParam, readBody, setResponseStatus } from 'h3'

export default defineEventHandler(async (event) => {
  const slugParam = getRouterParam(event, 'slug')
  const slug = Array.isArray(slugParam) ? slugParam.join('/') : slugParam || ''
  const method = event.method
  if (slug.startsWith('public/')) {
    setResponseHeader(event, 'Cache-Control', 'private, no-store')
    setResponseHeader(event, 'Referrer-Policy', 'no-referrer')
    setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow, noarchive')
  }
  const hasBody = method !== 'GET' && method !== 'HEAD'
  if (method === 'POST') setResponseStatus(event, 201)
  return upstream(`/api/briefs/${slug}`, {
    method,
    query: getQuery(event),
    body: hasBody ? await readBody(event) : undefined,
    headers: bffHeaders(event)
  })
})
