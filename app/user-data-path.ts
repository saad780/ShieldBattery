import { app } from 'electron'
import isDev from 'electron-is-dev'
import path from 'path'
import { legacyUserDataPath, migrateLegacyUserData } from './legacy-user-data'

moveLegacyUserData()

let userDataPath = app.getPath('userData')
let initialized = isDev

export function getUserDataPath(): string {
  if (initialized) {
    return userDataPath
  }

  const exeName = path.basename(app.getPath('exe'), '.exe')
  if (exeName.toLowerCase().startsWith('shieldbattery')) {
    userDataPath = path.resolve(app.getPath('userData'), `../${exeName}`)
    app.setPath('userData', userDataPath)
  }

  initialized = true
  return userDataPath
}

/**
 * Moves the user data folder a build released under the RallyRoom name left behind to this build's
 * user data path. This runs at module load because startup.js imports this module before anything
 * (including Chromium) writes to the user data folder. If the move fails, this run keeps using the
 * old folder so nothing in it goes missing, and the next launch tries the move again.
 */
function moveLegacyUserData() {
  const userData = app.getPath('userData')
  try {
    migrateLegacyUserData(userData)
  } catch (err) {
    // The logger writes into the user data folder, so it can't be used until this has settled
    console.error(`Moving the previous user data folder failed: ${(err as any)?.stack ?? err}`)
    const legacyPath = legacyUserDataPath(userData)
    if (legacyPath) {
      app.setPath('userData', legacyPath)
    }
  }
}
