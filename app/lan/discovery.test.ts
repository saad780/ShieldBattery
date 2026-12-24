import { expect, test } from 'vitest'
import type { MapStore } from '../game/map-store'
import { adapter, onLink, pruneRooms, readAdvert, validName } from './discovery'
import { validLaunch, validSeats } from './game'
import { mapHash, prepareMap } from './map'

const net = adapter('192.168.3.66', '255.255.255.192')!
const room = {
  magic: 'unspire-lan/1',
  id: 'f'.repeat(32),
  name: 'Host',
  map: 'Destination',
  used: 1,
  capacity: 2,
  version: '12.10.0',
  port: 55211,
  cert: 'a'.repeat(500),
}
const decode = (data: object, ip = '192.168.3.65') =>
  readAdvert(Buffer.from(JSON.stringify(data)), ip, [net], 1000)

test('only directly connected private addresses can advertise or accept guests', () => {
  expect(net.broadcast).toBe('192.168.3.127')
  for (const ip of [
    '192.168.3.64',
    '192.168.3.127',
    '192.168.3.128',
    '192.168.4.68',
    '127.0.0.1',
    '10.2.1.3',
    'example.com',
    '203.0.113.9',
  ]) {
    expect(onLink(net, ip)).toBe(false)
    expect(decode(room, ip)).toBeUndefined()
  }
  expect(adapter('203.0.113.12', '255.255.255.0')).toBeUndefined()
  const found = decode({ ...room, address: '203.0.113.1', local: '127.0.0.1', seen: Infinity })!
  expect(found).toMatchObject({ address: '192.168.3.65', local: net.address, seen: 1000 })
  const rooms = new Map([[found.id, found]])
  expect(pruneRooms(rooms, 4000)).toBe(false)
  expect(pruneRooms(rooms, 4500)).toBe(true)
  expect(rooms.size).toBe(0)
})

test('malformed, oversized and incompatible broadcasts are ignored', () => {
  for (const override of [
    { id: '../x' },
    { magic: 'other' },
    { capacity: 9 },
    { used: 3 },
    { port: 443 },
    { port: 65536 },
    { map: 'x'.repeat(1000) },
    { cert: 'oops' },
    { name: '\n' },
    { version: '../' },
  ]) {
    expect(decode({ ...room, ...override })).toBeUndefined()
  }
  expect(readAdvert(Buffer.from('{'), net.address, [net], 1)).toBeUndefined()
  expect(validName('Team-1 Alpha')).toBe(true)
  expect(validName('a'.repeat(16))).toBe(false)
})

test('neither a mismatched map nor an unsupported format reaches the worker or disk', async () => {
  const bytes = Buffer.from('test map')
  const hash = mapHash(bytes, 'scx')
  expect(hash).not.toBe(mapHash(bytes, 'scm'))
  const store = {} as MapStore
  await expect(prepareMap(store, bytes, 'scm', hash)).rejects.toThrow('verification')
  await expect(prepareMap(store, Buffer.alloc(0), 'scm')).rejects.toThrow('Invalid map')
})

test('a launch needs unique loaded seats, a valid game ID, credentials and a game port', () => {
  const a = { name: 'one', race: 'r', loaded: true, ready: true }
  const b = { ...a, name: 'two' }
  expect(validSeats([a, b], 2)).toBe(true)
  for (const seat of [{ name: 'ONE' }, { loaded: false }, { race: 'bot' }, { ready: 1 }]) {
    expect(validSeats([a, { ...b, ...seat }], 2)).toBe(false)
  }
  const start = {
    gameId: 'ed00d010-6235-4957-9e9b-fcca62b64f07',
    seed: 45,
    port: 54321,
    cert: room.cert,
    token: 'c'.repeat(200),
  }
  expect(validLaunch(start)).toBe(true)
  for (const bad of [
    { gameId: '../a' },
    { port: 22 },
    { seed: -1 },
    { cert: 'invalid' },
    { token: '' },
  ]) {
    expect(validLaunch({ ...start, ...bad })).toBe(false)
  }
})
