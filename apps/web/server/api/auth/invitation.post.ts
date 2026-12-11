export default defineEventHandler(async (event) => upstream('/api/auth/invitation', {
  method: 'POST', headers: bffHeaders(event), body: await readBody(event)
}))
