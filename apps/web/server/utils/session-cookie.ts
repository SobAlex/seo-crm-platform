import { deleteCookie, getCookie, setCookie, type H3Event } from 'h3'

export const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: true, path: '/' } as const
const credentialName = (event: H3Event) => isCentral(event) ? '__Host-crm-global' : '__Host-crm-workspace'

export function readSessionCookie(event: H3Event) {
  return getCookie(event, credentialName(event))
}

export function writeSessionCookie(event: H3Event, issued: { sessionToken: string; expiresAt: string }) {
  setCookie(event, credentialName(event), issued.sessionToken, { ...cookieOptions, expires: new Date(issued.expiresAt) })
}

export function clearSessionCookie(event: H3Event) {
  deleteCookie(event, credentialName(event), cookieOptions)
  deleteCookie(event, 'auth_token', { path: '/' })
  deleteCookie(event, 'seo_role', { path: '/' })
}

export interface IssuedSession {
  sessionToken: string
  expiresAt: string
}
