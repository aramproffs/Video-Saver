const { contextBridge, ipcRenderer } = require('electron');

// <html> does not exist yet when the preload runs, so apply the theme the moment it is created.
const theme = ipcRenderer.sendSync('theme:get');
new MutationObserver((_, observer) => {
  if (!document.documentElement) return;
  document.documentElement.dataset.theme = theme;
  observer.disconnect();
}).observe(document, { childList: true });

contextBridge.exposeInMainWorld('api', {
  appVersion: () => ipcRenderer.invoke('app:version'),
  setTheme: (theme) => ipcRenderer.invoke('theme:set', theme),
  getPrefs: () => ipcRenderer.invoke('prefs:get'),
  setPrefs: (patch) => ipcRenderer.invoke('prefs:set', patch),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  fetchInfo: (url) => ipcRenderer.invoke('info:fetch', url),
  download: (url, opts) => ipcRenderer.invoke('download:start', url, opts),
  cancel: () => ipcRenderer.invoke('download:cancel'),
  pause: () => ipcRenderer.invoke('download:pause'),
  resume: (id) => ipcRenderer.invoke('download:resume', id),
  discard: (id) => ipcRenderer.invoke('download:discard', id),
  downloadBatch: (items, opts) => ipcRenderer.invoke('download:batch', items, opts),
  resumeBatch: () => ipcRenderer.invoke('download:batch-resume'),
  savedQueue: () => ipcRenderer.invoke('queue:state'),
  resumeQueue: () => ipcRenderer.invoke('queue:resume'),
  discardQueue: () => ipcRenderer.invoke('queue:discard'),
  playlistMore: (url, offset) => ipcRenderer.invoke('playlist:more', url, offset),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  downloaded: (ids, format) => ipcRenderer.invoke('history:downloaded', ids, format),
  redownload: (id) => ipcRenderer.invoke('history:redownload', id),
  deleteHistory: (id, deleteFile) => ipcRenderer.invoke('history:delete', id, deleteFile),
  renameHistory: (id, name) => ipcRenderer.invoke('history:rename', id, name),
  lockState: () => ipcRenderer.invoke('lock:state'),
  unlockHistory: (pin) => ipcRenderer.invoke('lock:unlock', pin),
  lockHistory: () => ipcRenderer.invoke('lock:lock'),
  setPin: (pin, current) => ipcRenderer.invoke('lock:set', pin, current),
  removePin: (current) => ipcRenderer.invoke('lock:remove', current),
  showFile: (file) => ipcRenderer.invoke('file:show', file),
  openFile: (file) => ipcRenderer.invoke('file:open', file),
  onProgress: (cb) => ipcRenderer.on('download:progress', (_e, p) => cb(p)),
});
