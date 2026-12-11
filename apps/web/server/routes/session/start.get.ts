import { createError, sendRedirect } from 'h3'

export default defineEventHandler(async (event) => {
  if (isCentral(event)) throw createError({ statusCode: 404 })
  await upstream('/api/auth/workspace-host', { headers: bffHeaders(event) })
  return sendRedirect(event, flowUrl(newFlow(event)), 303)
})
