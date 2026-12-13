export default defineEventHandler(event => upstream('/api/dashboard', { query: getQuery(event), headers: bffHeaders(event) }))
