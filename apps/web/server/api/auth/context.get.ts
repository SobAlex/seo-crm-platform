export default defineEventHandler(async (event) => {
  if (isCentral(event)) return { scope: 'global' }
  await upstream('/api/auth/workspace-host', { headers: bffHeaders(event) })
  return { scope: 'workspace' }
})
