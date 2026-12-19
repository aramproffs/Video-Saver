// window.api for Android: the Android counterpart of main/ipc.js + main/preload.js. The calls are
// answered by the same shared modules as on desktop (main/ jobs, batch, history, prefs, PIN lock,
// queue; downloader/), bundled into www/ by scripts/build-www.js. Only storage actions (rename,
// delete, open, folder) go through the native VideoFiles plugin.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { applyTheme, normalize } from '../../renderer/lib/theme.js';
import { App } from '@capacitor/app';
import * as downloader from '../../downloader/index.js';
import { sanitize } from '../../downloader/filename.js';
import * as settings from './host/settings.js';
import { VideoFiles, refresh, workFiles } from './host/files.js';
import * as thumbs from './host/thumbs.js';
import { engineInit, VideoEngine, updateEngine, engineVersion } from './engine.js';
import { needsUpdate } from '../../downloader/errors.js';
import cookies from '../../downloader/cookies.js';
import { customName } from '../../main/sound-file.js';
import prefs from '../../main/prefs.js';
import store from '../../main/history-store.js';
import jobs from '../../main/jobs.js';
import batch from '../../main/batch.js';
import lock from '../../main/history-lock.js';
import notifications from '../../main/notifications.js';
import * as background from './background.js';
import './back-button.js';
import './sheet-swipe.js';
import * as links from './links.js';
import { checkForUpdate } from './updates.js';

// Errors travel as values, as on desktop (`update`: an engine update may fix it).
const wrap = (fn) => fn().then((value) => ({ ok: true, ...value }), (e) => ({ ok: false, error: e.message, cancelled: !!e.cancelled, update: needsUpdate(e.message) }));

