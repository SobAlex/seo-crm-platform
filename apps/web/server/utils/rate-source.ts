import { isIP } from 'node:net'

function canonicalAddress(raw: string | undefined) {
  const address = raw?.trim().toLowerCase() ?? ''
  if (address.includes('%')) return ''
  if (address.startsWith('::ffff:') && isIP(address.slice(7)) === 4) return address.slice(7)
  const version = isIP(address)
  if (version === 4) return address
  return version === 6 ? new URL('http://[' + address + ']').hostname.slice(1, -1) : ''
}

export function resolveRateSource(peer: string | undefined, proxyClient: string | undefined, trustedList = '') {
  const socket = canonicalAddress(peer)
  if (!socket) return 'local'
  const trusted = trustedList.split(',').some(entry => canonicalAddress(entry) === socket)
  return trusted ? canonicalAddress(proxyClient) || socket : socket
}
