// Change the advertised IP or renew the certificate without replacing database or relay keys.
// Run from the checkout root. A certificate for a different IP must never be installed.
import { execFileSync } from 'node:child_process'
import { createPrivateKey, X509Certificate } from 'node:crypto'
import { chmodSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { join } from 'node:path'
const [directory, address, chainFile, keyFile] = process.argv.slice(2)
if (!directory || !isIPv4(address) || !chainFile || !keyFile) {
  throw Error('Expected instance directory, public IPv4, certificate chain and key')
}
process.umask(0o077)
const root = realpathSync(directory)
if (root === process.cwd() || root.startsWith(process.cwd() + '/'))
  throw Error('Use a private directory outside the checkout')
const config = readFileSync(join(root, 'private.env'), 'utf8')
const regions = JSON.parse(readFileSync(join(root, 'regions.json'), 'utf8'))
if (
  !config.includes('RR_ROOT=' + root + '\n') ||
  !/^RR_ADDRESS=.+$/m.test(config) ||
  regions.regions.length !== 1
) {
  throw Error('Unexpected instance configuration')
}
const chain = readFileSync(chainFile)
const key = readFileSync(keyFile)
const leaf = new X509Certificate(chain)
if (leaf.checkIP(address) !== address || !leaf.checkPrivateKey(createPrivateKey(key))) {
  throw Error('Certificate, key and server address must match')
}
execFileSync(
  'openssl',
  ['verify', '-purpose', 'sslserver', '-verify_ip', address, '-untrusted', chainFile, chainFile],
  { stdio: 'pipe' },
)
const region = regions.regions[0]
region.beacon = address + ':14900'
region.fallback = address + ':443'
function install(name, data, mode = 0o600) {
  const target = join(root, name)
  const tmp = target + '.new-' + process.pid
  writeFileSync(tmp, data, { flag: 'wx' })
  chmodSync(tmp, mode)
  renameSync(tmp, target)
}
install('tls/key.pem', key)
install('tls/cert.pem', chain)
install('regions.json', JSON.stringify(regions), 0o644)
install('private.env', config.replace(/^RR_ADDRESS=.+$/m, 'RR_ADDRESS=' + address))
console.log(
  'Validated and installed the server address and certificate. Recreate services during a break between games.',
)
