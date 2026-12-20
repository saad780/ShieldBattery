// Unspire releases for the in-app updater. The app installs an update only when its manifest carries
// a signature from the release key whose public half ships in the app (app/unspire-release-key.ts),
// whichever server it came from. Keep the release key on the operator's machine and out of Git.
//
//   node deployment/unspire/release.mjs create-key <key dir>
//   node deployment/unspire/release.mjs publish <key dir> <updates dir> <installer> [--required]
//
// `publish` copies Unspire-setup-<version>.exe into the updates directory the gateway serves at
// /updates/, then writes update.json: the signed manifest players' apps check. --required makes the
// update one the app asks for without a "Later" choice. The previous installer is kept, older ones
// removed.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
} from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, join } from 'node:path'

const [command, keyArg, ...rest] = process.argv.slice(2)
const INSTALLER = /^Unspire-setup-(\d+\.\d+\.\d+)\.exe$/

/** `path` made if missing, refused if it is inside the checkout. */
function outsideCheckout(path, mode) {
  if (!path) throw Error('Supply a directory outside the checkout')
  mkdirSync(path, { recursive: true, mode })
  const real = realpathSync(path)
  if (real === process.cwd() || real.startsWith(process.cwd() + '/'))
    throw Error('Keep release keys and updates outside the checkout')
  return real
}

if (command === 'create-key') {
  const dir = outsideCheckout(keyArg, 0o700)
  const keyFile = join(dir, 'release.key')
  if (existsSync(keyFile)) throw Error('A release key already exists there')
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
  const pub = publicKey.export({ type: 'spki', format: 'pem' })
  writeFileSync(join(dir, 'release.pub.pem'), pub, { mode: 0o644 })
  console.log('Put this public key in app/unspire-release-key.ts:')
  console.log(String(pub).trim())
} else if (command === 'publish') {
  const required = rest.includes('--required')
  const [updatesArg, installerArg] = rest.filter(a => a !== '--required')
  const file = basename(installerArg ?? '')
  const version = INSTALLER.exec(file)?.[1]
  if (!version)
    throw Error('Usage: publish <key dir> <updates dir> <Unspire-setup-x.y.z.exe> [--required]')
  const privateKey = createPrivateKey(readFileSync(join(realpathSync(keyArg), 'release.key')))
  const publicKey = createPublicKey(privateKey)
  // The gateway's nginx reads these as another user: the files are public, unlike the key.
  const updates = outsideCheckout(updatesArg, 0o755)
  chmodSync(updates, 0o755)

  const installer = readFileSync(installerArg)
  const manifest = JSON.stringify({
    product: 'Unspire',
    version,
    file,
    size: installer.length,
    sha512: createHash('sha512').update(installer).digest('base64'),
    required,
    published: new Date().toISOString(),
  })
  const signature = sign(null, Buffer.from(manifest), privateKey).toString('base64')
  if (!verify(null, Buffer.from(manifest), publicKey, Buffer.from(signature, 'base64')))
    throw Error('The signature does not verify')

  // The installer goes in first, so update.json never names a file that isn't there yet.
  const partial = join(updates, file + '.partial')
  copyFileSync(installerArg, partial)
  chmodSync(partial, 0o644)
  if (statSync(partial).size !== installer.length) throw Error('The installer copy is incomplete')
  renameSync(partial, join(updates, file))
  const next = join(updates, 'update.json.next')
  writeFileSync(next, JSON.stringify({ manifest, signature }) + '\n', { mode: 0o644 })
  chmodSync(next, 0o644)
  renameSync(next, join(updates, 'update.json'))

  const byVersion = (a, b) => {
    const parts = name => INSTALLER.exec(name)[1].split('.').map(Number)
    const [x, y] = [parts(a), parts(b)]
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
  }
  const installers = readdirSync(updates)
    .filter(name => INSTALLER.test(name))
    .sort(byVersion)
  const keep = new Set([file, installers.filter(name => name !== file).at(-1)])
  for (const name of installers) {
    if (!keep.has(name)) rmSync(join(updates, name))
  }
  console.log(
    `Published Unspire ${version}${required ? ' (required)' : ''}: ${installer.length} bytes, ` +
      `kept ${[...keep].filter(Boolean).join(', ')}`,
  )
} else {
  throw Error(
    'Usage: release.mjs create-key <key dir> | publish <key dir> <updates dir> <installer> [--required]',
  )
}
