import { createError, getRequestHeader, type H3Event } from 'h3'

export function centralOrigin() {
  const url = new URL(process.env.CRM_CENTRAL_ORIGIN ?? 'https://crm.test')
  if (url.protocol !== 'https:' || url.href !== url.origin + '/') {
    throw new Error('CRM_CENTRAL_ORIGIN must be an HTTPS origin')
  }
  return url
}

export function requestHost(event: H3Event) {
  const host = getRequestHeader(event, 'host')?.toLowerCase() || ''
  const central = centralOrigin()
  if (host === central.host) return host
  const zone = process.env.CRM_WORKSPACE_ZONE ?? 'crm.test'
  const suffix = '.' + zone + (central.port ? ':' + central.port : '')
  if (host.endsWith(suffix) && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host.slice(0, -suffix.length))) return host
  throw createError({ statusCode: 404, statusMessage: 'Workspace unavailable' })
}

export function isCentral(event: H3Event) {
  return requestHost(event) === centralOrigin().host
}
