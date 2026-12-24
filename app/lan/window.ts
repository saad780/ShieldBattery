import { app, BrowserWindow, dialog, Menu, type Session } from 'electron'
import path from 'node:path'
import { TypedIpcMain, TypedIpcSender } from '../../common/ipc'
import { APP_ROOT } from '../app-paths'
import { type ActiveGameManager, gameDirectory } from '../game/active-game-manager'
import { checkStarcraftPath } from '../game/check-starcraft-path'
import type { MapStore } from '../game/map-store'
import type { LocalSettingsManager } from '../settings'
import { Discovery, validName } from './discovery'
import { validRace } from './game'
import { Lobby } from './lobby'

export async function openLanWindow(
  local: LocalSettingsManager,
  manager: ActiveGameManager,
  store: MapStore,
  session: Session,
) {
  const ipcMain = new TypedIpcMain()
  const assets = path.join(APP_ROOT, 'assets', 'lan')
  Menu.setApplicationMenu(null)
  const window = new BrowserWindow({
    width: 860,
    height: 660,
    minWidth: 680,
    minHeight: 550,
    title: 'Unspire · LAN',
    backgroundColor: '#100e19',
    webPreferences: {
      preload: path.join(assets, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      session,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  const version = app.getVersion()
  let lobby: Lobby | undefined
  let pending = false
  let error = ''
  let offline = ''
  const draw = () => {
    if (window.isDestroyed()) return
    const rooms = lobby
      ? []
      : Array.from(discovery.rooms.values(), ({ id, name, map, version, used, capacity }) => ({
          id,
          name,
          map,
          version,
          used,
          capacity,
        }))
    TypedIpcSender.from(window.webContents).send('lan-state', {
      version,
      rooms,
      error: error || (lobby ? '' : offline),
      pending,
      lobby: lobby?.state(),
    })
  }
  const discovery = new Discovery(
    address => lobby?.advert(address),
    () => {
      if (!lobby) draw()
    },
    reason => {
      offline = reason
      draw()
    },
  )
  const deps = {
    manager,
    store,
    version,
    executable: path.join(gameDirectory, 'unspire-lan.exe'),
    changed: () => {
      discovery.announce()
      draw()
    },
    ended: (reason: string) => {
      lobby = undefined
      error = reason
      draw()
    },
  }
  function confirmLeave() {
    return (
      !lobby?.active ||
      dialog.showMessageBoxSync(window, {
        type: 'question',
        message: lobby.state().hosting ? 'End this LAN match for everyone?' : 'Leave this match?',
        buttons: ['Keep playing', 'Leave'],
        defaultId: 0,
        cancelId: 0,
      }) === 1
    )
  }
  ipcMain.handle('lan-action', async (event, action, data) => {
    if (window.isDestroyed() || event.senderFrame !== window.webContents.mainFrame || pending)
      return
    error = ''
    try {
      if (action === 'leave' && confirmLeave()) lobby?.close()
      if (action === 'race' && validRace(data)) lobby?.race(data)
      if (action === 'ready') lobby?.ready()
      if (action === 'start') await lobby?.start()
      if (!lobby && action === 'online') {
        app.relaunch({ args: [] })
        app.quit()
        return
      }
      if (!lobby && (action === 'host' || action === 'join')) {
        if (!data || typeof data !== 'object' || !validName(data.name) || !validRace(data.race))
          throw new Error(
            'Use 1–15 letters, numbers, spaces, dashes or underscores. Start with a letter, number or underscore.',
          )
        pending = true
        draw()
        if (!manager.isGameServerAvailable())
          throw new Error('The local game service is unavailable. Restart Unspire.')
        const { starcraftPath } = await local.get()
        if (!starcraftPath || !(await checkStarcraftPath(starcraftPath)).version) {
          const folder = await dialog.showOpenDialog(window, {
            title: 'Select your StarCraft installation folder',
            properties: ['openDirectory'],
          })
          if (folder.canceled) return
          if (!(await checkStarcraftPath(folder.filePaths[0])).version)
            throw new Error('Choose a supported StarCraft installation.')
          await local.merge({ starcraftPath: folder.filePaths[0] })
        }
        if (action === 'host') {
          const result = await dialog.showOpenDialog(window, {
            title: 'Host a melee map',
            properties: ['openFile'],
            defaultPath: path.join(app.getPath('documents'), 'StarCraft', 'Maps'),
            filters: [{ name: 'StarCraft maps', extensions: ['scm', 'scx'] }],
          })
          if (result.canceled || window.isDestroyed()) return
          lobby = new Lobby(deps, data.name, data.race, data.classic === true)
          await lobby.open(result.filePaths[0])
        } else {
          const room = discovery.rooms.get(data.id ?? '')
          if (!room) throw new Error('This game is no longer available.')
          lobby = new Lobby(deps, data.name, data.race)
          lobby.join(room)
        }
      }
    } catch (e) {
      error =
        e instanceof Error && !('code' in e)
          ? e.message
          : 'Could not open this game. Check the map and your LAN connection.'
      lobby?.close(error)
    } finally {
      pending = false
      draw()
    }
  })
  window.on('close', event => {
    if (!confirmLeave()) event.preventDefault()
  })
  window.once('closed', () => {
    ipcMain.removeHandler('lan-action')
    discovery.close()
    lobby?.close()
  })
  // Packaged clients disable file protocol privileges. Use the same ASAR-aware
  // asset handler as the main client in a separate session with no server cookies.
  await window.loadURL('shieldbattery://lan/assets/lan/index.html')
  discovery.start()
  draw()
  return window
}
