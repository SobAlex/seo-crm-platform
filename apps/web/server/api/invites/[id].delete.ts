export default defineEventHandler((event) => upstream('/api/invites/' + getRouterParam(event, 'id'), {
  method: 'DELETE', headers: bffHeaders(event)
}))
