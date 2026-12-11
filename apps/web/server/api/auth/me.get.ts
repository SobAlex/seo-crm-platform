export default defineEventHandler(async (event) => {
  try {
    return await upstream('/api/auth/me', { headers: bffHeaders(event) })
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode === 401 && readSessionCookie(event)) clearSessionCookie(event)
    throw err
  }
})
