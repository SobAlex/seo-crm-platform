export default defineEventHandler(async (event) => {
  const issued = await upstream<Partial<IssuedSession> & { href: string }>('/api/auth/register-by-invite', {
    method: 'POST', headers: bffHeaders(event), body: await readBody(event)
  })
  if (issued.sessionToken && issued.expiresAt) {
    writeSessionCookie(event, { sessionToken: issued.sessionToken, expiresAt: issued.expiresAt })
  }
  return { href: issued.href }
})
