export default defineEventHandler(async (event) => upstream('/api/members/transfer-ownership', {
  method: 'POST', headers: bffHeaders(event), body: await readBody(event)
}))
