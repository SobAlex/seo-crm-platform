export default defineEventHandler(async (event) => {
  const id = encodeURIComponent(getRouterParam(event, 'id') || '')
  return upstream(`/api/portal/approvals/${id}/respond`, { method: 'POST', body: await readBody(event), headers: bffHeaders(event) })
})
