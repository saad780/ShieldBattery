import { expect, test } from 'vitest'
import { privateGameRoute, serverOrigin } from './rally-server'
test('only direct server addresses can become account origins', () => {
  expect(serverOrigin(' 192.0.2.1:443 ')).toBe('https://192.0.2.1')
  expect(serverOrigin('192.0.2.1:8433')).toBe('https://192.0.2.1:8433')
  for (const bad of [
    'https://192.0.2.1',
    '192.0.2.1@host',
    '192.0.2.1/path',
    '001.2.3.4',
    '1.2.3.4:0',
    '1.2.3.4:65536',
    '1.2.3.256',
    '',
  ]) {
    expect(serverOrigin(bad)).toBeUndefined()
  }
})

test('only an exact launcher mapping to the same port on the LAN reaches the game', () => {
  const origin = 'https://192.0.2.1:5555'
  const rule = 'MAP 192.0.2.1:5555 192.168.1.5:5555'
  expect(privateGameRoute(origin, rule)).toBe('192.168.1.5')
  expect(privateGameRoute(origin, 'EXCLUDE localhost, ' + rule)).toBe('192.168.1.5')
  for (const other of ['*', '192.0.2.2:5555', '192.0.2.1:443', '192.0.2.1']) {
    expect(privateGameRoute(origin, rule.replace('192.0.2.1:5555', other))).toBeUndefined()
  }
  for (const dest of ['localhost:5555', '10.1.1.1:443', '192.0.2.2:5555', '169.254.1.1:5555']) {
    expect(privateGameRoute(origin, rule.replace('192.168.1.5:5555', dest))).toBeUndefined()
  }
})
