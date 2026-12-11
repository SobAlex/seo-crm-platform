export default defineEventHandler(async (event) => {
  const issued = await upstream<IssuedSession & { href: string }>('/api/auth/register-confirm', {
    method: 'POST', headers: bffHeaders(event), body: await readBody(event)
  })
  writeSessionCookie(event, issued)
  return { href: issued.href }
})
