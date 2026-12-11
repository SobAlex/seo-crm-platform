import { createError, deleteCookie, getCookie, getQuery, sendRedirect } from 'h3'

export default defineEventHandler(async (event) => {
  if (isCentral(event)) throw createError({ statusCode: 404 })
  const { code, state } = getQuery(event)
  const fallback = new URL('/workspaces?unavailable=1', centralOrigin()).href
  if (typeof code !== 'string' || !flowPattern.test(code) || typeof state !== 'string' || !flowPattern.test(state)) {
    return sendRedirect(event, fallback, 303)
  }
  const name = attemptCookie(state)
  const verifier = getCookie(event, name)
  if (!verifier) return sendRedirect(event, fallback, 303)
  deleteCookie(event, name, cookieOptions)
  try {
    const issued = await upstream<IssuedSession & { redirect: string }>('/api/auth/workspace-exchange', {
      method: 'POST', headers: bffHeaders(event),
      body: { code, state, verifier, callback: 'https://' + requestHost(event) + '/session/callback' }
    })
    writeSessionCookie(event, issued)
    return sendRedirect(event, issued.redirect, 303)
  } catch {
    return sendRedirect(event, fallback, 303)
  }
})