// Theme before the first paint (desktop does this in the preload). The page is drawn under the
// status and navigation bars (mobile.css paints them with --bg), so only their icons follow the theme.
const barStyle = () => SystemBars.setStyle({ style: document.documentElement.dataset.theme === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {});
new MutationObserver(barStyle).observe(document.documentElement, { attributeFilter: ['data-theme'] });
applyTheme(settings.get().theme);
barStyle();

// yt-dlp writes into the app's work folder. Leftovers (a crash, a canceled or discarded download) are
// cleared except the .part files of unfinished downloads, which Resume or Retry continue. Desktop
// deletes them in downloader.cleanup, which cannot list the folder here.
const cleanWork = () => {
  if (jobs.active()) return;
  const keep = store.all().filter((h) => h.status !== 'done').map((h) => h.marker).filter(Boolean);
  return VideoFiles.cleanWork({ keep }).catch(() => {});
};

workFiles.list = () => store.all().filter((h) => h.status !== 'done' && h.marker).map((h) => `${h.marker}.part`);

// Start-up. An engine that fails to start is reported by selfCheck; history and settings still open.
const ready = (async () => {
  const { workDir } = await engineInit.catch(() => ({ workDir: '' }));
  settings.save({ saveDir: workDir });
  store.migrate();
  thumbs.prune(store.all());
  await cleanWork();
})();

// History list with fresh "missing file" and size info (saved files are content URIs here).
const history = async () => {
  await refresh(store.all()).catch(() => {});
  return store.list();
};
const withHistory = async (r) => ({ ...r, history: await history() });
const folderLabel = () => settings.get().androidFolder?.label || 'Downloads/Media Saver';
const entryOf = (file) => store.all().find((h) => h.file === file);

const listeners = new Set();
const send = (p) => {
  background.progress(p);
  listeners.forEach((cb) => cb(p));
};
// Files saved in this session and their uris: the result's Open works also when they are not kept in the
// history ("Save downloads to history" off).
const finished = new Map();
// Runs a download call (after start-up) in the foreground service, with the ongoing notification,
// then the finished/failed notification from main/notifications.js, and attaches the fresh history.
const job = async (call, title) => {
  await ready;
  await background.askNotifications();
  background.begin(title);
  const r = await call();
  if (r.result?.uri) finished.set(r.result.file, r.result.uri);
  await cleanWork();
  background.end(r);
  notifications.notifyResult(r);
  return withHistory(r);
};
background.addBatterySetting();
setTimeout(checkForUpdate, 3000); // after start-up, so it never covers a shared link being opened

const infoHolds = {};

const unlockedOnly = () => {
  if (lock.isLocked()) throw new Error('History is locked.');
};

window.api = {
  getSettings: async () => (await ready, { saveDir: folderLabel(), history: await history() }),
  setTheme: async (theme) => settings.save({ theme: normalize(theme) }).theme,
  getPrefs: async () => prefs.get(),
  setPrefs: (patch) => wrap(async () => ({ prefs: prefs.set(patch) })).finally(background.prefsChanged),

  // Sounds: assets/sounds/ is listed at build time (scripts/build-www.js); playback is native, on the notification stream.
  soundFiles: async () => (await fetch('assets/sounds/files.json')).json(),
  saveCustomSound: (kind, name, bytes) =>
    wrap(async () => {
      const file = customName(kind, name, bytes.byteLength);
      await VideoEngine.saveSound({ name: file, data: Buffer.from(bytes).toString('base64') });
      return { prefs: prefs.set({ [`${kind}Sound`]: 'custom', [`${kind}Custom`]: file }) };
    }),
  removeCustomSound: (kind) =>
    wrap(async () => {
      await VideoEngine.removeSound({ kind });
      return { prefs: prefs.set({ [`${kind}Custom`]: '', ...(prefs.get()[`${kind}Sound`] === 'custom' && { [`${kind}Sound`]: 'default' }) }) };
    }),
  playSound: (src, volume) => VideoEngine.playSound({ ...(src.asset ? { asset: `assets/sounds/${src.asset}` } : src), volume }).catch(() => {}),
  playChannelSound: (volume) => VideoEngine.playSound({ volume }).catch(() => {}),
  openSoundSettings: () => VideoEngine.openSoundSettings(),

  // Paste button: the WebView may not read the clipboard, so the system is asked (VideoSharePlugin.kt).
  readClipboard: async () => (await links.VideoShare.readClipboard()).text,

  // System folder picker; the folder is remembered. Downloads then go there instead of Downloads/Media Saver.
  chooseFolder: async () => {
    const r = await VideoFiles.pickFolder();
    if (!r.uri) return null;
    settings.save({ androidFolder: r });
    return r.label;
  },

  // The Files button: the system file picker; the file is copied into app storage, where ffmpeg can read it.
  pickFile: async () => {
    // Picks a history entry still uses (Re-download, Resume) are kept, as well as the last 3.
    const keep = store.all().map((h) => h.url?.match(/\/picked\/(\d+)\//)?.[1]).filter(Boolean);
    const r = await VideoFiles.pickFile({ keep });
    return r.path ? { url: `file://${r.path.split('/').map(encodeURIComponent).join('/')}`, name: r.name } : null;
  },

  // A new link stops the yt-dlp still fetching the previous one in the same link bar (slot).
  fetchInfo: (url, slot = 0) => {
    infoHolds[slot]?.cancel?.();
    const hold = (infoHolds[slot] = {});
    return wrap(async () => ({ info: await downloader.fetchInfo(url, hold) }));
  },
  onProgress: (cb) => listeners.add(cb),
  download: (url, opts) => job(() => jobs.start(url, opts, send), downloader.infoOf(url)?.title),
  resume: (id) => job(() => jobs.resume(id, send), store.find(id)?.title),
  pause: async () => jobs.pause(),
  cancel: async () => (batch.cancel(), jobs.cancel()),
  discard: async (id) => (jobs.discard(id), await cleanWork(), history()),
  downloadBatch: (items, opts) => job(() => batch.run(items, opts, send), `List: ${items.length} ${items.length === 1 ? 'item' : 'items'}`),
  resumeBatch: async () => batch.resume(),
  savedQueue: async () => (await ready, batch.saved()),
  resumeQueue: () => job(() => batch.restore(send), 'List download'),
  discardQueue: async () => (batch.discardSaved(), await cleanWork(), history()),
  playlistMore: (url, offset) => wrap(() => downloader.fetchMore(url, offset)),

  downloaded: async (ids, format, pick) => (await refresh(store.all()).catch(() => {}), store.downloaded(ids, format, pick)),
  redownload: (id) => (lock.isLocked() ? Promise.resolve({ ok: false, error: 'History is locked.' }) : job(() => jobs.redownload(id, send), store.find(id)?.title)),
  clearHistory: async (ids) => {
    if (lock.isLocked()) return [];
    store.clear(Array.isArray(ids) ? ids : undefined); // the selected rows, else all; thumbnails stay until the next prune, for Undo
    return history();
  },
  undoClearHistory: async () => (lock.isLocked() ? [] : (store.undoClear(), history())),
  lockState: async () => lock.state(),
  unlockHistory: (pin) => wrap(async () => (lock.unlock(pin), { history: await history() })),
  lockHistory: async () => (lock.lock(), lock.state()),
  setPin: (pin, current) => wrap(async () => (lock.setPin(pin, current), { state: lock.state() })),
  removePin: (current) => wrap(async () => (lock.removePin(current), { state: lock.state() })),

  // Rename keeps the extension and uses the shared name rules; Android adds " (1)" if taken.
  renameHistory: (id, name) =>
    wrap(async () => {
      unlockedOnly();
      const entry = store.find(id);
      if (!entry?.uri) throw new Error('The file was moved or deleted.');
      if (entry.uris) throw new Error('A folder of slideshow images cannot be renamed here. Rename it in your file manager.');
      const ext = entry.file.slice(entry.file.lastIndexOf('.'));
      const base = sanitize(name);
      if (!base) throw new Error('Enter a file name.');
      const r = await VideoFiles.rename({ uri: entry.uri, name: base + ext });
      store.patch(id, { file: `${entry.file.slice(0, entry.file.lastIndexOf('/') + 1)}${r.name}`, uri: r.uri });
      return { history: await history() };
    }),
  // A row removed on its own can be put back ("Undo"), so its thumbnail stays until the next prune.
  deleteHistory: (id, deleteFile) =>
    wrap(async () => {
      unlockedOnly();
      if (!deleteFile) return store.removeWithUndo(id), { history: await history() };
      const entry = store.find(id);
      // A slideshow's images were saved one by one (uris); the rest are one file.
      if (entry?.uri) {
        for (const uri of entry.uris || [entry.uri]) {
          await VideoFiles.delete({ uri }).catch(() => {
            throw new Error('The file could not be deleted. Delete it in your file manager.');
          });
        }
      }
      store.remove(id);
      thumbs.prune([...store.all(), ...store.undoable()]); // rows an Undo may put back keep theirs
      return { history: await history() };
    }),
  undoDeleteHistory: async () => (lock.isLocked() ? [] : (store.undoRemove(), history())),

  showFile: async () => VideoFiles.showFolder({ folder: settings.get().androidFolder?.uri }).catch(() => {}),
  openFolder: async () => VideoFiles.showFolder({ folder: settings.get().androidFolder?.uri }).catch(() => {}), // Settings > Accessibility
  openFile: async (file) => {
    const uri = entryOf(file)?.uri || finished.get(file);
    return uri ? VideoFiles.open({ uri, name: file }).then(() => '', (e) => e.message) : 'This file is not in the list.';
  },
  thumbSrc: (file) => Capacitor.convertFileSrc(`file://${file}`),
  engineVersion,
  updateEngine: () => updateEngine(),
  // Sign-in cookies: a cookies.txt file only (a phone's browsers do not share theirs).
  cookieState: async () => cookies.state(),
  importBrowserCookies: async () => ({ ok: false, error: 'Import a cookies.txt file instead: browsers on Android do not share their cookies.' }),
  importCookieFile: (text) => wrap(async () => ({ state: cookies.save(String(text)) })),
  clearCookies: async () => cookies.clear(),
  // Start-up self-check (renderer/components/startup-check.js), like main/self-check.js on desktop.
  selfCheck: async () => [
    ...(await engineInit.then(() => [], (e) => [`Download engine missing: it could not be started (${e.message}). Reinstall Media Saver.`])),
    ...(settings.unreadable() ? ['Your saved settings could not be read, so default settings are used. A copy was kept.'] : []),
  ],
  appVersion: async () => (await App.getInfo()).version,
};
