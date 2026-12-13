export default defineEventHandler((event) => {
  const id = encodeURIComponent(getRouterParam(event, 'id') || '')
  if (event.method !== 'GET' && event.method !== 'POST') throw createError({ statusCode: 405 })
  return upstream(`/api/reports/${id}/publications`, { method: event.method, headers: bffHeaders(event) })
})
