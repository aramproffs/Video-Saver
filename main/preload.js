const { contextBridge, ipcRenderer, webUtils } = require('electron');

// <html> does not exist yet when the preload runs, so apply the theme (and the two-column setting for wide
// windows) the moment it is created. Same mapping as renderer/lib/theme.js (the sandboxed preload cannot import it).
const choice = ipcRenderer.sendSync('theme:get');
const theme = choice === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : choice;
const wide = ipcRenderer.sendSync('layout:wide');
new MutationObserver((_, observer) => {
  if (!document.documentElement) return;
  document.documentElement.dataset.themeChoice = choice;
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.wide = wide ? 'on' : 'off';
  observer.disconnect();
}).observe(document, { childList: true });

contextBridge.exposeInMainWorld('api', {
  appVersion: () => ipcRenderer.invoke('app:version'),
  selfCheck: () => ipcRenderer.invoke('app:check'),
  updateState: () => ipcRenderer.invoke('update:state'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateState: (cb) => ipcRenderer.on('update:state', (_e, s) => cb(s)),
  openLink: (url) => ipcRenderer.invoke('app:open-link', url),
  setTheme: (theme) => ipcRenderer.invoke('theme:set', theme),
  getPrefs: () => ipcRenderer.invoke('prefs:get'),
  setPrefs: (patch) => ipcRenderer.invoke('prefs:set', patch),
  engineVersion: () => ipcRenderer.invoke('engine:version'),
  updateEngine: () => ipcRenderer.invoke('engine:update'),
  cookieState: () => ipcRenderer.invoke('cookies:state'),
  importBrowserCookies: (browser) => ipcRenderer.invoke('cookies:browser', browser),
  importCookieFile: (text) => ipcRenderer.invoke('cookies:file', text),
  clearCookies: () => ipcRenderer.invoke('cookies:clear'),
  soundFiles: () => ipcRenderer.invoke('sound:files'),
  saveCustomSound: (kind, name, bytes) => ipcRenderer.invoke('sound:save', kind, name, bytes),
  removeCustomSound: (kind) => ipcRenderer.invoke('sound:remove', kind),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  openFolder: () => ipcRenderer.invoke('folder:open'),
  pickFile: () => ipcRenderer.invoke('file:pick'),
  setWaiting: (n) => ipcRenderer.send('queue:waiting', n), // Up next's count, for the question on quit
  // A file dropped on the window: its path (the page cannot see it) goes to main like a picked one.
  dropFile: (file) => ipcRenderer.invoke('file:drop', webUtils.getPathForFile(file)),
  fetchInfo: (url, slot) => ipcRenderer.invoke('info:fetch', url, slot), // slot: which link bar (0 is the first)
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
  clearHistory: (ids) => ipcRenderer.invoke('history:clear', ids),
  undoClearHistory: () => ipcRenderer.invoke('history:undo-clear'),
  downloaded: (ids, format, pick) => ipcRenderer.invoke('history:downloaded', ids, format, pick),
  redownload: (id) => ipcRenderer.invoke('history:redownload', id),
  deleteHistory: (id, deleteFile) => ipcRenderer.invoke('history:delete', id, deleteFile),
  undoDeleteHistory: () => ipcRenderer.invoke('history:undo-delete'),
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
