import { getRouterParam, readBody } from 'h3'

export default defineEventHandler(async (event) => {
  const service = getRouterParam(event, 'service')
  return upstream(`/api/integrations/${service}`, {
    method: 'PUT',
    body: await readBody(event),
    headers: authCookieHeader(event)
  })
})
