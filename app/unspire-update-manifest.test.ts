import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, generateKeyPairSync, KeyObject, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { isNewerVersion, readUpdateManifest } from './unspire-update-manifest'

const sha512 = createHash('sha512').update('installer').digest('base64')
const release = {
  product: 'Unspire',
  version: '12.9.1',
  file: 'Unspire-setup-12.9.1.exe',
  size: 1234,
  sha512,
  required: false,
  published: '2026-12-20T00:00:00.000Z',
}

function signed(manifest: object, key: KeyObject, tamper?: (text: string) => string) {
  const text = JSON.stringify(manifest)
  const signature = sign(null, Buffer.from(text), key).toString('base64')
  return JSON.stringify({ manifest: tamper ? tamper(text) : text, signature })
}

test('a manifest the release key signed describes its release', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  expect(readUpdateManifest(signed(release, privateKey), publicKey)).toEqual({
    version: '12.9.1',
    file: 'Unspire-setup-12.9.1.exe',
    size: 1234,
    sha512,
    required: false,
  })
})

test('a manifest another key signed, or one changed after signing, is refused', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const other = generateKeyPairSync('ed25519')
  expect(readUpdateManifest(signed(release, other.privateKey), publicKey)).toBeUndefined()
  expect(
    readUpdateManifest(
      signed(release, privateKey, text => text.replace('12.9.1', '12.9.2')),
      publicKey,
    ),
  ).toBeUndefined()
  // The built-in key is not a test key.
  expect(readUpdateManifest(signed(release, privateKey))).toBeUndefined()
  expect(readUpdateManifest('not json', publicKey)).toBeUndefined()
  expect(readUpdateManifest('{}', publicKey)).toBeUndefined()
})

test('a signed manifest that is malformed is refused', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  for (const change of [
    { file: '../Unspire-setup-12.9.1.exe' },
    { file: 'Unspire-setup-12.9.0.exe' },
    { version: '12.9' },
    { sha512: 'short' },
    { size: -1 },
    { required: 'yes' },
    { product: 'Other' },
  ]) {
    expect(readUpdateManifest(signed({ ...release, ...change }, privateKey), publicKey)).toBe(
      undefined,
    )
  }
})

test('versions compare by major, minor and patch', () => {
  expect(isNewerVersion('12.9.0', '12.8.0')).toBe(true)
  expect(isNewerVersion('12.10.0', '12.9.9')).toBe(true)
  expect(isNewerVersion('13.0.0', '12.99.99')).toBe(true)
  expect(isNewerVersion('12.9.0', '12.9.0')).toBe(false)
  expect(isNewerVersion('12.8.9', '12.9.0')).toBe(false)
  expect(isNewerVersion('12.9.1', '12.9.0-test')).toBe(true)
  expect(isNewerVersion('bad', '12.9.0')).toBe(false)
})

test('release.mjs publishes a manifest the app reads', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'unspire-release-'))
  try {
    const script = fileURLToPath(new URL('../deployment/unspire/release.mjs', import.meta.url))
    const run = (args: string[]) =>
      execFileSync('node', [script, ...args], { cwd: path.dirname(script), stdio: 'pipe' })
    run(['create-key', path.join(dir, 'key')])
    const installer = path.join(dir, 'Unspire-setup-12.9.1.exe')
    writeFileSync(installer, 'installer')
    run(['publish', path.join(dir, 'key'), path.join(dir, 'updates'), installer, '--required'])
    const key = createPublicKey(readFileSync(path.join(dir, 'key', 'release.pub.pem')))
    const manifest = readUpdateManifest(
      readFileSync(path.join(dir, 'updates', 'update.json'), 'utf8'),
      key,
    )
    expect(manifest).toEqual({
      version: '12.9.1',
      file: 'Unspire-setup-12.9.1.exe',
      size: 'installer'.length,
      sha512,
      required: true,
    })
    expect(readFileSync(path.join(dir, 'updates', manifest!.file), 'utf8')).toBe('installer')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
