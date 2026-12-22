const { app, ipcMain, dialog, shell, nativeImage, BrowserWindow } = require('electron');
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
const { copyFile } = require('./copy-file');
const queue = require('./queue-store');
const tray = require('./tray');
const lock = require('./history-lock');
const sound = require('./sound');

// Errors travel as values so the renderer gets our message, not Electron's wrapper text.
// `update`: an engine update may fix it ("Update engine and retry").
const { needsUpdate } = require('../downloader/errors');
const wrap = (fn) => fn().then((value) => ({ ok: true, ...value }), (e) => ({ ok: false, error: e.message, detail: e.detail, cancelled: !!e.cancelled, update: needsUpdate(e.message) }));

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
ipcMain.on('layout:zoom', (e) => (e.returnValue = prefs.get().textSize / 100));
// "When everything is finished": sleep or shut down after a minute, at once, or not.
const power = require('./power');
ipcMain.handle('power:start', (_e, kind) => power.start(kind));
ipcMain.on('power:now', () => power.now());
ipcMain.on('power:cancel', () => power.cancel());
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
  return useFolder(r.filePaths[0]);
});
// The folders used last, the current one first (recentDirs), for the menu of the form's Change: those that are there
// now. A drive that does not answer soon (a network one that is off) counts as gone.
const recentDirs = () => [...new Set([settings.get().saveDir, ...(Array.isArray(settings.get().recentDirs) ? settings.get().recentDirs : [])])].filter((d) => typeof d === 'string' && d).slice(0, 5);
function useFolder(dir) {
  settings.save({ recentDirs: [...new Set([dir, ...recentDirs()])].slice(0, 5), saveDir: dir });
  return dir;
}
const isThere = (dir) => Promise.race([fs.promises.stat(dir).then((s) => s.isDirectory(), () => false), new Promise((r) => setTimeout(r, 700, false))]);
ipcMain.handle('folder:recent', async () => {
  const [now, ...others] = recentDirs();
  const there = await Promise.all(others.map(isThere));
  return [now, ...others.filter((_d, i) => there[i])];
});
ipcMain.handle('folder:use', (_e, dir) => (recentDirs().includes(dir) ? useFolder(dir) : null));
function openSaveFolder() {
  try {
    fs.mkdirSync(settings.get().saveDir, { recursive: true }); // deleted meanwhile: made again, as a download would
  } catch {}
  return shell.openPath(settings.get().saveDir);
}
ipcMain.handle('folder:open', openSaveFolder);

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

// One picture of a picked video at a time in seconds, for the clip bar; '' when there is none.
ipcMain.handle('file:frame', (_e, url, seconds) => (picked.has(url) ? downloader.frameAt(url, Number(seconds) || 0) : ''));

