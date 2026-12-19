import fs from 'node:fs'
import path from 'node:path'

/**
 * The user data folder name builds released under the RallyRoom name used, keyed by the folder
 * name the matching Unspire build uses. Electron names the folder after the app's `productName`.
 */
const LEGACY_USER_DATA_NAMES: ReadonlyMap<string, string> = new Map([
  ['unspire', 'RallyRoom'],
  ['unspire-local', 'RallyRoom-Local'],
])

/**
 * Returns the sibling folder that held this build's user data under the RallyRoom name, or
 * `undefined` if the folder at `userDataPath` has no such predecessor.
 */
export function legacyUserDataPath(userDataPath: string): string | undefined {
  const legacyName = LEGACY_USER_DATA_NAMES.get(path.basename(userDataPath).toLowerCase())
  return legacyName ? path.join(path.dirname(userDataPath), legacyName) : undefined
}

/**
 * Moves the user data a RallyRoom-named build left behind (settings, saved servers, local storage,
 * logs, replay database) to `userDataPath`, if `userDataPath` doesn't exist yet. This has to run
 * before anything (including Chromium) writes to `userDataPath`, since an existing folder is taken
 * to mean the move already happened.
 *
 * A rename is tried first. If that fails (e.g. a file in the old folder is still open), the old
 * folder is copied to a temporary sibling that is renamed into place only once the copy is
 * complete, so a failed copy never leaves a partial folder that would block a later attempt. The
 * old folder is left in place in that case.
 *
 * Returns the folder the data was moved from, or `undefined` if nothing was moved.
 */
export function migrateLegacyUserData(userDataPath: string): string | undefined {
  const legacyPath = legacyUserDataPath(userDataPath)
  if (!legacyPath || fs.existsSync(userDataPath) || !fs.existsSync(legacyPath)) {
    return undefined
  }

  try {
    fs.renameSync(legacyPath, userDataPath)
    return legacyPath
  } catch {
    // Copied below instead
  }

  const tempPath = `${userDataPath}.migrating`
  try {
    fs.rmSync(tempPath, { recursive: true, force: true })
    fs.cpSync(legacyPath, tempPath, { recursive: true })
    fs.renameSync(tempPath, userDataPath)
    return legacyPath
  } catch (err) {
    fs.rmSync(tempPath, { recursive: true, force: true })
    throw err
  }
}
