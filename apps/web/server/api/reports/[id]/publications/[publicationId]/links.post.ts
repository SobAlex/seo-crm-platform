export default defineEventHandler((event) => {
  const id = encodeURIComponent(getRouterParam(event, 'id') || '')
  const publication = encodeURIComponent(getRouterParam(event, 'publicationId') || '')
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  return upstream(`/api/reports/${id}/publications/${publication}/links`, { method: 'POST', headers: bffHeaders(event) })
})
