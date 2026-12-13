export default defineEventHandler(async (event) => {
  const method = event.method
  if (method !== 'PUT' && method !== 'DELETE') throw createError({ statusCode: 405 })
  return upstream('/api/dashboard/settings', { method, headers: bffHeaders(event), body: method === 'PUT' ? await readBody(event) : undefined })
})
