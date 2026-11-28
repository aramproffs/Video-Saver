const { app, ipcMain, dialog, shell, BrowserWindow } = require('electron');
const settings = require('./settings');
const prefs = require('./prefs');
const downloader = require('../downloader');
const store = require('./history-store');
const jobs = require('./jobs');
const batch = require('./batch');
const thumbs = require('./thumbs');
const { notifyResult } = require('./notifications');
const indicator = require('./progress-indicator');
const { renameDownload } = require('./rename-file');
const fs = require('fs');
const lock = require('./history-lock');

// Errors travel as values so the renderer gets our message, not Electron's wrapper text.
const wrap = (fn) => fn().then((value) => ({ ok: true, ...value }), (e) => ({ ok: false, error: e.message, cancelled: !!e.cancelled }));

ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('settings:get', () => ({ saveDir: settings.get().saveDir, history: store.list() }));

// Sync so the preload can set the theme before the page first paints.
ipcMain.on('theme:get', (e) => (e.returnValue = settings.get().theme));
ipcMain.handle('theme:set', (_e, theme) => settings.save({ theme: theme === 'dark' ? 'dark' : 'light' }).theme);

ipcMain.handle('prefs:get', () => prefs.get());
ipcMain.handle('prefs:set', (_e, patch) => wrap(async () => ({ prefs: prefs.set(patch) })));

ipcMain.handle('folder:choose', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: settings.get().saveDir });
  if (r.canceled) return null;
  settings.save({ saveDir: r.filePaths[0] });
  return r.filePaths[0];
});

ipcMain.handle('info:fetch', (_e, url) => wrap(async () => ({ info: await downloader.fetchInfo(url) })));

const sender = (e) => (p) => {
  indicator.track(p);
  if (!e.sender.isDestroyed()) e.sender.send('download:progress', p);
};
const notified = (r) => (notifyResult(r), indicator.finish(r), r);
ipcMain.handle('download:start', async (e, url, opts) => notified(await jobs.start(url, opts, sender(e))));
ipcMain.handle('download:resume', async (e, id) => notified(await jobs.resume(id, sender(e))));
ipcMain.handle('download:pause', () => jobs.pause());
ipcMain.handle('download:cancel', () => (batch.cancel(), jobs.cancel()));
ipcMain.handle('download:batch', async (e, items, opts) => notified(await batch.run(items, opts, sender(e))));
ipcMain.handle('download:batch-resume', () => batch.resume());
// Crash recovery: a playlist queue saved before an unexpected close.
ipcMain.handle('queue:state', () => batch.saved());
ipcMain.handle('queue:resume', async (e) => notified(await batch.restore(sender(e))));
ipcMain.handle('queue:discard', () => batch.discardSaved());
ipcMain.handle('playlist:more', (_e, url, offset) => wrap(() => downloader.fetchMore(url, offset)));
ipcMain.handle('download:discard', (_e, id) => jobs.discard(id));

ipcMain.handle('history:downloaded', (_e, ids, format) => store.downloaded(ids, format));
ipcMain.handle('history:redownload', async (e, id) =>
  lock.isLocked() ? { ok: false, error: 'History is locked.' } : notified(await jobs.redownload(id, sender(e)))
);
ipcMain.handle('history:clear', () => {
  if (lock.isLocked()) return [];
  store.clear();
  thumbs.prune(store.all());
  return store.list();
});
// History lock (PIN). Locked: the list is empty and history actions refuse to run.
const unlockedOnly = () => {
  if (lock.isLocked()) throw new Error('History is locked.');
};
ipcMain.handle('lock:state', () => lock.state());
ipcMain.handle('lock:unlock', (_e, pin) => wrap(async () => (lock.unlock(pin), { history: store.list() })));
ipcMain.handle('lock:lock', () => (lock.lock(), lock.state()));
ipcMain.handle('lock:set', (_e, pin, current) => wrap(async () => (lock.setPin(pin, current), { state: lock.state() })));
ipcMain.handle('lock:remove', (_e, current) => wrap(async () => (lock.removePin(current), { state: lock.state() })));

ipcMain.handle('history:rename', (_e, id, name) =>
  wrap(async () => {
    unlockedOnly();
    const entry = store.find(id);
    if (!entry?.file || !fs.existsSync(entry.file)) throw new Error('The file was moved or deleted.');
    store.patch(id, { file: renameDownload(entry.file, name) });
    return { history: store.list() };
  })
);
// Removes a history row; with deleteFile the file goes to the trash (recoverable) first.
ipcMain.handle('history:delete', (_e, id, deleteFile) =>
  wrap(async () => {
    unlockedOnly();
    const entry = store.find(id);
    if (deleteFile && entry?.file) await shell.trashItem(entry.file);
    store.remove(id);
    thumbs.prune(store.all());
    return { history: store.list() };
  })
);
ipcMain.handle('file:show', (_e, file) => store.hasFile(file) && shell.showItemInFolder(file));
ipcMain.handle('file:open', (_e, file) => store.hasFile(file) && shell.openPath(file));

// Quitting mid-download pauses it, so it shows as Interrupted with Resume on the next launch.
app.on('before-quit', () => jobs.pause());
