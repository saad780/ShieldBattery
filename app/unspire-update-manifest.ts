import { createPublicKey, KeyObject, verify } from 'node:crypto'
import { UNSPIRE_RELEASE_KEY_PEM } from './unspire-release-key'

const RELEASE_KEY = createPublicKey(UNSPIRE_RELEASE_KEY_PEM)

/** An Unspire release, as the signed manifest in a server's /updates/update.json describes it. */
export interface UpdateManifest {
  version: string
  /** The installer's file name in /updates/. */
  file: string
  size: number
  /** base64 SHA-512 of the installer. */
  sha512: string
  /** Whether the app asks for this update without offering to put it off. */
  required: boolean
}

const VERSION = /^\d+\.\d+\.\d+$/

/**
 * The release `body` (the text of update.json) describes, or `undefined` unless its manifest is
 * signed by the release key (`key`, the built-in one unless a test gives another) and well formed.
 */
export function readUpdateManifest(body: string, key: KeyObject = RELEASE_KEY) {
  try {
    const outer = JSON.parse(body)
    if (typeof outer?.manifest !== 'string' || typeof outer?.signature !== 'string') {
      return undefined
    }
    const signed = verify(
      null,
      Buffer.from(outer.manifest),
      key,
      Buffer.from(outer.signature, 'base64'),
    )
    if (!signed) return undefined
    const m = JSON.parse(outer.manifest)
    if (
      m?.product !== 'Unspire' ||
      typeof m.version !== 'string' ||
      !VERSION.test(m.version) ||
      m.file !== `Unspire-setup-${m.version}.exe` ||
      !Number.isSafeInteger(m.size) ||
      m.size <= 0 ||
      typeof m.sha512 !== 'string' ||
      Buffer.from(m.sha512, 'base64').length !== 64 ||
      typeof m.required !== 'boolean'
    ) {
      return undefined
    }
    const manifest: UpdateManifest = {
      version: m.version,
      file: m.file,
      size: m.size,
      sha512: m.sha512,
      required: m.required,
    }
    return manifest
  } catch {
    return undefined
  }
}

/** Whether `candidate` is a later version than `current`, both `major.minor.patch`. */
export function isNewerVersion(candidate: string, current: string) {
  const parts = (v: string) => (VERSION.test(v) ? v.split('.').map(Number) : undefined)
  const [a, b] = [parts(candidate), parts(current.split('-')[0])]
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i]
  }
  return false
}
