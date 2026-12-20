import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import {
  privateCertificate,
  verifyAuthorityCertificate,
  verifyPrivateCertificate,
} from './rally-trust'
import { UNSPIRE_AUTHORITY_PEM } from './unspire-authority'

function issueCertificate(dir: string) {
  return new X509Certificate(
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-nodes',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:P-256',
        '-days',
        '1',
        '-subj',
        '/CN=Unspire',
        '-addext',
        'subjectAltName=IP:192.0.2.5',
        '-addext',
        'basicConstraints=critical,CA:FALSE',
        '-keyout',
        path.join(dir, 'key.pem'),
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    ),
  )
}

test('private servers require the exact IP, current dates and pinned certificate', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rr-cert-'))
  try {
    const issue = () => issueCertificate(dir)
    const pin = issue()
    expect(verifyPrivateCertificate('192.0.2.5', pin, pin.toString())).toBe(true)
    expect(verifyPrivateCertificate('192.0.2.5', pin, issue().toString())).toBe(false)
    expect(verifyPrivateCertificate('192.0.2.6', pin, pin.toString())).toBe(false)
    expect(
      verifyPrivateCertificate('192.0.2.5', pin, pin.toString(), Date.parse(pin.validTo)),
    ).toBe(false)
    expect(verifyPrivateCertificate('192.0.2.5', pin, 'bad data')).toBe(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('pinned certificates are read from .unspire before .rallyroom', async () => {
  const home = mkdtempSync(path.join(tmpdir(), 'rr-home-'))
  try {
    const place = (folder: string, cert: X509Certificate) => {
      mkdirSync(path.join(home, folder), { recursive: true })
      writeFileSync(path.join(home, folder, '192.0.2.5.der'), cert.raw)
    }
    expect(await privateCertificate('192.0.2.5', home)).toBeUndefined()

    const legacy = issueCertificate(home)
    place('.rallyroom', legacy)
    expect((await privateCertificate('192.0.2.5', home))?.raw.equals(legacy.raw)).toBe(true)

    const current = issueCertificate(home)
    place('.unspire', current)
    expect((await privateCertificate('192.0.2.5', home))?.raw.equals(current.raw)).toBe(true)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

/** An authority other than Unspire's, and a server certificate it signed for 192.0.2.5. */
function issueOtherAuthority(dir: string) {
  const file = (name: string) => path.join(dir, name)
  const run = (args: string[]) => execFileSync('openssl', args, { stdio: 'ignore' })
  const newKey = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes']
  run([
    'req',
    '-x509',
    ...newKey,
    '-days',
    '1',
    '-subj',
    '/CN=Other authority',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
    '-addext',
    'keyUsage=critical,keyCertSign',
    '-keyout',
    file('ca.key'),
    '-out',
    file('ca.pem'),
  ])
  run([
    'req',
    '-new',
    ...newKey,
    '-subj',
    '/CN=Server',
    '-keyout',
    file('leaf.key'),
    '-out',
    file('leaf.csr'),
  ])
  writeFileSync(
    file('leaf.ext'),
    'basicConstraints=critical,CA:FALSE\nsubjectAltName=IP:192.0.2.5\n',
  )
  run([
    'x509',
    '-req',
    '-in',
    file('leaf.csr'),
    '-CA',
    file('ca.pem'),
    '-CAkey',
    file('ca.key'),
    '-set_serial',
    '1',
    '-days',
    '1',
    '-extfile',
    file('leaf.ext'),
    '-out',
    file('leaf.pem'),
  ])
  return {
    authority: new X509Certificate(readFileSync(file('ca.pem'))),
    server: readFileSync(file('leaf.pem'), 'utf8'),
  }
}

test('the Unspire authority vouches for a server it signed, only at its address and dates', () => {
  // Signed by the real authority for a documentation address, in the profile authority.mjs issues.
  const sample = readFileSync(
    new URL('./testdata/unspire-sample-server.pem', import.meta.url),
    'utf8',
  )
  const leaf = new X509Certificate(sample)
  const during = Date.parse(leaf.validFrom) + 60_000
  expect(verifyAuthorityCertificate('192.0.2.5', sample, during)).toBe(true)
  expect(verifyAuthorityCertificate('192.0.2.6', sample, during)).toBe(false)
  expect(verifyAuthorityCertificate('192.0.2.5', sample, Date.parse(leaf.validFrom) - 60_000)).toBe(
    false,
  )
  expect(verifyAuthorityCertificate('192.0.2.5', sample, Date.parse(leaf.validTo))).toBe(false)
  expect(verifyAuthorityCertificate('192.0.2.5', 'bad data', during)).toBe(false)
  // The authority's own certificate is no server's.
  expect(verifyAuthorityCertificate('192.0.2.5', UNSPIRE_AUTHORITY_PEM, during)).toBe(false)
  expect(new X509Certificate(UNSPIRE_AUTHORITY_PEM).ca).toBe(true)
})

test('certificates other authorities signed, or self-signed ones, are not the Unspire authority', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rr-authority-'))
  try {
    const other = issueOtherAuthority(dir)
    expect(verifyAuthorityCertificate('192.0.2.5', other.server)).toBe(false)
    // The same certificate checks out against the authority that did sign it.
    expect(verifyAuthorityCertificate('192.0.2.5', other.server, Date.now(), other.authority)).toBe(
      true,
    )
    expect(verifyAuthorityCertificate('192.0.2.5', issueCertificate(dir).toString())).toBe(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
