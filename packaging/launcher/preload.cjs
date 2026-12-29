const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('memoryLauncher', {
  info: () => ipcRenderer.invoke('launcher:info'),
  diagnose: () => ipcRenderer.invoke('launcher:diagnose'),
  start: () => ipcRenderer.invoke('launcher:start'),
  check: () => ipcRenderer.invoke('launcher:check'),
  installNode: (version) => ipcRenderer.invoke('launcher:node', version),
  downloadModel: () => ipcRenderer.invoke('launcher:model'),
  chooseDsh: () => ipcRenderer.invoke('launcher:choose-dsh'),
  install: (options) => ipcRenderer.invoke('launcher:install', options),
  uninstall: (removeData) => ipcRenderer.invoke('launcher:uninstall', removeData),
  saveConfig: (config) => ipcRenderer.invoke('launcher:config', config),
  setAutostart: (enabled) => ipcRenderer.invoke('launcher:autostart', enabled),
  openDsh: () => ipcRenderer.invoke('launcher:open-dsh'),
  onLog: (callback) => {
    const listener = (_event, text) => callback(text)
    ipcRenderer.on('launcher:log', listener)
    return () => ipcRenderer.removeListener('launcher:log', listener)
  },
})
