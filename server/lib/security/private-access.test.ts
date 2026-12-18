import type Koa from 'koa'
import { afterEach, expect, test, vi } from 'vitest'
import { guestRequestAllowed, privateAccess } from './private-access'

afterEach(() => vi.unstubAllEnvs())

test('allow only the startup, login, signup and download routes needed before signing in', () => {
  for (const url of ['/config', '/locales/en/game.json', '/api/1/sessions', '/files/maps/a.scx']) {
    expect(guestRequestAllowed('GET', url)).toBe(true)
  }
  for (const route of [
    'sessions',
    'sessions/challenge',
    'users',
    'users/signup-challenge',
    'users/username-available/test',
  ]) {
    expect(guestRequestAllowed('POST', '/api/1/' + route)).toBe(true)
  }
  for (const route of [
    'users/1/profile',
    'users/by-name/test',
    'games/list',
    'lobbies',
    'maps',
    'admin',
    'users',
    'rallyroom-session',
  ]) {
    expect(guestRequestAllowed('GET', '/api/1/' + route)).toBe(false)
  }
  expect(guestRequestAllowed('POST', '/api/1/users/1/policies')).toBe(false)
  expect(guestRequestAllowed('POST', '/api/1/sessions/challenge/more')).toBe(false)
  expect(guestRequestAllowed('DELETE', '/api/1/sessions')).toBe(false)
})

test('allow game result-code endpoints only for a game ID and a matching method', () => {
  const root = '/api/1/games/ee2f08c6-1661-451a-afb9-c0b625fbb22a/'
  for (const suffix of ['netcode-rehome', 'replay', 'rollback-stats']) {
    expect(guestRequestAllowed('POST', root + suffix)).toBe(true)
    expect(guestRequestAllowed('GET', root + suffix)).toBe(false)
  }
  expect(guestRequestAllowed('POST', root + 'subscribe')).toBe(false)
  expect(guestRequestAllowed('POST', '/api/1/games/unknown/replay')).toBe(false)
})

test('gateway authentication checks the existing server session', async () => {
  const next = vi.fn()
  const ctx = {
    method: 'GET',
    path: '/api/1/rallyroom-session',
    session: undefined,
  } as unknown as Koa.Context
  vi.stubEnv('RALLYROOM_PRIVATE', 'true')
  await privateAccess(ctx, next)
  expect(ctx.status).toBe(401)
  Object.assign(ctx, { session: { user: { id: 1 } } })
  await privateAccess(ctx, next)
  expect(ctx.status).toBe(204)
  expect(next).not.toHaveBeenCalled()
  vi.stubEnv('RALLYROOM_PRIVATE', 'false')
  await privateAccess(ctx, next)
  expect(next).toHaveBeenCalledOnce()
})
