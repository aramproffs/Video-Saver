const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron');

// <html> does not exist yet when the preload runs, so apply the theme (and the two-column setting for wide
// windows) the moment it is created. Same mapping as renderer/lib/theme.js (the sandboxed preload cannot import it).
const choice = ipcRenderer.sendSync('theme:get');
const theme = choice === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : choice;
const wide = ipcRenderer.sendSync('layout:wide');
webFrame.setZoomFactor(ipcRenderer.sendSync('layout:zoom')); // Settings > Text size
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
  setTextSize: (percent) => webFrame.setZoomFactor(percent / 100),
  setPrefs: (patch) => ipcRenderer.invoke('prefs:set', patch),
  engineVersion: () => ipcRenderer.invoke('engine:version'),
  updateEngine: () => ipcRenderer.invoke('engine:update'),
  cookieState: () => ipcRenderer.invoke('cookies:state'),
  importBrowserCookies: (browser) => ipcRenderer.invoke('cookies:browser', browser),
  importCookieFile: (text) => ipcRenderer.invoke('cookies:file', text),
  clearCookies: () => ipcRenderer.invoke('cookies:clear'),
  signIn: (site) => ipcRenderer.invoke('cookies:sign-in', site), // the site's own page in a window; resolves once it is closed
  signOut: (site, forget) => ipcRenderer.invoke('cookies:sign-out', site, forget),
  addSite: (text) => ipcRenderer.invoke('cookies:add-site', text),
  holdHotkey: (on) => ipcRenderer.send('hotkey:hold', on),
  soundFiles: () => ipcRenderer.invoke('sound:files'),
  saveCustomSound: (kind, name, bytes) => ipcRenderer.invoke('sound:save', kind, name, bytes),
  removeCustomSound: (kind) => ipcRenderer.invoke('sound:remove', kind),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  recentFolders: () => ipcRenderer.invoke('folder:recent'),
  useFolder: (dir) => ipcRenderer.invoke('folder:use', dir),
  openFolder: () => ipcRenderer.invoke('folder:open'),
  pickFile: () => ipcRenderer.invoke('file:pick'),
  saveUpNext: (list) => ipcRenderer.send('queue:save', list), // Up next, kept for the next start
  savedUpNext: () => ipcRenderer.invoke('queue:waiting'),
  whenDone: (kind) => ipcRenderer.invoke('power:start', kind), // 'sleep' or 'shutdown', after a minute
  whenDoneNow: () => ipcRenderer.send('power:now'),
  whenDoneCancel: () => ipcRenderer.send('power:cancel'),
  trayPause: (label, running) => ipcRenderer.send('tray:pause', label, running), // 'Pause', 'Resume' or ''; whether a download runs
  onTray: (cb) => ipcRenderer.on('tray:command', (_e, command, text) => cb(command, text)),
  // Files dropped on the window: their paths (the page cannot see them) go to main like picked ones.
  dropFiles: (files) => ipcRenderer.invoke('file:drop', [...files].map((f) => webUtils.getPathForFile(f))),
  rowInfo: (url) => ipcRenderer.invoke('row:info', url), // one of many files or links: name, picture, length
  stopRecording: (id) => ipcRenderer.send('record:stop', id),
  cancelRecording: (id) => ipcRenderer.send('record:cancel', id),
  fetchInfo: (url, slot) => ipcRenderer.invoke('info:fetch', url, slot), // slot: which link bar (0 is the first)
  cancelInfo: (slot) => ipcRenderer.send('info:cancel', slot),
  download: (url, opts, dir) => ipcRenderer.invoke('download:start', url, opts, dir),
  cancel: () => ipcRenderer.invoke('download:cancel'),
  pause: () => ipcRenderer.invoke('download:pause'),
  resume: (id) => ipcRenderer.invoke('download:resume', id),
  discard: (id) => ipcRenderer.invoke('download:discard', id),
  downloadBatch: (items, opts, dir) => ipcRenderer.invoke('download:batch', items, opts, dir),
  resumeBatch: () => ipcRenderer.invoke('download:batch-resume'),
  savedQueue: () => ipcRenderer.invoke('queue:state'),
  resumeQueue: () => ipcRenderer.invoke('queue:resume'),
  discardQueue: () => ipcRenderer.invoke('queue:discard'),
  playlistMore: (url, offset) => ipcRenderer.invoke('playlist:more', url, offset),
  clearHistory: (ids) => ipcRenderer.invoke('history:clear', ids),
  undoClearHistory: () => ipcRenderer.invoke('history:undo-clear'),
  downloaded: (ids, format, pick, opts) => ipcRenderer.invoke('history:downloaded', ids, format, pick, opts),
  savedCopy: (id) => ipcRenderer.invoke('history:saved', id),
  redownload: (id, dir) => ipcRenderer.invoke('history:redownload', id, dir),
  deleteHistory: (id, deleteFile) => ipcRenderer.invoke('history:delete', id, deleteFile),
  undoDeleteHistory: () => ipcRenderer.invoke('history:undo-delete'),
  renameHistory: (id, name) => ipcRenderer.invoke('history:rename', id, name),
  setThumb: (id, at) => ipcRenderer.invoke('history:thumb', id, at), // the picture of a saved video at a second, as its thumbnail
  lockState: () => ipcRenderer.invoke('lock:state'),
  unlockHistory: (pin) => ipcRenderer.invoke('lock:unlock', pin),
  lockHistory: () => ipcRenderer.invoke('lock:lock'),
  setPin: (pin, current) => ipcRenderer.invoke('lock:set', pin, current),
  removePin: (current) => ipcRenderer.invoke('lock:remove', current),
  locateFile: (id) => ipcRenderer.invoke('history:locate', id),
  mediaFiles: (id) => ipcRenderer.invoke('media:files', id),
  editFile: (file) => ipcRenderer.invoke('file:edit', file),
  exportBackup: () => ipcRenderer.invoke('backup:export'),
  importBackup: (text) => ipcRenderer.invoke('backup:import', text),
  importedBackup: () => ipcRenderer.invoke('backup:imported'),
  openPage: (id) => ipcRenderer.invoke('history:open-page', id),
  showFile: (file) => ipcRenderer.invoke('file:show', file),
  openFile: (file) => ipcRenderer.invoke('file:open', file),
  copyFile: (file) => ipcRenderer.invoke('file:copy', file),
  dragFile: (file) => ipcRenderer.invoke('file:drag', file),
  frameAt: (url, seconds) => ipcRenderer.invoke('file:frame', url, seconds),
  pictureAt: (url, seconds) => ipcRenderer.invoke('video:picture', url, seconds), // larger, also of a link
  words: (url, track) => ipcRenderer.invoke('video:words', url, track), // { code, auto }: what is said, and when
  videoText: (url, track) => ipcRenderer.invoke('video:text', url, track), // the same as plain text
  musicSample: (url, at, lang) => ipcRenderer.invoke('music:sample', url, at, lang),
  stopSample: () => ipcRenderer.send('music:stop-sample'),
  onSample: (cb) => ipcRenderer.on('music:sample-progress', (_e, p) => cb(p)),
  mediaSubtitles: (id) => ipcRenderer.invoke('media:subtitles', id),
  moveFiles: (ids, dir) => ipcRenderer.invoke('history:move', ids, dir), // no dir: the system's window asks for one
  readMp3: (id) => ipcRenderer.invoke('mp3:read', id),
  writeMp3: (id, details, picture) => ipcRenderer.invoke('mp3:write', id, details, picture),
  shareToPhone: (id) => ipcRenderer.invoke('phone:share', id),
  stopSharing: () => ipcRenderer.send('phone:stop'),
  onPhone: (cb) => ipcRenderer.on('phone:state', (_e, s) => cb(s)),
  openWith: (file) => ipcRenderer.invoke('file:open-with', file),
  copyBookmark: () => ipcRenderer.invoke('browser:bookmark'),
  onProgress: (cb) => ipcRenderer.on('download:progress', (_e, p) => cb(p)),
});
