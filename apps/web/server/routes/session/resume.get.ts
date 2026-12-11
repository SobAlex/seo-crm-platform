import { createError, deleteCookie, getCookie, sendRedirect } from 'h3'

export default defineEventHandler((event) => {
  if (!isCentral(event)) throw createError({ statusCode: 404 })
  const stored = getCookie(event, flowCookie)
  if (stored) {
    deleteCookie(event, flowCookie, cookieOptions)
    try {
      return sendRedirect(event, flowUrl(parseFlow(JSON.parse(stored))), 303)
    } catch {
      return sendRedirect(event, '/workspaces?unavailable=1', 303)
    }
  }
  return sendRedirect(event, '/workspaces', 303)
})
