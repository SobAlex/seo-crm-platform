export default defineEventHandler((event) => {
  const token = encodeURIComponent(getRouterParam(event, 'token') || '')
  return upstreamPdf(event, `/api/public/reports/${token}/pdf`)
})
