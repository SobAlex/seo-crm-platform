export default defineEventHandler(async (event) => {
  if (event.method !== 'GET' && event.method !== 'PUT') throw createError({ statusCode: 405 })
  return upstream('/api/notifications/settings', { method: event.method, headers: bffHeaders(event),
    body: event.method === 'PUT' ? await readBody(event) : undefined })
})
