import Koa from 'koa'
import { mkdtemp, rm } from 'node:fs/promises'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, expect, test, vi } from 'vitest'
import LocalFsStore from './local-filesystem'

afterEach(() => vi.unstubAllEnvs())
test('private replays require an unexpired signature for the exact file', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'rallyroom-files-'))
  const store = new LocalFsStore({ path: root })
  const app = new Koa()
  store.addMiddleware(app)
  const server = app.listen(0, '127.0.0.1')
  try {
    await store.write('replays/game.rep', Readable.from('recording'))
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Expected local TCP port')
    vi.stubEnv('RALLYROOM_PRIVATE', 'true')
    vi.stubEnv('SB_CANONICAL_HOST', 'http://127.0.0.1:' + address.port)
    vi.stubEnv('SB_JWT_SECRET', 'test-only')
    const status = (url: string) =>
      new Promise<number | undefined>((resolve, reject) => {
        get(url, res => {
          res.resume()
          resolve(res.statusCode)
        }).on('error', reject)
      })
    await store.write('maps/map.scx', Readable.from('map'))
    await store.write('map_images/map.jpg', Readable.from('thumbnail'))
    const download = await store.signedUrl('maps/map.scx')
    expect(await status(download)).toBe(200)
    expect(await status(store.url('maps/map.scx'))).toBe(403)
    expect(await status(store.url('map_images/map.jpg'))).toBe(200)
    expect(await status(download.replace('maps/map.scx', 'replays/game.rep'))).toBe(403)
    expect(await status(download + '&signature=extra')).toBe(403)
    const link = await store.signedUrl('replays/game.rep')
    expect(await status(link)).toBe(200)
    expect(await status(link.replace('game.rep', 'other.rep'))).toBe(403)
    expect(await status(store.url('replays/game.rep'))).toBe(403)
    expect(await status(await store.signedUrl('replays/game.rep', { expires: -1 }))).toBe(403)
  } finally {
    server.close()
    await rm(root, { recursive: true, force: true })
  }
})
