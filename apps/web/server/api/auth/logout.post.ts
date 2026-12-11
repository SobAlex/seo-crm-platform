export default defineEventHandler(async (event) => {
  await upstream('/api/auth/logout', { method: 'POST', headers: bffHeaders(event) })
  clearSessionCookie(event)
  return { ok: true }
})
