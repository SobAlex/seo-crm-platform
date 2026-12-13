export default defineEventHandler(event => upstream('/api/portal/publications', { headers: bffHeaders(event) }))
