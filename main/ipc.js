const { app, ipcMain, dialog, shell, nativeImage, clipboard, BrowserWindow } = require('electron');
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
const reach = require('./reach');
const appWindow = require('./app-window');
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
reach.onBack(() => appWindow.get()?.webContents.send('tray:command', 'files')); // its rows no longer say "missing"
ipcMain.handle('settings:get', async () => {
  await reach.ask(store.known().map((h) => h.file)); // a network drive that is off must not hold the window
  return { saveDir: settings.get().saveDir, history: store.list() };
});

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
// Signing in inside the app (sign-in.js), site by site; more sites can be added.
const siteKnown = (site) => cookies.state().list.some((x) => x.site === site);
ipcMain.handle('cookies:sign-in', async (_e, site) => ({ saved: siteKnown(site) && (await require('./sign-in').signIn(site)), state: cookies.state() }));
ipcMain.handle('cookies:sign-out', (_e, site, forget) => cookies.dropSite(site, !!forget));
ipcMain.handle('cookies:add-site', (_e, text) => wrap(async () => ({ state: cookies.addSite(String(text)) })));
ipcMain.handle('prefs:set', (_e, patch) =>
  wrap(async () => {
    // The keys are taken first: another program may have them.
    if (typeof patch.hotkey === 'string' && !hotkey.set(patch.hotkey)) {
      hotkey.set(prefs.get().hotkey);
      throw new Error('These keys are used by another program. Choose others.');
    }
    return { prefs: prefs.set(patch) };
  })
);
// Settings > Shortcut that works anywhere: not while its new keys are being pressed there.
const hotkey = require('./hotkey');
ipcMain.on('hotkey:hold', (_e, on) => hotkey.set(on ? '' : prefs.get().hotkey));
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
// Several files at once come back as { files }.
ipcMain.handle('file:pick', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Videos, pictures and sounds', extensions: PICKABLE }, { name: 'All files', extensions: ['*'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return r.filePaths.length > 1 ? { files: r.filePaths.map(pickedFile) } : pickedFile(r.filePaths[0]);
});
function pickedFile(file) {
  const url = pathToFileURL(file).href;
  picked.add(url);
  return { url, name: path.basename(file) };
}
// A text file's text: Notepad's "Unicode" (UTF-16) starts with a mark that says so.
const textOf = (bytes) => new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8').decode(bytes);
// Files dropped on the window count as picked: { files } (folders and what is no file left out), or the text of a dropped
// text file (a list of links): { text }; { folder: true } for a folder alone. null for none of these.
ipcMain.handle('file:drop', async (_e, files) => {
  let folder = false;
  const real = (Array.isArray(files) ? files : []).filter((f) => {
    try {
      const stat = typeof f === 'string' && f && fs.statSync(f);
      folder ||= !!stat && stat.isDirectory();
      return stat && stat.isFile();
    } catch {
      return false;
    }
  });
  if (real.length && real.every((f) => /\.(txt|csv)$/i.test(f) && fs.statSync(f).size < 2e6)) return { text: (await Promise.all(real.map(async (f) => textOf(await fs.promises.readFile(f))))).join('\n') };
  return real.length ? { files: real.map(pickedFile) } : folder ? { folder } : null;
});
// One of many files or links in the form's list: its name, picture and length.
const mayRead = (url) => !/^file:/i.test(url) || picked.has(url) || !!queue.infoOf(url);
ipcMain.handle('row:info', (_e, url) => wrap(async () => (mayRead(url) ? downloader.glance(url) : {})));

