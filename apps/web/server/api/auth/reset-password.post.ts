export default defineEventHandler(async (event) => upstream('/api/auth/reset-password', {
  method: 'POST', headers: bffHeaders(event), body: await readBody(event)
}))
