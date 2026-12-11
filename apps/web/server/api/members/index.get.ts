export default defineEventHandler(async (event) => {
  return upstream('/api/members', {
    headers: bffHeaders(event), query: getQuery(event)
  })
})
