export default defineEventHandler((event) =>
  upstream('/api/portal', { headers: bffHeaders(event) }))
