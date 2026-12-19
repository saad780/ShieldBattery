import { isIPv4 } from 'node:net'
/** Accept only an address. Never interpret pasted credentials, hostnames, paths or URLs. */
export function serverOrigin(input: string) {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3})(?::([1-9]\d{0,4}))?$/.exec(input.trim())
  if (!match || !isIPv4(match[1]) || Number(match[2] ?? 443) > 65535) return undefined
  return new URL('https://' + match[0]).origin
}

/** Mirror an explicit local launcher rule for this one server. The HTTPS origin and pin
 * stay the same. Never forward wildcard mappings, hostnames or rules from game data. */
export function privateGameRoute(origin: string | undefined, rules: string) {
  if (!origin) return undefined
  for (const rule of rules.split(',')) {
    const match = /^MAP\s+([\d.]+:\d+)\s+([\d.]+):(\d+)$/i.exec(rule.trim())
    if (!match || serverOrigin(match[1]) !== origin) continue
    const [, source, host, port] = match
    if (
      source.endsWith(':' + port) &&
      isIPv4(host) &&
      /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
    ) {
      return host
    }
  }
  return undefined
}
