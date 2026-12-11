export default defineEventHandler((event) => {
  return upstream('/api/reports', {
    headers: bffHeaders(event)
  })
})
