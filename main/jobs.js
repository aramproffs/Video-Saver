const fs = require('fs');
const path = require('path');
const { fieldOf, needsUpdate } = require('../downloader/errors');
const downloader = require('../downloader');
const { withRetry } = require('../downloader/retry');
const store = require('./history-store');
const settings = require('./settings');
const thumbs = require('./thumbs');
const activity = require('./activity');
const prefs = require('./prefs');
const { publish } = require('./publish');
const queue = require('./queue-store');
const { hold: keepName } = require('../downloader/filename');
const network = require('./network');
const { isGone } = require('./reach');
const NO_NETWORK = 'No network connection. Check your connection and try again.'; // downloader/errors.js: waits until it is back
const running = new Map(); // history id -> what runs for it: one download, or several videos of a list (batch.js)
const recordings = new Set(); // ids among them of live streams, which run next to a download
const downloads = () => [...running.keys()].filter((id) => !recordings.has(id));
// Android: what a download saved but could not move to its folder (full, or gone), by history id: a retry only moves it, since the
// steps after the download, done again on a finished file, would change it twice.
const unmoved = new Map();

// Whether another unfinished download goes by this name now (an image and a video may share one): its partial files stay.
const shared = (entry, marker) => store.all().some((h) => h.id !== entry.id && h.marker === marker && h.dir === entry.dir && ['downloading', 'paused', 'interrupted'].includes(h.status));

// A file on this device (the Files button) is saved, not downloaded: `local` on a result picks the words for it.
const local = (entry) => /^file:/i.test(entry.url || '');

