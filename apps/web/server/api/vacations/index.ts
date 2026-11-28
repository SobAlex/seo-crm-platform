import { readBody } from 'h3'

export default defineEventHandler(async (event) => {
  const method = event.method
  const hasBody = method !== 'GET' && method !== 'HEAD'
  return upstream('/api/vacations', {
    method,
    body: hasBody ? await readBody(event) : undefined,
    headers: authCookieHeader(event)
  })
})
