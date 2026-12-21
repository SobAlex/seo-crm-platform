export default defineEventHandler((event) => upstream('/api/invites', {
  headers: bffHeaders(event),
  query: getQuery(event)
}))
