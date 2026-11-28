import { defineEventHandler, proxyRequest } from 'h3'

export default defineEventHandler(async (event) => {
  return await proxyRequest(event, `${apiOrigin()}/api/files/upload`)
})