// Runs or resumes the download a history entry describes. Results come back as plain values for the renderer.
// many: another video of the list that runs.
async function run(entry, send, many = false) {
  const live = !many && /^mp[34]$/.test(entry.opts?.format || 'mp4') && (!!downloader.infoOf(entry.url)?.live || !!entry.opts?.live);
  let left = live && entry.left && entry.marker; // a recording the app was closed in, or whose last step failed: what there is of it is saved
  if (live) {
    const page = send;
    send = (p) => page({ ...p, recording: { id: entry.id, title: entry.title } }); // shown apart from the downloads
  }
  if (running.has(entry.id) || (!many && !live && downloads().length)) return { ok: false, error: 'Another download is running.' };
  store.update(entry.id, { status: 'downloading' });
  activity.change(1);
  let marker = entry.marker;
  let release = () => {};
  let saver = null; // a recording's stop()
  // One attempt. After a relaunch the video info is gone, so it is fetched first (inside the retry loop,
  // so being offline at that moment waits for the connection like any other network error).
  // Only on Wi-Fi (Android): without it, it waits as without a connection. Lost during the download, what there is stays and
  // it goes on later; the steps after it need no network.
  let stage = '';
  const tell = (p) => ((stage = p.stage || stage), send(p));
  const attempt = () => {
    if (unmoved.has(entry.id)) return { promise: Promise.resolve(unmoved.get(entry.id)), cancel() {}, pause() {} };
    if (!local(entry) && network.held()) return { promise: Promise.reject(new Error(NO_NETWORK)), cancel() {}, pause() {} };
    let j = null;
    let lost = false;
    stage = 'Starting';
    const forget = network.onLost(() => {
      if (lost || local(entry) || !j || !/(Starting|Downloading[^:]*|Recording)$/.test(stage)) return;
      if (saver) return saver(); // a recording is saved as far as it got
      lost = true;
      j.pause();
    });
    let stopped = false;
    const hold = { quick: true };
    // Info read over an hour ago for a photo post, sound or channel picture is read again: its file links expire.
    const promise = (left || (downloader.infoOf(entry.url) && !downloader.stale(entry.url)) ? Promise.resolve() : downloader.fetchInfo(entry.url, hold)).then((read) => {
      if (stopped) throw new Error('Stopped');
      if (!local(entry) && network.held()) throw new Error(NO_NETWORK);
      const v = downloader.infoOf(entry.url);
      if (!entry.opts?.channelImage && (read?.kind === 'playlist' || v?.kind === 'channel')) throw new Error('This link is a playlist, channel or profile. Load it by itself to choose its videos.');
      if (many && v?.live) throw new Error('This is a live stream. Load it by itself to record it.');
      if (v?.id && entry.videoId === entry.url) store.update(entry.id, { videoId: v.id }); // a pasted list's link, read just now
      // A resumed download keeps its first file name (entries from older versions had "[id]" markers), unless that
      // was taken meanwhile: what it left under the old one goes. `own`: the files it has made, for a cancel later.
      const base = marker && marker !== `[${entry.videoId}]` ? marker : undefined;
      j = left ? downloader.saveRecording({ ...entry, marker }, tell) : downloader.download(entry.url, base ? { ...entry.opts, base, own: store.find(entry.id)?.own } : entry.opts, entry.dir, tell, (own) => store.patch(entry.id, { own }));
      if (base && j.marker !== base && !shared(entry, base)) downloader.cleanup(entry.dir, base);
      if (j.marker !== marker) store.update(entry.id, { marker: (marker = j.marker) });
      release();
      release = keepName(entry.dir, j.marker); // so that no other one takes its name meanwhile
      saver = j.stop;
      return j.promise;
    }).catch((e) => {
      if (e.recorded) left = true;
      throw lost && e.paused ? new Error(NO_NETWORK) : e;
    }).finally(forget);
    const stop = () => (j ? null : ((stopped = hold.stopped = true), hold.cancel?.()));
    return { promise, cancel: () => (j ? j.cancel() : stop()), pause: () => (j ? j.pause() : stop()) };
  };
  const job = withRetry(attempt, { onStatus: send, isOnline: network.online, waitsFor: network.waitsFor });
  running.set(entry.id, { cancel: job.cancel, pause: job.pause, stop: () => saver?.() });
  if (live) recordings.add(entry.id);
  try {
    const result = await job.promise;
    // Android: publish moves each file to Downloads and sets its uri. parts: a video saved as its chapters.
    const files = result.parts || [result];
    for (const [i, f] of files.entries()) {
      try {
        await publish(f);
      } catch (e) {
        // Those that are there get their rows now; the entry stands for the others.
        if (i && prefs.get().saveHistory) await addRows(entry, result, files.slice(0, i), false);
        unmoved.set(entry.id, result.parts ? { ...result, parts: files.slice(i) } : result);
        throw e;
      }
      f.size = f.size || fs.statSync(f.file).size;
    }
    unmoved.delete(entry.id);
    if (result.parts) Object.assign(result, { file: files[0].file, uri: files[0].uri, size: files.reduce((n, p) => n + p.size, 0) });
    // "Save downloads to history" off: the entry only lived for pause and crash recovery.
    if (!prefs.get().saveHistory) store.remove(entry.id);
    else await addRows(entry, result, files);
    return { ok: true, result, local: local(entry), recording: live, history: store.list() };
  } catch (e) {
    if (e.paused) {
      store.update(entry.id, { status: 'paused', own: made(entry) });
      return { ok: true, paused: true, id: entry.id, recording: live, history: store.list() };
    }
    if (e.cancelled) {
      if (marker && !shared(entry, marker)) downloader.cleanup(entry.dir, marker, store.find(entry.id)?.own);
      store.remove(entry.id);
    } else {
      const waits = unmoved.get(entry.id); // its files are in Android's work folder, which keeps those named here
      // A recording whose last step failed stays in the list with Resume, also after a restart.
      store.update(entry.id, { status: e.recorded ? 'interrupted' : 'failed', own: waits ? (waits.parts || [waits]).map((f) => path.basename(f.file)) : made(entry) });
    }
    return { ok: false, error: e.message, detail: e.detail, field: fieldOf(e.message), update: needsUpdate(e.message), cancelled: !!e.cancelled, recording: live, recorded: !!e.recorded, id: entry.id, title: entry.title, local: local(entry), history: store.list() };
  } finally {
    release();
    running.delete(entry.id);
    recordings.delete(entry.id);
    activity.change(-1);
  }
}

// The files an unfinished download made that are still there.
const made = ({ id, dir }) => store.find(id)?.own?.filter((n) => n.endsWith('.') || fs.existsSync(path.join(dir, n)));

// A finished download's rows in the history: a row for each chapter or part, the first on top; each as the clip it is, so
// Re-download gets that one. For each language of its subtitles the same (its own opts). here: the first in the entry itself.
async function addRows(entry, result, files, here = true) {
  const { format, quality, title, platform } = result;
  const { file, uri, uris, size } = files[0]; // uris: each slide (Android)
  const music = !!result.music; // music removed (not for a list's photo posts or a video without sound)
  const info = downloader.infoOf(entry.url);
  const done = { status: 'done', own: undefined, file, uri, uris, format, quality, title, platform, music, size, date: Date.now(), channel: info?.channel || undefined, length: lengthOf(result, entry.opts, info) };
  const rows = !result.parts ? [done] : files.map((p, i) => ({ ...done, file: p.file, uri: p.uri, size: p.size, date: done.date - i, ...(p.opts ? { quality: p.quality, opts: { ...entry.opts, ...p.opts } } : { length: p.length ?? (p.clip && p.clip.end - p.clip.start) }), ...(!p.opts && { opts: { ...entry.opts, chapters: undefined, clip: p.clip, name: p.name, tags: { ...entry.opts?.tags, title: p.title } } }) }));
  // Done, and written, before its picture is fetched: closed meanwhile, the app must not take it for an interrupted
  // one and do its last steps again.
  if (here) store.update(entry.id, rows.shift());
  const ids = [...(here ? [entry.id] : []), ...rows.map((r) => store.add({ ...r, url: entry.url, videoId: entry.videoId, dir: entry.dir }).id)];
  settings.flush?.(); // Android's are written at once
  // A channel's banner or profile picture shows that image, not the channel's picture.
  const thumb = await thumbs.save(ids[0], info?.images?.[entry.opts?.channelImage] || info?.thumbnail);
  for (const id of ids) store.patch(id, { thumb });
}

