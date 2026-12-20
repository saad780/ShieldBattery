import { X509Certificate } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import { homedir } from 'node:os'
import path from 'node:path'
import { UNSPIRE_AUTHORITY_PEM } from './unspire-authority'

const UNSPIRE_AUTHORITY = new X509Certificate(UNSPIRE_AUTHORITY_PEM)

/**
 * Folders in the user's home directory that hold pinned server certificates, in lookup order.
 * `.rallyroom` is the folder builds released under the RallyRoom name read, so certificates players
 * already placed there keep working.
 */
const CERTIFICATE_FOLDERS = ['.unspire', '.rallyroom']

/** An operator can distribute a public, self-signed server certificate privately. No key or
 * certificate ever comes from a network response. The pin is scoped to this app and this IP. */
export async function privateCertificate(host: string, home = homedir()) {
  if (!isIPv4(host)) throw new Error('Expected an IPv4 address')
  for (const folder of CERTIFICATE_FOLDERS) {
    try {
      return new X509Certificate(await readFile(path.join(home, folder, host + '.der')))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
  }
  return undefined
}

export function verifyPrivateCertificate(
  host: string,
  pin: X509Certificate,
  presented: string,
  now = Date.now(),
) {
  try {
    const actual = new X509Certificate(presented)
    return (
      actual.raw.equals(pin.raw) &&
      !actual.ca &&
      actual.checkIP(host) === host &&
      Date.parse(actual.validFrom) <= now &&
      now < Date.parse(actual.validTo) &&
      actual.verify(actual.publicKey)
    )
  } catch {
    return false
  }
}

/**
 * Whether `presented` is a server certificate for `host` that `authority` (the Unspire authority,
 * unless a test gives another) signed, with both inside their validity periods at `now`. A
 * certificate the authority signed is trusted for any server without a file placed for it.
 */
export function verifyAuthorityCertificate(
  host: string,
  presented: string,
  now = Date.now(),
  authority = UNSPIRE_AUTHORITY,
) {
  const current = (cert: X509Certificate) =>
    Date.parse(cert.validFrom) <= now && now < Date.parse(cert.validTo)
  try {
    const actual = new X509Certificate(presented)
    return (
      authority.ca &&
      current(authority) &&
      !actual.ca &&
      actual.checkIP(host) === host &&
      current(actual) &&
      actual.checkIssued(authority) &&
      actual.verify(authority.publicKey)
    )
  } catch {
    return false
  }
}
