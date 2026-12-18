import { X509Certificate } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import { homedir } from 'node:os'
import path from 'node:path'

/** An operator can distribute a public, self-signed server certificate privately. No key or
 * certificate ever comes from a network response. The pin is scoped to this app and this IP. */
export async function privateCertificate(host: string) {
  if (!isIPv4(host)) throw new Error('Expected an IPv4 address')
  try {
    return new X509Certificate(await readFile(path.join(homedir(), '.rallyroom', host + '.der')))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw err
  }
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
