export default defineEventHandler(event => upstream('/api/lifecycle', { query: getQuery(event), headers: bffHeaders(event) }))
