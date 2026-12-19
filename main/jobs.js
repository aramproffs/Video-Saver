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
let job = null;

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
      // A resumed download keeps its first file name (entries from older versions had "[id]" markers).
      const base = marker && marker !== `[${entry.videoId}]` ? marker : undefined;
      j = downloader.download(entry.url, base ? { ...entry.opts, base } : entry.opts, entry.dir, send);
      if (!marker) store.update(entry.id, { marker: (marker = j.marker) });
      return j.promise;
    });
    const stop = () => (j ? null : ((stopped = true), hold.cancel?.()));
    return { promise, cancel: () => (j ? j.cancel() : stop()), pause: () => (j ? j.pause() : stop()) };
  };
  job = withRetry(attempt, { onStatus: send, isOnline: () => net.isOnline() });
  try {
    const result = await job.promise;
    await publish(result); // Android: moves the file to Downloads and sets result.uri
    result.size = result.size || fs.statSync(result.file).size;
    const { file, uri, uris, format, quality, title, platform } = result; // uris: each slide (Android)
    const music = !!result.music; // music removed (not for a list's photo posts or a video without sound)
    // "Save downloads to history" off: the entry only lived for pause and crash recovery.
    if (!prefs.get().saveHistory) store.remove(entry.id);
    else {
      const info = downloader.infoOf(entry.url);
      // A channel's banner or profile picture shows that image, not the channel's picture.
      const thumb = await thumbs.save(entry.id, info?.images?.[entry.opts?.channelImage] || info?.thumbnail);
      store.update(entry.id, { status: 'done', file, uri, uris, format, quality, title, platform, thumb, music, size: result.size, date: Date.now() });
    }
    return { ok: true, result, local: local(entry), history: store.list() };
  } catch (e) {
    if (e.paused) {
      store.update(entry.id, { status: 'paused' });
      return { ok: true, paused: true, id: entry.id, history: store.list() };
    }
    if (e.cancelled) {
      if (marker) downloader.cleanup(entry.dir, marker);
      store.remove(entry.id);
    } else store.update(entry.id, { status: 'failed' });
    return { ok: false, error: e.message, field: fieldOf(e.message), update: needsUpdate(e.message), cancelled: !!e.cancelled, id: entry.id, title: entry.title, local: local(entry), history: store.list() };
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
  const v = downloader.infoOf(url);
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
  const opts = old.opts || { format: old.format || 'mp4', quality: 'best' };
  const entry = store.add({ status: 'downloading', url: old.url, videoId: old.videoId, title: old.title, opts, dir: settings.get().saveDir });
  return run(entry, send);
}

function resume(id, send) {
  const entry = store.find(id);
  // A finished entry is not resumable; running it again would drop it from history on cancel.
  if (!entry || entry.status === 'done') return { ok: false, error: 'This download is no longer in the list.' };
  return folderError(entry.dir) || run(entry, send); // its folder may be gone meanwhile (a drive taken out)
}

// Drops a paused or interrupted download and its .part files.
function discard(id) {
  const entry = store.find(id);
  if (entry?.marker) downloader.cleanup(entry.dir, entry.marker);
  store.remove(id);
  return store.list();
}

module.exports = { run, start, resume, redownload, discard, folderError, pause: () => job?.pause(), cancel: () => job?.cancel(), active: () => !!job };
