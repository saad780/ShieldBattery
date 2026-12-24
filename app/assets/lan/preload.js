const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('lan', {
  action: (action, data) => ipcRenderer.invoke('lan-action', action, data),
  observe: callback => ipcRenderer.on('lan-state', (_, state) => callback(state)),
})
