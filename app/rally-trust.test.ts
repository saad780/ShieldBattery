import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { verifyPrivateCertificate } from './rally-trust'

test('private servers require the exact IP, current dates and pinned certificate', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rr-cert-'))
  try {
    const issue = () =>
      new X509Certificate(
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
            '/CN=RallyRoom',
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
