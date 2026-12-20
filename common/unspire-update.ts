/**
 * Where an Unspire update stands, as the app's updater tells the renderer:
 *
 * - `none`: this is the latest release the server offers (or there's no update to offer).
 * - `available`: a later, signed release can be installed.
 * - `downloading`: the release is being downloaded (and checked against its signed manifest).
 * - `installing`: the installer is about to run; Unspire closes and starts again on the new version.
 * - `error`: downloading or starting the installer failed; installing can be tried again.
 */
export type UnspireUpdatePhase = 'none' | 'available' | 'downloading' | 'installing' | 'error'

export interface UnspireUpdateProgress {
  bytesTransferred: number
  totalBytes: number
  bytesPerSecond: number
}

export interface UnspireUpdateState {
  phase: UnspireUpdatePhase
  /** The version the update installs. */
  version?: string
  /** Whether the release asks to be installed without offering to put it off. */
  required: boolean
  progress?: UnspireUpdateProgress
  /** Whether a game is running, which installing waits for. */
  inGame: boolean
}

export const NO_UNSPIRE_UPDATE: UnspireUpdateState = {
  phase: 'none',
  required: false,
  inGame: false,
}

/** Passed to Unspire when the updater starts it again, so it reconnects to the same server. */
export const UNSPIRE_UPDATED_FLAG = '--unspire-updated'
