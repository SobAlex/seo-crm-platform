export default defineEventHandler(event => upstream('/api/portal/approvals', { headers: bffHeaders(event) }))
