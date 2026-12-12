export default defineEventHandler(async (event) => {
  const name = getRouterParam(event, 'name') || ''
  if (!/^[a-f0-9-]{36}(\.[a-z0-9]{1,12})?$/.test(name)) throw createError({ statusCode: 404 })
  const response = await fetch(upstreamUrl('/api/files/' + name), {
    headers: bffHeaders(event), redirect: 'error'
  })
  if (!response.ok || !response.body) throw createError({ statusCode: response.status })
  for (const name of ['content-type', 'content-disposition', 'content-security-policy', 'x-content-type-options']) {
    const value = response.headers.get(name)
    if (value) setResponseHeader(event, name, value)
  }
  return sendStream(event, response.body)
})