// One picture of a picked video at a time in seconds, for the clip bar; '' when there is none.
ipcMain.handle('file:frame', (_e, url, seconds) => (mayRead(url) ? downloader.frameAt(url, Number(seconds) || 0) : ''));
// The same, larger, of the loaded video, also of a link: for Crop or turn and subtitles in the picture.
ipcMain.handle('video:picture', (_e, url, seconds) => (mayRead(url) ? downloader.pictureAt(url, Number(seconds) || 0, app.getPath('temp')) : ''));
// "Find what is said": the loaded video's subtitles in one language.
ipcMain.handle('video:words', (_e, url, track) => wrap(async () => ({ cues: await downloader.words(String(url), { code: String(track?.code), auto: !!track?.auto }, app.getPath('temp')) })));
// Audio > Plain text: the same as text, to copy.
ipcMain.handle('video:text', (_e, url, track) => wrap(async () => ({ text: await downloader.text(String(url), { code: String(track?.code), auto: !!track?.auto }, app.getPath('temp')) })));
// "Listen" next to Remove music: five seconds of the loaded video without its music.
let sampling = null;
ipcMain.handle('music:sample', (e, url, at, lang) =>
  wrap(async () => {
    if (store.all().some((h) => h.status === 'downloading' && h.opts?.music)) throw new Error('A download is removing music now. Listen once it has ended.');
    sampling?.cancel();
    const job = (sampling = downloader.sample(url, Number(at) || 0, { dir: app.getPath('temp'), reset: prefs.get().musicReset, lang: String(lang || ''), onProgress: (p) => e.sender.isDestroyed() || e.sender.send('music:sample-progress', p) }));
    return { sound: await job.promise.finally(() => sampling === job && (sampling = null)) };
  })
);
ipcMain.on('music:stop-sample', () => sampling?.cancel());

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
  if (!mayRead(url)) return { ok: false, error: 'This file was moved or deleted. Choose it again with Files.' };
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
// A file on this device that was not read yet (a clip or picture from the player) is read as the download starts.
const fileInfo = (url) => (/^file:/i.test(url) && mayRead(url) ? { id: url, title: path.parse(decodeURIComponent(new URL(url).pathname)).name } : null);
const joinable = (opts) => !opts?.join || opts.join.every(mayRead);
// The folder of a download that may have waited in Up next: the one it was queued for, else the current one. Only one chosen here.
async function folderFor(dir) {
  const now = settings.get().saveDir;
  await reach.ask([now, dir], 10000); // a disk that sleeps needs a while to start up
  return dir !== now && recentDirs().includes(dir) && !jobs.folderError(dir) ? dir : now;
}
ipcMain.handle('download:start', async (e, url, opts, dir) => (joinable(opts) ? notified(await jobs.start(url, opts, sender(e), fileInfo(url), await folderFor(dir))) : { ok: false, error: 'A file to join was moved or deleted.' }));
// A live stream's recording, by its history id: saved as it is, or thrown away.
ipcMain.on('record:stop', (_e, id) => jobs.stop(id));
ipcMain.on('record:cancel', (_e, id) => jobs.drop(id));
ipcMain.handle('download:resume', async (e, id) => {
  await reach.ask([store.find(id)?.dir], 10000);
  return notified(await jobs.resume(id, sender(e)));
});
ipcMain.handle('download:pause', () => batch.pause() || jobs.pause());
ipcMain.handle('download:cancel', () => (batch.cancel(), jobs.cancel()));
ipcMain.handle('download:batch', async (e, items, opts, dir) => notified(await batch.run(items.filter((v) => mayRead(v.url)), opts, sender(e), { dir: await folderFor(dir) })));
ipcMain.handle('download:batch-resume', () => batch.resume());
// Crash recovery: a playlist queue saved before an unexpected close.
ipcMain.handle('queue:state', () => batch.saved());
ipcMain.handle('queue:resume', async (e) => {
  await reach.ask([queue.get()?.dir], 10000);
  return notified(await batch.restore(sender(e)));
});
ipcMain.handle('queue:discard', () => batch.discardSaved());
ipcMain.handle('playlist:more', (_e, url, offset) => wrap(() => downloader.fetchMore(url, offset)));
ipcMain.handle('download:discard', (_e, id) => {
  if (store.find(id)?.status === 'paused') indicator.finish({ cancelled: true }); // the taskbar no longer shows it paused
  return jobs.discard(id);
});

