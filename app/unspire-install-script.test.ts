import { expect, test } from 'vitest'
import { installScript } from './unspire-install-script'

test('the install script installs silently, then starts Unspire again with its options', () => {
  const script = installScript(
    'C:\\Users\\A B\\Temp\\unspire-update\\Unspire-setup-12.9.1.exe',
    'C:\\Users\\A B\\AppData\\Local\\Programs\\Unspire\\Unspire.exe',
    ['--host-resolver-rules=MAP 192.0.2.5:15443 10.0.0.2:15443', '--unspire-updated', '100%'],
  )
  expect(script.split('\r\n')).toEqual([
    '@echo off',
    'start "" /wait "C:\\Users\\A B\\Temp\\unspire-update\\Unspire-setup-12.9.1.exe" --updated /S',
    'start "" "C:\\Users\\A B\\AppData\\Local\\Programs\\Unspire\\Unspire.exe" ' +
      '"--host-resolver-rules=MAP 192.0.2.5:15443 10.0.0.2:15443" "100%%" "--unspire-updated"',
    '',
  ])
})

test('an option holding a quote is left out rather than breaking the script', () => {
  const script = installScript('C:\\setup.exe', 'C:\\Unspire.exe', ['--a="b"', '--c'])
  expect(script).toContain('start "" "C:\\Unspire.exe" "--c" "--unspire-updated"')
})
