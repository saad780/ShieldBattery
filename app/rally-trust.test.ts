import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { privateCertificate, verifyPrivateCertificate } from './rally-trust'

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
