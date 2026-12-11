import { getRequestHeader, readRawBody } from 'h3'

export default defineEventHandler(async (event) => {
  const length = Number(getRequestHeader(event, 'content-length'))
  const contentType = getRequestHeader(event, 'content-type')
  if (!Number.isSafeInteger(length) || length <= 0 || length > 21 * 1024 * 1024 ||
    !contentType?.startsWith('multipart/form-data;')) throw createError({ statusCode: 413 })
  const headers = new Headers(bffHeaders(event))
  headers.set('content-type', contentType)
  return upstream('/api/files/upload', {
    method: 'POST', headers, body: await readRawBody(event, false)
  })
})
