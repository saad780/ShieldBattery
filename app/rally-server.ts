import { isIPv4 } from 'node:net'
/** Accept only an address. Never interpret pasted credentials, hostnames, paths or URLs. */
export function serverOrigin(input: string) {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3})(?::([1-9]\d{0,4}))?$/.exec(input.trim())
  if (!match || !isIPv4(match[1]) || Number(match[2] ?? 443) > 65535) return undefined
  return new URL('https://' + match[0]).origin
}
