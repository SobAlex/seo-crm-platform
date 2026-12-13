export default defineEventHandler(async (event) => {
  const id = encodeURIComponent(getRouterParam(event, 'id') || '')
  return upstream(`/api/lifecycle/${id}`, { method: 'POST', body: await readBody(event), headers: bffHeaders(event) })
})