// How long the saved video or sound plays, in seconds, for Recent downloads; undefined for a picture or when not known.
function lengthOf(result, opts = {}, info) {
  if (!/^mp[34]$/.test(result.format)) return undefined;
  const clip = opts.clip && opts.clip.end - opts.clip.start;
  const seconds = result.length || (clip || info?.duration || 0) / (Number(opts.speed) || 1);
  return seconds > 0 ? Math.round(seconds) : undefined;
}

// The save folder must exist (it is created if missing) and be writable before anything starts.
function folderError(dir) {
  try {
    if (isGone(dir)) throw new Error('no answer');
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    const probe = path.join(dir, `.media-saver-${process.pid}.tmp`);
    fs.writeFileSync(probe, '');
    fs.rmSync(probe);
    return null;
  } catch {
    return { ok: false, error: 'The save folder does not exist or cannot be written to. Choose another folder.', field: 'folder' };
  }
}

// info: { id, title } of a file on this device that was not read yet (the player's clips and pictures). dir: the save folder.
function start(url, opts, send, info, dir = settings.get().saveDir) {
  const v = downloader.infoOf(url) || queue.infoOf(url) || downloader.bannerOf(url) || info; // one that waited in Up next when the app was closed
  if (!v) return { ok: false, error: 'Video info is missing. Paste the link again.', field: 'url' };
  const blocked = folderError(dir);
  if (blocked) return blocked;
  const entry = store.add({ status: 'downloading', url, videoId: v.id, title: v.title, opts: v.live ? { ...opts, live: true } : opts, dir, ...(v.live && { platform: v.site }) });
  return run(entry, send);
}

// Starts a history download again with its saved link and options (no duplicate warning).
function redownload(id, send, dir = settings.get().saveDir) {
  const old = store.find(id);
  if (!old?.url) return { ok: false, error: 'This download has no saved link.' };
  const blocked = folderError(dir);
  if (blocked) return blocked;
  // An MP3 gets a creator and a cover as Settings are now, with what was typed for it then.
  const opts = { ...(old.opts || { format: old.format || 'mp4', quality: 'best' }) };
  opts.tags = { ...opts.tags, more: prefs.get().mp3Details, box: prefs.get().creatorBox };
  const entry = store.add({ status: 'downloading', url: old.url, videoId: old.videoId, title: old.title, opts, dir });
  return run(entry, send);
}

function resume(id, send) {
  const entry = store.find(id);
  // A finished entry is not resumable; running it again would drop it from history on cancel. gone: the page may
  // start the download anew.
  if (!entry || entry.status === 'done') return { ok: false, gone: true, error: 'This download is no longer in the list.' };
  return folderError(entry.dir) || run({ ...entry, left: /^(paused|interrupted)$/.test(entry.status) }, send); // its folder may be gone meanwhile (a drive taken out)
}

// The partial files of an unfinished download, and what it finished before the app was closed on the steps after it.
// Never a file that is another entry's.
function dropFiles(entry) {
  unmoved.delete(entry?.id);
  if (!entry?.marker || !entry.dir || entry.status === 'done') return;
  if (shared(entry, entry.marker)) return;
  downloader.cleanup(entry.dir, entry.marker, entry.own?.filter((n) => !store.hasFile(path.join(entry.dir, n))));
}

// Drops a paused, interrupted or failed download and its files.
function discard(id) {
  dropFiles(store.find(id));
  store.remove(id);
  return store.list();
}

// Clears the history (ids: only those finished rows). All of it: also the failed downloads it does not show.
function clearHistory(ids) {
  if (!ids) store.all().filter((h) => h.status === 'failed').forEach(dropFiles);
  store.clear(ids);
}

// ids: only those (batch.js); else the download that runs. A recording is ended by its id (stop, drop); quit: also those.
const each = (what, ids) => (ids || downloads()).forEach((id) => running.get(id)?.[what]());
module.exports = {
  run, start, resume, redownload, discard, dropFiles, clearHistory, folderError,
  pause: (ids) => each('pause', ids), cancel: (ids) => each('cancel', ids), stop: (id) => each('stop', [id]), drop: (id) => recordings.has(id) && each('cancel', [id]),
  quit: () => each('pause', [...running.keys()]), active: () => downloads().length > 0, any: () => running.size > 0,
};
