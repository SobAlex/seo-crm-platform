import { getQuery } from 'h3'

export default defineEventHandler((event) => {
  return upstream('/api/projects', {
    query: getQuery(event),
    headers: authCookieHeader(event)
  })
})
