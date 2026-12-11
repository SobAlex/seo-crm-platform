import { createHash, randomBytes } from 'node:crypto'
import { createError, getQuery, setCookie, type H3Event } from 'h3'

export const flowPattern = /^[A-Za-z0-9_-]{43}$/
export const flowCookie = '__Host-crm-flow'
export const attemptCookie = (state: string) => '__Host-crm-attempt-' + state
export const flowOptions = { ...cookieOptions, maxAge: 600 }
export const flowRandom = () => randomBytes(32).toString('base64url')

export interface WorkspaceFlow {
  target: string
  state: string
  challenge: string
  returnPath: string
}

export function newFlow(event: H3Event): WorkspaceFlow {
  const target = requestHost(event)
  const returnPath = getQuery(event).return
  const verifier = flowRandom()
  const state = flowRandom()
  setCookie(event, attemptCookie(state), verifier, flowOptions)
  return {
    target, state, challenge: createHash('sha256').update(verifier).digest('base64url'),
    returnPath: typeof returnPath === 'string' ? returnPath : '/'
  }
}

export function parseFlow(input: Record<string, unknown>): WorkspaceFlow {
  const { target, state, challenge, returnPath } = input
  if (typeof target !== 'string' || target.length > 260 || typeof state !== 'string' || !flowPattern.test(state) ||
    typeof challenge !== 'string' || !flowPattern.test(challenge) || typeof returnPath !== 'string' || returnPath.length > 2048) {
    throw createError({ statusCode: 400 })
  }
  return { target, state, challenge, returnPath }
}

export function flowUrl(flow: WorkspaceFlow) {
  const url = new URL('/session/authorize', centralOrigin())
  url.search = new URLSearchParams({ ...flow }).toString()
  return url.href
}
