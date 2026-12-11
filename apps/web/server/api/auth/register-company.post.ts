export default defineEventHandler(async (event) => upstream('/api/auth/register-company', {
  method: 'POST', headers: bffHeaders(event), body: await readBody(event)
}))
