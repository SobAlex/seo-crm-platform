export default defineEventHandler((event) =>
  upstream('/api/tasks/assigned', { headers: bffHeaders(event) }))
