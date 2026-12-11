export default defineEventHandler((event) => upstream('/api/invites', { headers: bffHeaders(event) }))
