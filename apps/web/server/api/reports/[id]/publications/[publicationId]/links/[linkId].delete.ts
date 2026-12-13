export default defineEventHandler((event) => {
  const id = encodeURIComponent(getRouterParam(event, 'id') || '')
  const publication = encodeURIComponent(getRouterParam(event, 'publicationId') || '')
  const link = encodeURIComponent(getRouterParam(event, 'linkId') || '')
  return upstream(`/api/reports/${id}/publications/${publication}/links/${link}`, { method: 'DELETE', headers: bffHeaders(event) })
})
