export default defineEventHandler(async (event) => {
  return upstream('/api/integrations', {
    method: 'GET',
    headers: authCookieHeader(event)
  })
})
