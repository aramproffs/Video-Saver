// window.api for Android: the Android counterpart of main/ipc.js + main/preload.js. The calls are
// answered by the same shared modules as on desktop (main/ jobs, batch, history, prefs, PIN lock,
// queue; downloader/), bundled into www/ by scripts/build-www.js. Only storage actions (rename,
// delete, open, folder) go through the native VideoFiles plugin.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import * as downloader from '../../downloader/index.js';
import { sanitize } from '../../downloader/filename.js';
import * as settings from './host/settings.js';
import { VideoFiles, refresh } from './host/files.js';
import * as thumbs from './host/thumbs.js';
import { engineReady } from './engine.js';
import prefs from '../../main/prefs.js';
import store from '../../main/history-store.js';
import jobs from '../../main/jobs.js';
import batch from '../../main/batch.js';
import lock from '../../main/history-lock.js';
import notifications from '../../main/notifications.js';
import * as background from './background.js';
import './back-button.js';
import * as links from './links.js';
import { checkForUpdate } from './updates.js';

// Errors travel as values, as on desktop.
const wrap = (fn) => fn().then((value) => ({ ok: true, ...value }), (e) => ({ ok: false, error: e.message, cancelled: !!e.cancelled }));

// Theme before the first paint (desktop does this in the preload).
document.documentElement.dataset.theme = settings.get().theme;

// Start-up: yt-dlp writes into the app's work folder; leftovers from a crash are cleared except the
// .part files of paused/interrupted downloads, which Resume continues.
const ready = (async () => {
  const { workDir } = await engineReady;
  settings.save({ saveDir: workDir });
  store.migrate();
  thumbs.prune(store.all());
  const keep = store.all().map((h) => h.marker).filter(Boolean);
  await VideoFiles.cleanWork({ keep }).catch(() => {});
})();

// History list with fresh "missing file" and size info (saved files are content URIs here).
const history = async () => {
  await refresh(store.all()).catch(() => {});
  return store.list();
};
const withHistory = async (r) => ({ ...r, history: await history() });
const folderLabel = () => settings.get().androidFolder?.label || 'Downloads/Video Saver';
const entryOf = (file) => store.all().find((h) => h.file === file);

const listeners = new Set();
const send = (p) => {
  background.progress(p);
  listeners.forEach((cb) => cb(p));
};
// Runs a download call (after start-up) in the foreground service, with the ongoing notification,
// then the finished/failed notification from main/notifications.js, and attaches the fresh history.
const job = async (call, title) => {
  await ready;
  await background.askNotifications();
  background.begin(title);
  const r = await call();
  background.end(r);
  notifications.notifyResult(r);
  return withHistory(r);
};
background.addBatterySetting();
links.addLinkSetting();
setTimeout(checkForUpdate, 3000); // after start-up, so it never covers a shared link being opened
// "Desktop notifications" reads as plain "Notifications" on a phone.
document.querySelector('[data-pref="notifications"] + span').textContent = 'Notifications';

const unlockedOnly = () => {
  if (lock.isLocked()) throw new Error('History is locked.');
};

window.api = {
  getSettings: async () => (await ready, { saveDir: folderLabel(), history: await history() }),
  setTheme: async (theme) => settings.save({ theme: theme === 'dark' ? 'dark' : 'light' }).theme,
  getPrefs: async () => prefs.get(),
  setPrefs: (patch) => wrap(async () => ({ prefs: prefs.set(patch) })),

  // System folder picker; the folder is remembered. Downloads then go there instead of Downloads/Video Saver.
  chooseFolder: async () => {
    const r = await VideoFiles.pickFolder();
    if (!r.uri) return null;
    settings.save({ androidFolder: r });
    return r.label;
  },

  fetchInfo: (url) => wrap(async () => ({ info: await downloader.fetchInfo(url) })),
  onProgress: (cb) => listeners.add(cb),
  download: (url, opts) => job(() => jobs.start(url, opts, send), downloader.infoOf(url)?.title),
  resume: (id) => job(() => jobs.resume(id, send), store.find(id)?.title),
  pause: async () => jobs.pause(),
  cancel: async () => (batch.cancel(), jobs.cancel()),
  discard: async (id) => (jobs.discard(id), history()),
  downloadBatch: (items, opts) => job(() => batch.run(items, opts, send), `Playlist: ${items.length} videos`),
  resumeBatch: async () => batch.resume(),
  savedQueue: async () => (await ready, batch.saved()),
  resumeQueue: () => job(() => batch.restore(send), 'Playlist download'),
  discardQueue: async () => (batch.discardSaved(), history()),
  playlistMore: (url, offset) => wrap(() => downloader.fetchMore(url, offset)),

  downloaded: async (ids, format) => (await refresh(store.all()).catch(() => {}), store.downloaded(ids, format)),
  redownload: (id) => (lock.isLocked() ? Promise.resolve({ ok: false, error: 'History is locked.' }) : job(() => jobs.redownload(id, send), store.find(id)?.title)),
  clearHistory: async () => {
    if (lock.isLocked()) return [];
    store.clear();
    thumbs.prune(store.all());
    return history();
  },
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
      const ext = entry.file.slice(entry.file.lastIndexOf('.'));
      const base = sanitize(name);
      if (!base) throw new Error('Enter a file name.');
      const r = await VideoFiles.rename({ uri: entry.uri, name: base + ext });
      store.patch(id, { file: `${entry.file.slice(0, entry.file.lastIndexOf('/') + 1)}${r.name}`, uri: r.uri });
      return { history: await history() };
    }),
  deleteHistory: (id, deleteFile) =>
    wrap(async () => {
      unlockedOnly();
      const entry = store.find(id);
      if (deleteFile && entry?.uri) await VideoFiles.delete({ uri: entry.uri });
      store.remove(id);
      thumbs.prune(store.all());
      return { history: await history() };
    }),

  showFile: async () => VideoFiles.showFolder({ folder: settings.get().androidFolder?.uri }).catch(() => {}),
  openFile: async (file) => {
    const entry = entryOf(file);
    if (entry?.uri) await VideoFiles.open({ uri: entry.uri, name: file }).catch(() => {});
  },
  thumbSrc: (file) => Capacitor.convertFileSrc(`file://${file}`),
  engineVersion: async () => (await engineReady).version,
  appVersion: async () => (await App.getInfo()).version,
};
