import { TypedIpcRenderer } from '../../common/ipc'
import { receiveUpdateState } from './updater-state'

export default function registerModule({ ipcRenderer }: { ipcRenderer: TypedIpcRenderer }) {
  if (!ipcRenderer) {
    return
  }

  ipcRenderer.on('updaterState', (_, state) => {
    receiveUpdateState(state)
  })

  // Trigger an initial retrieval of the update state, in case one was found before this window
  // was fully loaded
  ipcRenderer.send('updaterGetState')
}
