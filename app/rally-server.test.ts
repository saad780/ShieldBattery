import { expect, test } from 'vitest'
import { serverOrigin } from './rally-server'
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