ipcMain.handle('history:downloaded', (_e, ids, format, pick, opts) => store.downloaded(ids, format, pick, opts));
ipcMain.handle('history:saved', (_e, id) => store.savedCopy(id));
ipcMain.handle('history:redownload', async (e, id, dir) =>
  lock.isLocked() ? { ok: false, error: 'History is locked.' } : notified(await jobs.redownload(id, sender(e), await folderFor(dir)))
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
    if (!entry?.file) throw new Error('This download is no longer in the list.');
    if (reach.isGone(entry.file) || !fs.existsSync(entry.file)) store.renameMissing(id, name);
    else store.patch(id, { file: renameDownload(entry.file, name, store.hasFile), renamed: undefined });
    return { history: store.list() };
  })
);
// Removes a history row; with deleteFile the file goes to the trash (recoverable) first. A row removed
// on its own can be put back ("Undo"), so its thumbnail stays until the next prune.
ipcMain.handle('history:delete', (_e, id, deleteFile) =>
  wrap(async () => {
    unlockedOnly();
    const entry = store.find(id);
    if (!deleteFile) return { undo: store.removeWithUndo(id), history: store.list() };
    // A file that is gone already (moved or deleted meanwhile) only loses its row.
    if (entry?.file && fs.existsSync(entry.file)) {
      const subtitles = subtitlesOf(entry.file).filter((f) => !store.hasFile(f)); // listed before the video goes; not those saved by themselves
      await shell.trashItem(entry.file).catch(() => {
        throw new Error(process.platform === 'win32' ? 'The file could not be moved to the Recycle Bin. It may be open in another app, or its drive (a network or USB one) has no Recycle Bin: then delete it in its folder.' : 'The file could not be moved to the trash. It may be open in another app, or its drive has no trash.');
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
// '' or why not, as openPath answers.
ipcMain.handle('file:show', (_e, file) => (!known(file) || !fs.existsSync(file) ? 'This file is not there.' : (shell.showItemInFolder(file), '')));
ipcMain.handle('file:open', (_e, file) => (known(file) ? shell.openPath(file) : 'This file is not in the list.'));

// "Play here": the names of a download's files, which the page then loads as vs-media:// (media.js).
ipcMain.handle('media:files', (_e, id) => require('./media').names(id));
ipcMain.handle('media:subtitles', (_e, id) => require('./media').subtitles(id).catch(() => []));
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
    store.patch(id, { file, renamed: undefined });
    return { history: store.list() };
  })
);

// "Move to folder…": dir is one of the folders used last, or none to choose one. Resolves { moved, folder, failed: [why] }
// with the new list; {} when no folder was chosen.
const { moveDownload } = require('./move-file');
ipcMain.handle('history:move', (e, ids, dir) =>
  wrap(async () => {
    unlockedOnly();
    let to = recentDirs().includes(dir) ? dir : null;
    if (!to) {
      const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Move to', buttonLabel: 'Move here', properties: ['openDirectory', 'createDirectory'], defaultPath: settings.get().saveDir });
      if (r.canceled || !r.filePaths[0]) return {};
      to = r.filePaths[0];
    }
    if (!(await isThere(to))) throw new Error('That folder is no longer there.');
    let moved = 0;
    const failed = [];
    for (const id of ids) {
      const entry = store.find(id);
      try {
        if (!entry?.file || !fs.existsSync(entry.file)) throw new Error('The file was moved or deleted.');
        const file = await moveDownload(entry.file, to, store.hasFile);
        store.patch(id, { file });
        moved++;
      } catch (err) {
        failed.push(err.message);
      }
    }
    if (moved) settings.save({ recentDirs: [...new Set([settings.get().saveDir, to, ...recentDirs()])].slice(0, 5) }); // offered next time
    return { moved, failed, folder: path.basename(to) || to, history: store.list() };
  })
);

// "MP3 details…": what a saved MP3 says about itself, read and changed. picture: a new cover as a JPEG data: URL, or ''.
const mp3Edit = require('../downloader/mp3-edit');
const mp3Of = (id) => {
  unlockedOnly();
  const entry = store.find(id);
  if (!/\.mp3$/i.test(entry?.file || '') || !fs.existsSync(entry.file)) throw new Error('The file was moved or deleted.');
  return entry.file;
};
ipcMain.handle('mp3:read', (_e, id) => wrap(async () => ({ details: await mp3Edit.readDetails(mp3Of(id)) })));
ipcMain.handle('mp3:write', (_e, id, details, picture) =>
  wrap(async () => {
    const file = mp3Of(id);
    const cover = /^data:image\/jpeg;base64,/.test(picture || '') ? path.join(app.getPath('temp'), `media-saver-cover-${process.pid}.jpg`) : '';
    try {
      if (cover) await fs.promises.writeFile(cover, Buffer.from(picture.split(',')[1], 'base64'));
      await mp3Edit.writeDetails(file, details, cover);
    } finally {
      if (cover) await fs.promises.rm(cover, { force: true }).catch(() => {});
    }
    if (cover) store.patch(id, { thumb: (await thumbs.save(`${id}-${Date.now()}`, picture)) || store.find(id).thumb }); // another name: the page keeps pictures by it
    return { history: store.list() };
  })
);

// "Use as thumbnail" in the player: the picture of a saved video at a second becomes its row's.
const { frame } = require('../downloader/ffmpeg');
const { SQUARE } = require('../downloader/speed-args');
ipcMain.handle('history:thumb', (_e, id, at) =>
  wrap(async () => {
    unlockedOnly();
    const file = store.find(id)?.file;
    if (!file || !there(file)) throw new Error('The file was moved or deleted.');
    const seconds = String(Math.max(0, (Number(at) || 0) - 0.002)); // just before it, so that ffmpeg takes this one
    const picture = await frame(file, ['-ss', seconds, '-i', file, '-map', '0:V:0', '-frames:v', '1', '-vf', `${SQUARE},scale=w='min(640,iw)':h='min(640,ih)':force_original_aspect_ratio=decrease`, '-q:v', '4']);
    const thumb = picture && (await thumbs.save(`${id}-${Date.now()}`, picture)); // another name: the page keeps pictures by it
    if (!thumb) throw new Error('This picture could not be used. Try another one.');
    store.patch(id, { thumb });
    return { history: store.list() };
  })
);

// "Send to your phone…" (phone-share.js): while its window is open.
const phone = require('./phone-share');
ipcMain.handle('phone:share', (e, id) =>
  wrap(async () => {
    unlockedOnly();
    const entry = store.find(id);
    if (!entry?.file || !fs.existsSync(entry.file)) throw new Error('The file was moved or deleted.');
    const files = fs.statSync(entry.file).isDirectory() ? fs.readdirSync(entry.file).sort().map((n) => path.join(entry.file, n)).filter((f) => fs.statSync(f).isFile()) : [entry.file];
    return { shared: await phone.share(files, (state) => e.sender.isDestroyed() || e.sender.send('phone:state', state)) };
  })
);
ipcMain.on('phone:stop', () => phone.stop());

// "Open with…", and the bookmark for "One click from your browser".
ipcMain.handle('file:open-with', (e, file) => (there(file) ? require('./open-with').openWith(file, BrowserWindow.fromWebContents(e.sender)) : 'This file was moved or deleted.'));
const browserLink = require('./browser-link');
ipcMain.handle('browser:bookmark', async () => {
  browserLink.register();
  await clipboard.writeText(browserLink.BOOKMARK);
  return true;
});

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
    if (jobs.any()) throw new Error('Wait until your downloads have ended.');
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
app.on('will-quit', () => jobs.quit());
// Up next (the page's queue), kept for the next start.
ipcMain.on('queue:save', (_e, list) => queue.saveWaiting(list));
ipcMain.handle('queue:waiting', () => queue.waiting());
// The tray menu's Pause or Resume, as the page's button is now.
// running: whether one runs at all (the taskbar's Cancel).
const taskbar = require('./taskbar');
ipcMain.on('tray:pause', (_e, label, running) => (tray.setPause(label), taskbar.buttons(['Pause', 'Resume'].includes(label) ? label : '', !!running)));

module.exports = { openSaveFolder };
