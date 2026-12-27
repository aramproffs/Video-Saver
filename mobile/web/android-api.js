// window.api for Android: the Android counterpart of main/ipc.js + main/preload.js. The calls are
// answered by the same shared modules as on desktop (main/ jobs, batch, history, prefs, PIN lock,
// queue; downloader/), bundled into www/ by scripts/build-www.js. Only storage actions (rename,
// delete, open, folder) go through the native VideoFiles plugin.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { applyTheme, normalize } from '../../renderer/lib/theme.js';
import { App } from '@capacitor/app';
import * as downloader from '../../downloader/index.js';
import { sanitize, bare } from '../../downloader/filename.js';
import * as settings from './host/settings.js';
import { VideoFiles, fileState, refresh, workFiles } from './host/files.js';
import * as thumbs from './host/thumbs.js';
import { engineInit, VideoEngine, updateEngine, engineVersion } from './engine.js';
import { needsUpdate } from '../../downloader/errors.js';
import cookies from '../../downloader/cookies.js';
import { customName } from '../../main/sound-file.js';
import prefs from '../../main/prefs.js';
import backup from '../../main/backup.js';
import store from '../../main/history-store.js';
import jobs from '../../main/jobs.js';
import batch from '../../main/batch.js';
import queue from '../../main/queue-store.js';
import lock from '../../main/history-lock.js';
import notifications from '../../main/notifications.js';
import * as background from './background.js';
import network from './host/network.js';
import { cuesOf } from '../../downloader/cues.js';
import mp3Edit from '../../downloader/mp3-edit.js';
import './back-button.js';
import './sheet-swipe.js';
import * as links from './links.js';
import { checkForUpdate } from './updates.js';

// Errors travel as values, as on desktop (`update`: an engine update may fix it).
const wrap = (fn) => fn().then((value) => ({ ok: true, ...value }), (e) => ({ ok: false, error: e.message, detail: e.detail, cancelled: !!e.cancelled, update: needsUpdate(e.message) }));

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
  if (jobs.any()) return;
  const keep = store.all().filter((h) => h.status !== 'done').flatMap((h) => [h.marker, ...(h.own || [])]).filter(Boolean); // own: also finished files that wait to be moved (jobs.js)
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
let needsFolder = false; // Android 7 to 9: an app may save only into a folder that was picked
engineInit.then((r) => (needsFolder = !!r.needsFolder), () => {});
const folderLabel = () => settings.get().androidFolder?.label || (needsFolder ? 'Not chosen yet' : 'Downloads/Media Saver');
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
// live: it records a live stream.
const job = async (call, title, live) => {
  await ready;
  if (needsFolder && !settings.get().androidFolder) return withHistory({ ok: false, error: 'Choose a save folder first.', field: 'folder', title });
  await background.askNotifications();
  background.begin(title, live);
  const r = await call();
  for (const f of r.result?.parts || [r.result]) if (f?.uri) finished.set(f.file, f.uri);
  await cleanWork();
  background.end(r);
  notifications.notifyResult(r);
  return withHistory(r);
};
background.addPhoneSettings();
background.addBatterySetting();
setTimeout(checkForUpdate, 3000); // after start-up, so it never covers a shared link being opened

