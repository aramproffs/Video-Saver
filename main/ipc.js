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
const { renameDownload, subtitlesOf } = require('./rename-file');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const lock = require('./history-lock');
const sound = require('./sound');
const activity = require('./activity');

// Errors travel as values so the renderer gets our message, not Electron's wrapper text.
// `update`: an engine update may fix it ("Update engine and retry").
const { needsUpdate } = require('../downloader/errors');
const wrap = (fn) => fn().then((value) => ({ ok: true, ...value }), (e) => ({ ok: false, error: e.message, cancelled: !!e.cancelled, update: needsUpdate(e.message) }));

ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:check', () => require('./self-check').check());
// Settings > About: app update state, "Restart to update", and links (only this app's GitHub pages).
const updater = require('./updater');
ipcMain.handle('update:state', () => updater.state());
ipcMain.handle('update:install', () => updater.install());
ipcMain.handle('app:open-link', (_e, url) => /^https:\/\/github\.com\/aramproffs\/Video-Saver(\/[\w./-]*)?$/.test(String(url)) && shell.openExternal(url));
ipcMain.handle('settings:get', () => ({ saveDir: settings.get().saveDir, history: store.list() }));

// Sync so the preload can set the theme before the page first paints.
// Older versions saved only "light" / "dark", which stay valid; anything unknown becomes Light.
const THEMES = ['system', 'light', 'dark', 'dark-blue'];
const themeOf = (t) => (THEMES.includes(t) ? t : 'light');
ipcMain.on('theme:get', (e) => (e.returnValue = themeOf(settings.get().theme)));
ipcMain.handle('theme:set', (_e, theme) => settings.save({ theme: themeOf(theme) }).theme);

ipcMain.handle('prefs:get', () => prefs.get());
// Read by the preload before first paint, so a wide window starts in the right layout.
ipcMain.on('layout:wide', (e) => (e.returnValue = prefs.get().wideLayout));
// Download engine (yt-dlp): version for Settings; update on a channel change or "Update engine and retry".
const binaries = require('../downloader/binaries');
ipcMain.handle('engine:version', () => binaries.version());
ipcMain.handle('engine:update', async () => ({ ok: await binaries.update(prefs.get().engineChannel), version: await binaries.version() }));
// Sign-in cookies (private stories, private or age-restricted videos), kept in userData/cookies.txt.
const cookies = require('../downloader/cookies');
ipcMain.handle('cookies:state', () => cookies.state());
ipcMain.handle('cookies:browser', (_e, browser) => wrap(async () => ({ state: await cookies.importBrowser(browser) })));
ipcMain.handle('cookies:file', (_e, text) => wrap(async () => ({ state: cookies.save(String(text)) })));
ipcMain.handle('cookies:clear', () => cookies.clear());
ipcMain.handle('prefs:set', (_e, patch) => wrap(async () => ({ prefs: prefs.set(patch) })));
ipcMain.handle('sound:files', () => sound.list());
ipcMain.handle('sound:save', (_e, kind, name, bytes) => wrap(async () => ({ prefs: sound.saveCustom(kind, name, bytes) })));
ipcMain.handle('sound:remove', (_e, kind) => wrap(async () => ({ prefs: sound.removeCustom(kind) })));

ipcMain.handle('folder:choose', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: settings.get().saveDir });
  if (r.canceled) return null;
  settings.save({ saveDir: r.filePaths[0] });
  return r.filePaths[0];
});
ipcMain.handle('folder:open', () => {
  try {
    fs.mkdirSync(settings.get().saveDir, { recursive: true }); // deleted meanwhile: made again, as a download would
  } catch {}
  return shell.openPath(settings.get().saveDir);
});

// The Files button (Settings > Accessibility): a video, picture or sound on this computer, loaded as its file: link.
// Only files picked here are read (info:fetch), as only known files are opened.
const picked = new Set();
const PICKABLE = ['mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'wmv', 'flv', '3gp', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts', 'gif', 'jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'avif', 'mp3', 'm4a', 'm4b', 'aac', 'wav', 'aif', 'aiff', 'ogg', 'opus', 'flac', 'wma', 'mka'];
ipcMain.handle('file:pick', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Videos, pictures and sounds', extensions: PICKABLE }, { name: 'All files', extensions: ['*'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return pickedFile(r.filePaths[0]);
});
function pickedFile(file) {
  const url = pathToFileURL(file).href;
  picked.add(url);
  return { url, name: path.basename(file) };
}
// A file dropped on the window counts as picked (a folder or nothing: null).
ipcMain.handle('file:drop', (_e, file) => {
  try {
    return typeof file === 'string' && file && fs.statSync(file).isFile() ? pickedFile(file) : null;
  } catch {
    return null;
  }
});

