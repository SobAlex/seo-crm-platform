export default defineEventHandler(async (event) => {
  const raw = getRouterParam(event, 'path') || ''
  const path = (Array.isArray(raw) ? raw.join('/') : raw).split('/').map(encodeURIComponent).join('/')
  const method = event.method
  return upstream(`/api/calendar/${path}`, { method, headers: bffHeaders(event),
    body: method === 'POST' || method === 'PUT' ? await readBody(event) : undefined })
})
