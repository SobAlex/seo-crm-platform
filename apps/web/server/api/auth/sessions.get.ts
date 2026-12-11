export default defineEventHandler((event) => upstream('/api/auth/sessions', { headers: bffHeaders(event) }))
