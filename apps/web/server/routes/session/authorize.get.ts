import { createError, deleteCookie, getQuery, sendRedirect, setCookie } from 'h3'

export default defineEventHandler(async (event) => {
  if (!isCentral(event)) throw createError({ statusCode: 404 })
  try {
    const flow = parseFlow(getQuery(event))
    try {
      const result = await upstream<{ redirect: string }>('/api/auth/workspace-authorize', {
        method: 'POST', headers: bffHeaders(event), body: flow
      })
      deleteCookie(event, flowCookie, cookieOptions)
      return sendRedirect(event, result.redirect, 303)
    } catch (err) {
      if ((err as { statusCode?: number }).statusCode !== 401) throw err
      setCookie(event, flowCookie, JSON.stringify(flow), flowOptions)
      return sendRedirect(event, '/login?continue=workspace', 303)
    }
  } catch {
    return sendRedirect(event, '/workspaces?unavailable=1', 303)
  }
})
