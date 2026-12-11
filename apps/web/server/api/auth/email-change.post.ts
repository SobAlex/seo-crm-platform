export default defineEventHandler(async (event) => upstream('/api/auth/email-change', {
  method: 'POST', headers: bffHeaders(event), body: await readBody(event)
}))
