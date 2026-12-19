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
 * Whether a user data folder holds anything the app itself keeps there: saved servers, settings,
 * maps, replays. Chromium creates the folder for its GPU caches as the app starts, before any of
 * the app's code runs, so a folder that exists can still be one the app has never used.
 */
function holdsAppData(folder: string): boolean {
  return fs
    .readdirSync(folder)
    .some(
      name =>
        name === 'servers.json' ||
        name === 'maps' ||
        name === 'replays' ||
        /^(settings|scr-settings|CSettings|replay-library)-/.test(name),
    )
}

/**
 * Moves the user data a RallyRoom-named build left behind (settings, saved servers, local storage,
 * cookies, logs, replay database) to `userDataPath`, unless the app has already used
 * `userDataPath`. This has to run before the app writes anything there.
 *
 * Without a folder at `userDataPath`, the old one is renamed into place, or if that fails (e.g. a
 * file in it is still open), copied to a temporary sibling that is renamed into place once the copy
 * is complete, so a failed copy never leaves a partial folder that would block a later attempt.
 * Where Chromium has already made the folder, each of the old folder's entries that isn't there yet
 * is moved (or copied) into it, and what Chromium made is kept.
 *
 * Returns the folder the data was moved from, or `undefined` if nothing was moved.
 */
export function migrateLegacyUserData(userDataPath: string): string | undefined {
  const legacyPath = legacyUserDataPath(userDataPath)
  if (!legacyPath || !fs.existsSync(legacyPath)) {
    return undefined
  }

  if (fs.existsSync(userDataPath)) {
    if (holdsAppData(userDataPath)) {
      return undefined
    }
    for (const name of fs.readdirSync(legacyPath)) {
      const target = path.join(userDataPath, name)
      if (fs.existsSync(target)) {
        continue
      }
      const source = path.join(legacyPath, name)
      try {
        fs.renameSync(source, target)
      } catch {
        fs.cpSync(source, target, { recursive: true })
      }
    }
    // What is left is the old copy of Chromium's caches, and anything that had to be copied. The
    // data has moved either way, so a folder that can't be removed yet is left for the user.
    try {
      fs.rmSync(legacyPath, { recursive: true, force: true, maxRetries: 2 })
    } catch {
      // Left in place
    }
    return legacyPath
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
