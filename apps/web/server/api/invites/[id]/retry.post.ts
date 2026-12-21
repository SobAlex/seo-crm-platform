export default defineEventHandler(async (event) => {
  const id = encodeURIComponent(getRouterParam(event, 'id') ?? '')
  return upstream(`/api/invites/${id}/retry`, {
    method: 'POST',
    headers: bffHeaders(event),
    body: await readBody(event)
  })
})
