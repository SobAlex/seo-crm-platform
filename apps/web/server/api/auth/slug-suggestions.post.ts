export default defineEventHandler(async (event) => upstream('/api/auth/slug-suggestions', {
  method: 'POST', headers: bffHeaders(event), body: await readBody(event)
}))
