export default defineEventHandler(async (event) => {
  const id = encodeURIComponent(getRouterParam(event, 'publicationId') || '')
  return upstream(`/api/portal/publications/${id}/respond`, { method: 'POST', body: await readBody(event), headers: bffHeaders(event) })
})
