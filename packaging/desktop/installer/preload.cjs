const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('memoryInstaller', {
  info: () => ipcRenderer.invoke('installer:info'),
  chooseDsh: () => ipcRenderer.invoke('installer:choose-dsh'),
  install: () => ipcRenderer.invoke('installer:start'),
  openDsh: () => ipcRenderer.invoke('installer:open-dsh'),
  onLog: (callback) => {
    const listener = (_event, text) => callback(text)
    ipcRenderer.on('installer:log', listener)
    return () => ipcRenderer.removeListener('installer:log', listener)
  },
})
