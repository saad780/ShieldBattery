import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [directory, bind, advertised = bind] = process.argv.slice(2)
if (!directory || !isIPv4(bind) || !isIPv4(advertised))
  throw Error('Expected private directory, bind IPv4 and optional public IPv4')
const root = resolve(directory)
if (root === process.cwd() || root.startsWith(process.cwd() + '/'))
  throw Error('Keep server keys outside the checkout')
mkdirSync(root, { mode: 0o700, recursive: true })
process.umask(0o077)
const hex = () => randomBytes(32).toString('hex')
function keys() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const pub = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)
  const seed = privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32)
  const pkcs = Buffer.concat([
    Buffer.from('3053020101300506032b657004220420', 'hex'),
    seed,
    Buffer.from('a123032100', 'hex'),
    pub,
  ])
  return { pub: pub.toString('hex'), seed: seed.toString('hex'), signing: pkcs.toString('base64') }
}
const app = keys(),
  tenant = keys()
const values = {
  RR_ROOT: root,
  RR_BIND: bind,
  RR_ADDRESS: advertised,
  RR_POSTGRES: hex(),
  RR_DB: hex(),
  RR_JWT: hex(),
  RR_BOOTSTRAP: hex(),
  RR_SIGNING: tenant.signing,
  RR_VERIFY: tenant.pub,
  RR_APP_KEY: app.seed,
}
writeFileSync(
  root + '/private.env',
  Object.entries(values)
    .map(([k, v]) => k + '=' + v + '\n')
    .join(''),
  { flag: 'wx' },
)
function config(name, value) {
  writeFileSync(root + '/' + name + '.json', JSON.stringify(value), { flag: 'wx' })
  chmodSync(root + '/' + name + '.json', 0o644)
}
config('tenants', {
  tenants: [
    {
      id: 'rallyroom',
      state: 'active',
      kid: 'rr1',
      ['signing_key_env']: 'RR_SIGNING',
      ['client_pubkeys']: [app.pub],
      ['notify_url']: 'http://web:5555/webhooks/netcode-v2/game-events',
      bounds: { min: 1, max: 12 },
    },
  ],
})
config('regions', {
  regions: [
    {
      id: 'home',
      ['display_name']: 'Home',
      beacon: advertised + ':14900',
      fallback: advertised + ':443',
    },
  ],
})
mkdirSync(root + '/tls', { mode: 0o700 })
// Unspire releases the gateway serves to the in-app updater (deployment/unspire/release.mjs).
mkdirSync(root + '/updates', { mode: 0o755 })
chmodSync(root + '/updates', 0o755)
execFileSync(process.execPath, [
  fileURLToPath(new URL('./private-certificate.mjs', import.meta.url)),
  root,
])
