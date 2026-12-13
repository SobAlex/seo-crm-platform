export default defineEventHandler(event => upstream('/api/calendar', { query: getQuery(event), headers: bffHeaders(event) }))