const infoHolds = {};
const stopInfo = (slot) => {
  if (!infoHolds[slot]) return;
  infoHolds[slot].stopped = true;
  infoHolds[slot].cancel?.();
};
// Files picked in this session: one may still be shown. Picks a history entry (Re-download, Resume) or Up next still uses
// are kept, as well as this session's and the last 3.
const picks = [];
const pickOf = (url) => url?.match(/\/picked\/(\d+)\//)?.[1];
const keptPicks = () => [...store.all().map((h) => pickOf(h.url)), ...queue.waiting().flatMap((j) => [j.save.url, ...(j.save.opts?.join || []), ...(j.save.items || []).map((x) => x.url)]).map(pickOf), ...picks].filter(Boolean);
const fileInfo = (url) => (/^file:/i.test(url) ? { id: url, title: decodeURIComponent(url.split('/').pop()).replace(/\.[^.]+$/, '') } : null); // one not read yet
function picked(r) {
  if (r.files) return { files: r.files.map(picked) };
  if (!r.path) return null;
  picks.push(pickOf(r.path));
  return { url: `file://${r.path.split('/').map(encodeURIComponent).join('/')}`, name: r.name };
}

// Subtitles that are a download of their own: they stay when the video of that name is deleted or renamed.
const ownSubtitles = (id) => store.all().filter((h) => h.id !== id && /\.srt$/i.test(h.file || '')).map((h) => h.file.slice(h.file.lastIndexOf('/') + 1));

const unlockedOnly = () => {
  if (lock.isLocked()) throw new Error('History is locked.');
};
let sampling = null; // "Listen" next to Remove music
let onSample = () => {};
async function mp3Copy(id) {
  const uri = store.find(id)?.uri;
  if (!uri) throw new Error('The file was moved or deleted.');
  return (await VideoFiles.copySaved({ uri, keep: keptPicks() })).path;
}

window.api = {
  getSettings: async () => (await ready, { saveDir: folderLabel(), history: await history() }),
  setTheme: async (theme) => settings.save({ theme: normalize(theme) }).theme,
  getPrefs: async () => prefs.get(),
  setPrefs: (patch) => wrap(async () => ({ prefs: prefs.set(patch) })).finally(() => (background.prefsChanged(), network.prefsChanged())),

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
  pickFile: async () => picked(await VideoFiles.pickFile({ keep: keptPicks() })),
  // "Trim or edit…": a saved file, copied the same way.
  editFile: async (file) => {
    const uri = entryOf(file)?.uri || finished.get(file);
    return uri ? picked(await VideoFiles.copySaved({ uri, keep: keptPicks() })) : null;
  },

  // A new link stops the yt-dlp still fetching the previous one in the same link bar (slot).
  cancelInfo: stopInfo, // a bar was cleared while its link was being read
  fetchInfo: (url, slot = 0) => {
    stopInfo(slot);
    const hold = (infoHolds[slot] = {});
    return wrap(async () => ({ info: await downloader.fetchInfo(url, hold) }));
  },
  rowInfo: (url) => wrap(() => downloader.glance(url)), // one of many files or links: name, picture, length
  // One picture of a picked video at a time in seconds, for the clip bar.
  frameAt: (url, seconds) => downloader.frameAt(url, seconds),
  // The same, larger, of the loaded video, also of a link; its subtitles in one language; five seconds of it without its music.
  pictureAt: (url, seconds) => downloader.pictureAt(url, Number(seconds) || 0, settings.get().saveDir),
  words: (url, track) => wrap(async () => ({ cues: await downloader.words(String(url), { code: String(track?.code), auto: !!track?.auto }, settings.get().saveDir) })),
  videoText: (url, track) => wrap(async () => ({ text: await downloader.text(String(url), { code: String(track?.code), auto: !!track?.auto }, settings.get().saveDir) })),
  musicSample: (url, at, lang) =>
    wrap(async () => {
      if (store.all().some((h) => h.status === 'downloading' && h.opts?.music)) throw new Error('A download is removing music now. Listen once it has ended.');
      sampling?.cancel();
      const job = (sampling = downloader.sample(url, Number(at) || 0, { dir: settings.get().saveDir, reset: prefs.get().musicReset, lang: String(lang || ''), onProgress: (p) => onSample(p) }));
      return { sound: await job.promise.finally(() => sampling === job && (sampling = null)) };
    }),
  stopSample: () => sampling?.cancel(),
  onSample: (cb) => (onSample = cb),

  // "Play here": a download's files, by its row; none while the history is locked. mediaSrc: one of them for the player.
  mediaFiles: async (id) => {
    const h = lock.isLocked() ? null : store.find(id);
    if (!h?.uris) return h?.uri ? [h.file] : [];
    const { files } = await VideoFiles.stat({ uris: h.uris, names: true }).catch(() => ({ files: [] })); // a post may hold videos too
    return h.uris.map((_u, i) => files[i]?.name || `${i}.${h.opts?.imageFormat === 'png' ? 'png' : 'jpg'}`);
  },
  mediaSrc: (id, page) => {
    const h = store.find(id);
    return Capacitor.convertFileSrc(h.uris?.[page] || h.uri);
  },
  mediaSubtitles: async (id) => {
    const uri = lock.isLocked() ? '' : store.find(id)?.uri;
    if (!uri) return [];
    const { files = [], tracks = [] } = await VideoFiles.subtitles({ uri });
    return [...files.map((f) => ({ code: f.code, cues: cuesOf(f.srt) })), ...tracks].filter((t) => t.cues.length);
  },

  // "MP3 details…": the saved file is copied, changed and written back, since ffmpeg cannot work on it where it is.
  readMp3: (id) =>
    wrap(async () => {
      unlockedOnly();
      return { details: await mp3Edit.readDetails(await mp3Copy(id)) };
    }),
  writeMp3: (id, details, picture) =>
    wrap(async () => {
      unlockedOnly();
      const copy = await mp3Copy(id);
      const cover = /^data:image\/jpeg;base64,/.test(picture || '') ? await thumbs.save(`${id}-${Date.now()}`, picture) : '';
      await mp3Edit.writeDetails(copy, details, cover || '');
      await VideoFiles.replace({ uri: store.find(id).uri, path: copy });
      if (cover) store.patch(id, { thumb: cover });
      return { history: await history() };
    }),
  onProgress: (cb) => listeners.add(cb),
  download: (url, opts) => job(() => jobs.start(url, opts, send, fileInfo(url)), (downloader.infoOf(url) || queue.infoOf(url) || fileInfo(url))?.title, !!downloader.infoOf(url)?.live),
  // A live stream's recording, by its history id: saved as it is, or thrown away.
  stopRecording: (id) => jobs.stop(id),
  cancelRecording: (id) => jobs.drop(id),
  resume: (id) => job(() => jobs.resume(id, send), store.find(id)?.title, !!store.find(id)?.opts?.live),
  pause: async () => batch.pause() || jobs.pause(),
  cancel: async () => (batch.cancel(), jobs.cancel()),
  discard: async (id) => {
    if (store.find(id)?.status === 'paused') background.dropped();
    jobs.discard(id);
    await cleanWork();
    return history();
  },
  downloadBatch: (items, opts) => job(() => batch.run(items, opts, send), `List: ${items.length} ${items.length === 1 ? 'item' : 'items'}`),
  resumeBatch: async () => batch.resume(),
  saveUpNext: (list) => queue.saveWaiting(list), // Up next, kept for the next start
  savedUpNext: async () => queue.waiting(),
  savedQueue: async () => (await ready, batch.saved()),
  resumeQueue: () => job(() => batch.restore(send), 'List download'),
  discardQueue: async () => (batch.discardSaved(), await cleanWork(), history()),
  playlistMore: (url, offset) => wrap(() => downloader.fetchMore(url, offset)),

  downloaded: async (ids, format, pick, opts) => {
    const asked = new Set(ids);
    await refresh(store.known().filter((h) => asked.has(h.videoId))).catch(() => {});
    return store.downloaded(ids, format, pick, opts);
  },
  savedCopy: async (id) => {
    await refresh(store.all().filter((h) => h.videoId === id)).catch(() => {});
    return store.savedCopy(id);
  },
  redownload: (id) => (lock.isLocked() ? Promise.resolve({ ok: false, error: 'History is locked.' }) : job(() => jobs.redownload(id, send), store.find(id)?.title)),
  clearHistory: async (ids) => {
    if (lock.isLocked()) return [];
    jobs.clearHistory(Array.isArray(ids) ? ids : undefined); // the selected rows, else all; thumbnails stay until the next prune, for Undo
    await cleanWork();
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
      if (!entry?.file) throw new Error('This download is no longer in the list.');
      await refresh([entry]).catch(() => {});
      if (!entry.uri || !fileState.get(entry.file)?.exists) {
        store.renameMissing(id, name);
        return { history: await history() };
      }
      const base = sanitize(name);
      if (!base) throw new Error('Enter a file name.');
      if (entry.uris) {
        // A slideshow: the folder of its images.
        const r = await VideoFiles.renameFolder({ uris: entry.uris, path: entry.file, name: base });
        store.patch(id, { file: r.file, uri: r.uris[0], uris: r.uris, renamed: undefined });
        return { history: await history() };
      }
      const ext = entry.file.slice(entry.file.lastIndexOf('.'));
      const r = await VideoFiles.rename({ uri: entry.uri, name: bare(base, ext.slice(1)) + ext, keep: ownSubtitles(id) });
      store.patch(id, { file: `${entry.file.slice(0, entry.file.lastIndexOf('/') + 1)}${r.name}`, uri: r.uri, renamed: undefined });
      return { history: await history() };
    }),
  // A row removed on its own can be put back ("Undo"), so its thumbnail stays until the next prune.
  deleteHistory: (id, deleteFile) =>
    wrap(async () => {
      unlockedOnly();
      if (!deleteFile) return { undo: store.removeWithUndo(id), history: await history() };
      const entry = store.find(id);
      // A slideshow's images were saved one by one (uris); the rest are one file.
      if (entry?.uri) {
        for (const uri of entry.uris || [entry.uri]) {
          await VideoFiles.delete({ uri, keep: ownSubtitles(id) }).catch(() => {
            throw new Error('The file could not be deleted. Delete it in your file manager.');
          });
        }
        if (entry.uris) await VideoFiles.deleteFolder({ uri: entry.uri, path: entry.file }).catch(() => {}); // the empty folder; other files keep it
      }
      store.remove(id);
      thumbs.prune([...store.all(), ...store.undoable()]); // rows an Undo may put back keep theirs
      return { history: await history() };
    }),
  undoDeleteHistory: async () => (lock.isLocked() ? [] : (store.undoRemove(), history())),

  // "Find the file…": a download whose file was moved points to it again.
  locateFile: (id) =>
    wrap(async () => {
      unlockedOnly();
      const entry = store.find(id);
      if (!entry?.file) throw new Error('This download is no longer in the list.');
      const ext = entry.file.split('.').pop().toLowerCase();
      const r = await VideoFiles.pickSaved({ mime: { mp4: 'video/*', mp3: 'audio/*', jpg: 'image/*', png: 'image/*', gif: 'image/*' }[ext] });
      if (!r.uri) return {};
      if (r.name.split('.').pop().toLowerCase() !== ext) throw new Error(`Choose the ${ext.toUpperCase()} file of this download.`);
      if (store.all().some((h) => h.id !== id && (h.uri === r.uri || h.file === r.path))) throw new Error('This file is in the list already, as another download.');
      store.patch(id, { file: r.path, uri: r.uri, renamed: undefined });
      return { history: await history() };
    }),

  // "Find all in a folder…": every missing file that is in the picked folder, by its name. That folder is then open to the
  // app for good, also for files it saved before it was installed anew, which Android hides from it.
  locateFolder: () =>
    wrap(async () => {
      unlockedOnly();
      const nameOf = (h) => h.file.slice(h.file.lastIndexOf('/') + 1);
      await refresh(store.all());
      const missing = store.all().filter((h) => h.status === 'done' && h.file && !fileState.get(h.file)?.exists);
      const r = await VideoFiles.findInFolder({ names: [...new Set(missing.map(nameOf))] });
      if (!r.files) return {};
      let found = 0;
      for (const h of missing) {
        const f = r.files.find((x) => x.name === nameOf(h) && !!x.uris === (h.format === 'slideshow'));
        const file = `${r.label}/${nameOf(h)}`;
        if (!f || store.all().some((x) => x.id !== h.id && x.file === file)) continue;
        store.patch(h.id, { file, uri: f.uri, ...(f.uris && { uris: f.uris }) });
        found++;
      }
      return { found, history: await history() };
    }),
  // "Use as thumbnail" in the player: the picture on screen, as a JPEG data: URL.
  setThumb: (id, _at, picture) =>
    wrap(async () => {
      unlockedOnly();
      const thumb = /^data:image\/jpeg;base64,/.test(picture || '') && (await thumbs.save(`${id}-${Date.now()}`, picture));
      if (!thumb) throw new Error('This picture could not be used. Try another one.');
      store.patch(id, { thumb });
      return { history: await history() };
    }),

  // Settings > Move to another device (main/backup.js).
  exportBackup: () =>
    wrap(async () => {
      await ready;
      const r = await VideoFiles.saveText({ name: backup.fileName(), text: backup.make(await thumbs.asData(store.all())) });
      return r.name ? { saved: r.name } : {};
    }),
  importBackup: (text) =>
    wrap(async () => {
      await ready;
      if (jobs.any()) throw new Error('Wait until your downloads have ended.');
      const r = backup.read(text);
      for (const [id, url] of r.thumbs) store.patch(id, { thumb: await thumbs.save(id, url) });
      sessionStorage.setItem('imported', r.added);
      setTimeout(() => location.reload()); // the page starts anew with the new settings
      return {};
    }),
  importedBackup: async () => {
    const n = sessionStorage.getItem('imported');
    sessionStorage.removeItem('imported');
    return n == null ? null : Number(n);
  },

  // The page a download came from, in the browser (or the site's app). Capacitor hands a link to another site to Android.
  openPage: async (id) => {
    const url = lock.isLocked() ? '' : store.find(id)?.url || '';
    if (/^https?:\/\//i.test(url)) Object.assign(document.createElement('a'), { href: url.replace(/#item-\d+$/, ''), target: '_blank', rel: 'noopener' }).click();
  },
  // The folder the file was saved in: a picked one is the tree its uri lies in, else it is Downloads/Media Saver.
  showFile: async (file) => {
    const uri = entryOf(file)?.uri || finished.get(file);
    const folder = uri ? uri.match(/^(content:\/\/[^/]+\/tree\/[^/]+)\//)?.[1] : settings.get().androidFolder?.uri;
    return VideoFiles.showFolder({ folder }).catch(() => {});
  },
  openFolder: async () => VideoFiles.showFolder({ folder: settings.get().androidFolder?.uri }).catch(() => {}), // Settings > Accessibility
  openFile: async (file) => {
    const uri = entryOf(file)?.uri || finished.get(file);
    return uri ? VideoFiles.open({ uri, name: file }).then(() => '', (e) => e.message) : 'This file is not in the list.';
  },
  openGallery: async (file) => {
    const uri = entryOf(file)?.uri || finished.get(file);
    return uri ? VideoFiles.open({ uri, name: file, gallery: true }).then(() => '', (e) => e.message) : 'This file is not in the list.';
  },
  // Android's share sheet, with the file (a slideshow: its images). True once it opened.
  shareFile: async (file) => {
    const entry = entryOf(file);
    const uris = entry?.uris || [entry?.uri || finished.get(file)].filter(Boolean);
    return !!uris.length && VideoFiles.share({ uris, name: file }).then(() => true, () => false);
  },
  thumbSrc: (file) => Capacitor.convertFileSrc(`file://${file}`),
  engineVersion,
  updateEngine: () => updateEngine(),
  // Sign-in cookies: signing in on the site's page (SignInActivity.kt), or a cookies.txt file (a phone's browsers do not
  // share theirs).
  cookieState: async () => cookies.state(),
  signIn: async (site) => {
    const r = await VideoEngine.signIn({ url: cookies.pageOf(site), site, signedIn: cookies.signedInCookie(site) || undefined }).catch(() => ({}));
    // Android tells a page's cookies only by name and value: they are kept for the whole site, for half a year.
    const rows = new Map();
    for (const line of Object.values(r.cookies || {}))
      for (const c of line.split('; ')) {
        const [name, ...value] = c.split('=');
        if (name) rows.set(name, { domain: name.startsWith('__Host-') ? `www.${site}` : `.${site}`, path: '/', secure: true, expires: Date.now() / 1000 + 180 * 86400, name, value: value.join('=') });
      }
    return { saved: rows.size > 0 && cookies.saveSite(site, [...rows.values()]), state: cookies.state() };
  },
  signOut: async (site, forget) => cookies.dropSite(site, !!forget),
  addSite: (text) => wrap(async () => ({ state: cookies.addSite(String(text)) })),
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
