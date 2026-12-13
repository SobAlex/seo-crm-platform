export default defineEventHandler(async event => {
  const screen = encodeURIComponent(getRouterParam(event, 'screen') || '')
  if (!['GET', 'PUT', 'DELETE'].includes(event.method)) throw createError({ statusCode: 405 })
  return upstream('/api/preferences/registry/' + screen, { method: event.method, headers: bffHeaders(event),
    body: event.method === 'PUT' ? await readBody(event) : undefined })
})
