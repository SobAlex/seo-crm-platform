export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^(?:others|[0-9a-f-]{36})$/.test(id)) throw createError({ statusCode: 404 })
  const result = await upstream<{ currentRevoked: boolean }>('/api/auth/sessions/' + id, {
    method: 'POST', headers: bffHeaders(event)
  })
  if (result.currentRevoked) clearSessionCookie(event)
  return result
})