// A new link stops the yt-dlp still fetching the previous one in the same link bar (slot).
const infoHolds = {};
const stopInfo = (slot) => {
  if (!infoHolds[slot]) return;
  infoHolds[slot].stopped = true;
  infoHolds[slot].cancel?.();
};
// A bar was cleared while its link was being read.
ipcMain.on('info:cancel', (_e, slot) => stopInfo(slot));
ipcMain.handle('info:fetch', (_e, url, slot = 0) => {
  stopInfo(slot);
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
  for (const file of [r.result?.file, r.file, ...(r.result?.parts || []).map((p) => p.file)]) if (file) finished.add(file);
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
ipcMain.handle('history:saved', (_e, id) => store.savedCopy(id));
ipcMain.handle('history:redownload', async (e, id) =>
  lock.isLocked() ? { ok: false, error: 'History is locked.' } : notified(await jobs.redownload(id, sender(e)))
);
ipcMain.handle('history:clear', (_e, ids) => {
  if (lock.isLocked()) return [];
  jobs.clearHistory(Array.isArray(ids) ? ids : undefined); // the selected rows, else all; thumbnails stay until the next prune, for Undo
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
// The page a download came from, in the browser. By its row: the page cannot open any address it likes.
ipcMain.handle('history:open-page', (_e, id) => {
  const url = lock.isLocked() ? '' : store.find(id)?.url || '';
  return /^https?:\/\//i.test(url) && shell.openExternal(url.replace(/#item-\d+$/, ''));
});
ipcMain.handle('file:show', (_e, file) => known(file) && shell.showItemInFolder(file));
ipcMain.handle('file:open', (_e, file) => (known(file) ? shell.openPath(file) : 'This file is not in the list.'));

// "Play here": the names of a download's files, which the page then loads as vs-media:// (media.js).
ipcMain.handle('media:files', (_e, id) => require('./media').names(id));
// "Trim or edit…": a saved file loaded as if it was picked with Files.
ipcMain.handle('file:edit', (_e, file) => (known(file) && fs.existsSync(file) && fs.statSync(file).isFile() ? pickedFile(file) : null));
// "Find the file…": a download whose file was moved outside the app points to it again.
ipcMain.handle('history:locate', (e, id) =>
  wrap(async () => {
    unlockedOnly();
    const entry = store.find(id);
    if (!entry?.file) throw new Error('This download is no longer in the list.');
    const folder = entry.format === 'slideshow';
    const ext = path.extname(entry.file).slice(1).toLowerCase();
    const dir = fs.existsSync(path.dirname(entry.file)) ? path.dirname(entry.file) : settings.get().saveDir;
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: `Find "${path.basename(entry.file)}"`, defaultPath: dir, properties: [folder ? 'openDirectory' : 'openFile'], ...(!folder && { filters: [{ name: ext.toUpperCase(), extensions: [ext] }] }) });
    const file = r.filePaths?.[0];
    if (r.canceled || !file) return {};
    if (!folder && path.extname(file).slice(1).toLowerCase() !== ext) throw new Error(`Choose the ${ext.toUpperCase()} file of this download.`);
    if (store.all().some((h) => h.id !== id && h.file === file)) throw new Error('This file is in the list already, as another download.');
    store.patch(id, { file });
    return { history: store.list() };
  })
);

// Settings > Move to another device (backup.js): the settings and history as one file, with the history's pictures.
const backup = require('./backup');
ipcMain.handle('backup:export', (e) =>
  wrap(async () => {
    const text = backup.make(await thumbs.asData(store.all()));
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath: path.join(app.getPath('documents'), backup.fileName()), filters: [{ name: 'Media Saver backup', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return {};
    await fs.promises.writeFile(r.filePath, text).catch(() => {
      throw new Error('The file could not be saved there. Choose another folder.');
    });
    return { saved: path.basename(r.filePath) };
  })
);
let imported = null; // how many downloads the last import added, for the page once it has started anew
ipcMain.handle('backup:import', (e, text) =>
  wrap(async () => {
    if (jobs.active()) throw new Error('Wait until your downloads have ended.');
    const r = backup.read(text);
    for (const [id, url] of r.thumbs) store.patch(id, { thumb: await thumbs.save(id, url) });
    if (r.saveDir && r.saveDir !== settings.get().saveDir && (await isThere(r.saveDir))) useFolder(r.saveDir);
    settings.flush();
    imported = r.added;
    setTimeout(() => e.sender.isDestroyed() || e.sender.reload()); // the page starts anew with the new settings
    return {};
  })
);
ipcMain.handle('backup:imported', () => {
  const n = imported;
  imported = null;
  return n;
});

// The file itself on the clipboard, or dragged out of the window into a folder or a chat.
const there = (file) => known(file) && fs.existsSync(file);
ipcMain.handle('file:copy', (_e, file) => there(file) && copyFile(file));
ipcMain.handle('file:drag', (e, file) => {
  if (!there(file)) return;
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png')).resize({ width: 48, height: 48, quality: 'best' });
  e.sender.startDrag({ file, icon });
});

// Quitting mid-download pauses it, so it shows as Interrupted with Resume on the next launch. On will-quit: a quit
// canceled at its question (main.js) leaves the download running.
app.on('will-quit', () => jobs.pause());
// Up next (the page's queue), kept for the next start.
ipcMain.on('queue:save', (_e, list) => queue.saveWaiting(list));
ipcMain.handle('queue:waiting', () => queue.waiting());
// The tray menu's Pause or Resume, as the page's button is now.
ipcMain.on('tray:pause', (_e, label) => tray.setPause(label));

module.exports = { openSaveFolder };
