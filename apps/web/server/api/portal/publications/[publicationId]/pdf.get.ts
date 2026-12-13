export default defineEventHandler((event) => {
  const id = encodeURIComponent(getRouterParam(event, 'publicationId') || '')
  return upstreamPdf(event, `/api/portal/publications/${id}/pdf`)
})
