// Mint one self-signed end-entity certificate for the advertised address. The .der file is public.
// Keep the private key and the instance directory on the server.
import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { join } from 'node:path'

process.umask(0o077)
const root = realpathSync(process.argv[2])
if (root === process.cwd() || root.startsWith(process.cwd() + '/'))
  throw Error('Use a private instance outside the checkout')
const config = readFileSync(join(root, 'private.env'), 'utf8')
const address = process.argv[3] ?? /^RR_ADDRESS=(.+)$/m.exec(config)?.[1]
if (!isIPv4(address) || !config.includes('RR_ROOT=' + root + '\n'))
  throw Error('Invalid instance or address')
const key = join(root, 'tls/key.pem')
const cert = join(root, 'tls/cert.pem')
execFileSync('openssl', [
  'req',
  '-x509',
  '-newkey',
  'ec',
  '-pkeyopt',
  'ec_paramgen_curve:P-256',
  '-nodes',
  '-days',
  '180',
  '-subj',
  '/CN=RallyRoom',
  '-addext',
  'subjectAltName=IP:' + address,
  '-addext',
  'basicConstraints=critical,CA:FALSE',
  '-addext',
  'extendedKeyUsage=serverAuth',
  '-addext',
  'keyUsage=critical,digitalSignature',
  '-keyout',
  key + '.new',
  '-out',
  cert + '.new',
])
const leaf = new X509Certificate(readFileSync(cert + '.new'))
writeFileSync(join(root, address + '.der'), leaf.raw)
renameSync(key + '.new', key)
renameSync(cert + '.new', cert)
const regions = JSON.parse(readFileSync(join(root, 'regions.json'), 'utf8'))
regions.regions[0].beacon = address + ':14900'
regions.regions[0].fallback = address + ':443'
writeFileSync(join(root, 'regions.json'), JSON.stringify(regions))
writeFileSync(
  join(root, 'private.env'),
  config.replace(/^RR_ADDRESS=.+$/m, 'RR_ADDRESS=' + address),
)
console.log(
  'Share only the public .der file privately. Compare its SHA-256 fingerprint before installation.',
)
console.log(leaf.fingerprint256)
