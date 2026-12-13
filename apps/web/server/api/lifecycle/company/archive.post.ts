export default defineEventHandler(async event => upstream('/api/lifecycle/company/archive', {
  method: 'POST', body: await readBody(event), headers: bffHeaders(event)
}))
