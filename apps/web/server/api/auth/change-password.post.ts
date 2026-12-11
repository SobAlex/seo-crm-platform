export default defineEventHandler(async (event) => {
  const issued = await upstream<IssuedSession>('/api/auth/change-password', {
    method: 'POST', headers: bffHeaders(event), body: await readBody(event)
  })
  writeSessionCookie(event, issued)
  return { ok: true }
})