// A new link stops the yt-dlp still fetching the previous one in the same link bar (slot).
const infoHolds = {};
ipcMain.handle('info:fetch', (_e, url, slot = 0) => {
  infoHolds[slot]?.cancel?.();
  const hold = (infoHolds[slot] = {});
  if (/^file:/i.test(url) && !picked.has(url)) return { ok: false, error: 'This file was moved or deleted. Choose it again with Files.' };
  return wrap(async () => ({ info: await downloader.fetchInfo(url, hold) }));
});

const sender = (e) => (p) => {
  indicator.track(p);
  if (!e.sender.isDestroyed()) e.sender.send('download:progress', p);
};
// Files saved in this session: their result's Open and Show in folder work also when they are not kept in
// the history ("Save downloads to history" off).
const finished = new Set();
const known = (file) => store.hasFile(file) || finished.has(file);
const notified = (r) => {
  for (const file of [r.result?.file, r.file]) if (file) finished.add(file);
  notifyResult(r);
  indicator.finish(r);
  return r;
};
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
ipcMain.handle('download:discard', (_e, id) => {
  if (store.find(id)?.status === 'paused') indicator.finish({ cancelled: true }); // the taskbar no longer shows it paused
  return jobs.discard(id);
});

ipcMain.handle('history:downloaded', (_e, ids, format, pick) => store.downloaded(ids, format, pick));
ipcMain.handle('history:redownload', async (e, id) =>
  lock.isLocked() ? { ok: false, error: 'History is locked.' } : notified(await jobs.redownload(id, sender(e)))
);
ipcMain.handle('history:clear', (_e, ids) => {
  if (lock.isLocked()) return [];
  store.clear(Array.isArray(ids) ? ids : undefined); // the selected rows, else all; thumbnails stay until the next prune, for Undo
  return store.list();
});
ipcMain.handle('history:undo-clear', () => (lock.isLocked() ? [] : (store.undoClear(), store.list())));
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
    store.patch(id, { file: renameDownload(entry.file, name, store.hasFile) });
    return { history: store.list() };
  })
);
// Removes a history row; with deleteFile the file goes to the trash (recoverable) first. A row removed
// on its own can be put back ("Undo"), so its thumbnail stays until the next prune.
ipcMain.handle('history:delete', (_e, id, deleteFile) =>
  wrap(async () => {
    unlockedOnly();
    const entry = store.find(id);
    if (!deleteFile) return store.removeWithUndo(id), { history: store.list() };
    // A file that is gone already (moved or deleted meanwhile) only loses its row.
    if (entry?.file && fs.existsSync(entry.file)) {
      const subtitles = subtitlesOf(entry.file); // listed before the video goes
      await shell.trashItem(entry.file).catch(() => {
        throw new Error(`The file could not be moved to ${process.platform === 'win32' ? 'the Recycle Bin' : 'the trash'}. It may be open in another app.`);
      });
      for (const srt of subtitles) await shell.trashItem(srt).catch(() => {});
    }
    store.remove(id);
    thumbs.prune([...store.all(), ...store.undoable()]); // rows an Undo may put back keep theirs
    return { history: store.list() };
  })
);
ipcMain.handle('history:undo-delete', () => (lock.isLocked() ? [] : (store.undoRemove(), store.list())));
ipcMain.handle('file:show', (_e, file) => known(file) && shell.showItemInFolder(file));
ipcMain.handle('file:open', (_e, file) => (known(file) ? shell.openPath(file) : 'This file is not in the list.'));

// Quitting mid-download pauses it, so it shows as Interrupted with Resume on the next launch. On will-quit: a quit
// canceled at its question (main.js) leaves the download running.
app.on('will-quit', () => jobs.pause());
// How many downloads wait in Up next (the page's queue), for that question.
ipcMain.on('queue:waiting', (_e, n) => activity.setWaiting(n));
