import { getRouterParam, readBody } from 'h3'

export default defineEventHandler(async (event) => {
  const userId = getRouterParam(event, 'userId')
  const method = event.method
  const hasBody = method !== 'GET' && method !== 'HEAD'
  return upstream(`/api/members/${userId}`, {
    method,
    body: hasBody ? await readBody(event) : undefined,
    headers: authCookieHeader(event)
  })
})
