const { net } = require('electron');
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
let job = null;

// Whether another unfinished download goes by this name now (an image and a video may share one): its partial files stay.
const shared = (entry, marker) => store.all().some((h) => h.id !== entry.id && h.marker === marker && h.dir === entry.dir && ['downloading', 'paused', 'interrupted'].includes(h.status));

// A file on this device (the Files button) is saved, not downloaded: `local` on a result picks the words for it.
const local = (entry) => /^file:/i.test(entry.url || '');

// Runs or resumes the download a history entry describes. Results come back as plain values for the renderer.
async function run(entry, send) {
  if (job) return { ok: false, error: 'Another download is running.' };
  store.update(entry.id, { status: 'downloading' });
  activity.change(1);
  let marker = entry.marker;
  // One attempt. After a relaunch the video info is gone, so it is fetched first (inside the retry loop,
  // so being offline at that moment waits for the connection like any other network error).
  const attempt = () => {
    let j = null;
    let stopped = false;
    const hold = {};
    // Info read over an hour ago for a photo post, sound or channel picture is read again: its file links expire.
    const promise = (downloader.infoOf(entry.url) && !downloader.stale(entry.url) ? Promise.resolve() : downloader.fetchInfo(entry.url, hold)).then(() => {
      if (stopped) throw new Error('Stopped');
      // A resumed download keeps its first file name (entries from older versions had "[id]" markers), unless that
      // was taken meanwhile: what it left under the old one goes. `own`: the files it has made, for a cancel later.
      const base = marker && marker !== `[${entry.videoId}]` ? marker : undefined;
      j = downloader.download(entry.url, base ? { ...entry.opts, base, own: store.find(entry.id)?.own } : entry.opts, entry.dir, send, (own) => store.patch(entry.id, { own }));
      if (base && j.marker !== base && !shared(entry, base)) downloader.cleanup(entry.dir, base);
      if (j.marker !== marker) store.update(entry.id, { marker: (marker = j.marker) });
      return j.promise;
    });
    const stop = () => (j ? null : ((stopped = hold.stopped = true), hold.cancel?.()));
    return { promise, cancel: () => (j ? j.cancel() : stop()), pause: () => (j ? j.pause() : stop()) };
  };
  job = withRetry(attempt, { onStatus: send, isOnline: () => net.isOnline() });
  try {
    const result = await job.promise;
    // Android: publish moves each file to Downloads and sets its uri. parts: a video saved as its chapters.
    for (const f of result.parts || [result]) {
      await publish(f);
      f.size = f.size || fs.statSync(f.file).size;
    }
    if (result.parts) Object.assign(result, { file: result.parts[0].file, uri: result.parts[0].uri, size: result.parts.reduce((n, p) => n + p.size, 0) });
    const { file, uri, uris, format, quality, title, platform } = result; // uris: each slide (Android)
    const music = !!result.music; // music removed (not for a list's photo posts or a video without sound)
    // "Save downloads to history" off: the entry only lived for pause and crash recovery.
    if (!prefs.get().saveHistory) store.remove(entry.id);
    else {
      const info = downloader.infoOf(entry.url);
      // Done, and written, before its picture is fetched: closed meanwhile, the app must not take it for an interrupted
      // one and do its last steps again.
      const done = { status: 'done', own: undefined, file, uri, uris, format, quality, title, platform, music, size: result.size, date: Date.now() };
      // A row for each chapter, the first on top; each as the clip it is, so Re-download gets that one.
      const rows = (result.parts || []).map((p, i) => ({ ...done, file: p.file, uri: p.uri, size: p.size, date: done.date - i, opts: { ...entry.opts, chapters: undefined, clip: p.clip, name: p.name, tags: { ...entry.opts?.tags, title: p.title } } }));
      store.update(entry.id, rows[0] || done);
      const ids = [entry.id, ...rows.slice(1).map((r) => store.add({ ...r, url: entry.url, videoId: entry.videoId, dir: entry.dir }).id)];
      settings.flush?.(); // Android's are written at once
      // A channel's banner or profile picture shows that image, not the channel's picture.
      const thumb = await thumbs.save(entry.id, info?.images?.[entry.opts?.channelImage] || info?.thumbnail);
      for (const id of ids) store.patch(id, { thumb });
    }
    return { ok: true, result, local: local(entry), history: store.list() };
  } catch (e) {
    if (e.paused) {
      store.update(entry.id, { status: 'paused' });
      return { ok: true, paused: true, id: entry.id, history: store.list() };
    }
    if (e.cancelled) {
      if (marker && !shared(entry, marker)) downloader.cleanup(entry.dir, marker, store.find(entry.id)?.own);
      store.remove(entry.id);
    } else store.update(entry.id, { status: 'failed', own: store.find(entry.id)?.own?.filter((n) => n.endsWith('.') || fs.existsSync(path.join(entry.dir, n))) });
    return { ok: false, error: e.message, detail: e.detail, field: fieldOf(e.message), update: needsUpdate(e.message), cancelled: !!e.cancelled, id: entry.id, title: entry.title, local: local(entry), history: store.list() };
  } finally {
    job = null;
    activity.change(-1);
  }
}

// The save folder must exist (it is created if missing) and be writable before anything starts.
function folderError(dir) {
  try {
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

function start(url, opts, send) {
  const v = downloader.infoOf(url) || queue.infoOf(url); // one that waited in Up next when the app was closed
  if (!v) return { ok: false, error: 'Video info is missing. Paste the link again.', field: 'url' };
  const blocked = folderError(settings.get().saveDir);
  if (blocked) return blocked;
  const entry = store.add({ status: 'downloading', url, videoId: v.id, title: v.title, opts, dir: settings.get().saveDir });
  return run(entry, send);
}

// Starts a history download again with its saved link and options (no duplicate warning).
function redownload(id, send) {
  const old = store.find(id);
  if (!old?.url) return { ok: false, error: 'This download has no saved link.' };
  const blocked = folderError(settings.get().saveDir);
  if (blocked) return blocked;
  // One saved before MP3s had their details: as Settings > Artist and cover in MP3s is now.
  const opts = { tags: { more: prefs.get().mp3Details }, ...(old.opts || { format: old.format || 'mp4', quality: 'best' }) };
  const entry = store.add({ status: 'downloading', url: old.url, videoId: old.videoId, title: old.title, opts, dir: settings.get().saveDir });
  return run(entry, send);
}

function resume(id, send) {
  const entry = store.find(id);
  // A finished entry is not resumable; running it again would drop it from history on cancel. gone: the page may
  // start the download anew.
  if (!entry || entry.status === 'done') return { ok: false, gone: true, error: 'This download is no longer in the list.' };
  return folderError(entry.dir) || run(entry, send); // its folder may be gone meanwhile (a drive taken out)
}

// The partial files of an unfinished download, and what it finished before the app was closed on the steps after it.
// Never a file that is another entry's.
function dropFiles(entry) {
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

module.exports = { run, start, resume, redownload, discard, dropFiles, clearHistory, folderError, pause: () => job?.pause(), cancel: () => job?.cancel(), active: () => !!job };
