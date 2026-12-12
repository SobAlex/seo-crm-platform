export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 404 })
  return upstream('/api/tasks/assigned/' + encodeURIComponent(id), { headers: bffHeaders(event) })
})
