export default defineEventHandler((event) => {
  const id = encodeURIComponent(getRouterParam(event, 'id') || '')
  const publication = encodeURIComponent(getRouterParam(event, 'publicationId') || '')
  return upstreamPdf(event, `/api/reports/${id}/publications/${publication}/pdf`)
})
