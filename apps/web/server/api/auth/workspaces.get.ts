export default defineEventHandler((event) => upstream('/api/auth/workspaces', { headers: bffHeaders(event) }))
