export default defineEventHandler(async (event) => {
  const started = performance.now()
  const issued = await upstream<IssuedSession & { workspaces: { href: string }[] }>('/api/auth/login', {
    method: 'POST', headers: bffHeaders(event), body: await readBody(event)
  })
  writeSessionCookie(event, issued)
  setResponseHeader(event, 'Server-Timing', `auth;dur=${Math.round(performance.now() - started)}`)
  return { ok: true, workspaces: issued.workspaces }
})
