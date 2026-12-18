import type Koa from 'koa'

const guestPosts = new Set([
  '/api/1/sessions',
  '/api/1/sessions/challenge',
  '/api/1/users',
  '/api/1/users/signup-challenge',
])

/** Native clients authenticate these uploads with a per-game result code instead of a session. */
const gameReport =
  /^\/api\/1\/games\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/(?:netcode-rehome|replay|rollback-stats)$/

export function guestRequestAllowed(method: string, path: string) {
  if (method === 'POST') {
    return (
      guestPosts.has(path) ||
      /^\/api\/1\/users\/username-available\/[^/]+$/.test(path) ||
      gameReport.test(path)
    )
  }
  if (method !== 'GET' && method !== 'HEAD') return false
  return (
    path === '/config' ||
    path === '/api/1/sessions' ||
    path === '/robots.txt' ||
    path === '/third-party-licenses.json' ||
    /^\/locales\/[\w-]+\/[\w-]+\.json$/.test(path) ||
    // Electron fetches downloads without its account token. The file store validates the URL.
    path.startsWith('/files/')
  )
}

/** Runs after JWT and Redis session validation. WebSocket admission is handled separately. */
export async function privateAccess(ctx: Koa.Context, next: Koa.Next) {
  if (process.env.RALLYROOM_PRIVATE === 'true') {
    if (ctx.method === 'GET' && ctx.path === '/api/1/rallyroom-session') {
      ctx.status = ctx.session?.user ? 204 : 401
      return
    }
    if (!ctx.session?.user && !guestRequestAllowed(ctx.method, ctx.path)) {
      ctx.throw(401)
    }
  }
  await next()
}
