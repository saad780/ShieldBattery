// The Unspire authority: one key that signs Unspire servers' HTTPS certificates, so players trust any
// server it signed without placing a certificate file first. Only the authority's public certificate
// ships in the app (app/unspire-authority.ts). Keep the authority key on the operator's machine and
// out of Git: anyone holding it can sign a server certificate every player trusts.
//
//   node deployment/unspire/authority.mjs create <authority dir>
//   node deployment/unspire/authority.mjs issue <authority dir> <output dir> <IPv4>...
//
// `issue` writes key.pem and cert.pem (the server certificate followed by the authority's) for the
// gateway, valid for the given addresses for SERVER_DAYS.
import { execFileSync } from 'node:child_process'
import { randomBytes, X509Certificate } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { isIPv4 } from 'node:net'
import { join } from 'node:path'

const AUTHORITY_DAYS = '7305'
const SERVER_DAYS = '730'

process.umask(0o077)
const [command, authorityArg, ...rest] = process.argv.slice(2)

/** `path` made if missing, refused if it is inside the checkout. */
function privateDir(path) {
  if (!path) throw Error('Supply a directory outside the checkout')
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const real = realpathSync(path)
  if (real === process.cwd() || real.startsWith(process.cwd() + '/'))
    throw Error('Keep keys outside the checkout')
  return real
}

function openssl(args) {
  execFileSync('openssl', args, { stdio: ['ignore', 'ignore', 'inherit'] })
}

if (command === 'create') {
  const dir = privateDir(authorityArg)
  const key = join(dir, 'authority.key')
  const cert = join(dir, 'authority.pem')
  if (existsSync(key) || existsSync(cert)) throw Error('An authority already exists there')
  const config = join(dir, 'authority.cnf')
  writeFileSync(
    config,
    [
      '[req]',
      'distinguished_name=dn',
      'x509_extensions=ca',
      'prompt=no',
      '[dn]',
      'O=Unspire',
      'CN=Unspire Authority',
      '[ca]',
      'basicConstraints=critical,CA:TRUE,pathlen:0',
      'keyUsage=critical,keyCertSign,cRLSign',
      'subjectKeyIdentifier=hash',
      '',
    ].join('\n'),
  )
  try {
    openssl([
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:P-256',
      '-nodes',
      '-sha256',
      '-days',
      AUTHORITY_DAYS,
      '-config',
      config,
      '-keyout',
      key,
      '-out',
      cert,
    ])
  } finally {
    rmSync(config, { force: true })
  }
  const authority = new X509Certificate(readFileSync(cert))
  console.log('Put this certificate in app/unspire-authority.ts:')
  console.log(authority.toString().trim())
  console.log('SHA-256 ' + authority.fingerprint256 + ', valid until ' + authority.validTo)
} else if (command === 'issue') {
  const [outArg, ...addresses] = rest
  if (!addresses.length || !addresses.every(a => isIPv4(a)))
    throw Error('Usage: issue <authority dir> <output dir> <IPv4>...')
  const dir = realpathSync(authorityArg)
  const authorityCert = join(dir, 'authority.pem')
  const authorityKey = join(dir, 'authority.key')
  const out = privateDir(outArg)
  const config = join(out, 'server.cnf')
  const request = join(out, 'server.csr')
  const key = join(out, 'key.pem.new')
  const leaf = join(out, 'leaf.pem.new')
  writeFileSync(
    config,
    [
      'basicConstraints=critical,CA:FALSE',
      'keyUsage=critical,digitalSignature',
      'extendedKeyUsage=serverAuth',
      'subjectAltName=' + addresses.map(a => 'IP:' + a).join(','),
      'subjectKeyIdentifier=hash',
      'authorityKeyIdentifier=keyid',
      '',
    ].join('\n'),
  )
  try {
    openssl([
      'req',
      '-new',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:P-256',
      '-nodes',
      '-subj',
      '/O=Unspire/CN=Unspire server',
      '-keyout',
      key,
      '-out',
      request,
    ])
    openssl([
      'x509',
      '-req',
      '-in',
      request,
      '-CA',
      authorityCert,
      '-CAkey',
      authorityKey,
      // A positive 128-bit serial: the leading 1 keeps the top bit clear.
      '-set_serial',
      '0x1' + randomBytes(15).toString('hex'),
      '-sha256',
      '-days',
      SERVER_DAYS,
      '-extfile',
      config,
      '-out',
      leaf,
    ])
    const authority = new X509Certificate(readFileSync(authorityCert))
    const issued = new X509Certificate(readFileSync(leaf))
    if (
      !issued.checkIssued(authority) ||
      !issued.verify(authority.publicKey) ||
      issued.ca ||
      addresses.some(a => issued.checkIP(a) !== a)
    ) {
      throw Error('The issued certificate does not check out')
    }
    writeFileSync(join(out, 'cert.pem.new'), issued.toString() + authority.toString())
    renameSync(key, join(out, 'key.pem'))
    renameSync(join(out, 'cert.pem.new'), join(out, 'cert.pem'))
    console.log('Issued for ' + addresses.join(', ') + ', valid until ' + issued.validTo)
    console.log('SHA-256 ' + issued.fingerprint256)
  } finally {
    for (const file of [config, request, key, leaf]) rmSync(file, { force: true })
  }
} else {
  throw Error(
    'Usage: authority.mjs create <authority dir> | issue <authority dir> <output dir> <IPv4>...',
  )
}
