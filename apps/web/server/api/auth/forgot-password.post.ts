export default defineEventHandler(async (event) => upstream('/api/auth/forgot-password', {
  method: 'POST', headers: bffHeaders(event), body: await readBody(event)
}))
