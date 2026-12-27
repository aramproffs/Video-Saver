const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const settings = require('./settings');
const lock = require('./history-lock');
const { isGone } = require('./reach');
const { sanitize, bare } = require('../downloader/filename');

// History entries: { id, status, url, videoId, title, opts, dir, marker, own, file, format, quality, platform, date,
// renamed: its name here when that was changed while its file was missing }.
// status: 'downloading' | 'paused' | 'interrupted' | 'failed' | 'done'.
const LIMIT = 500;
const all = () => settings.get().history;
const there = (file) => !isGone(file) && fs.existsSync(file);
// What was saved before those, only as much as a list needs to mark a video "Downloaded" (downloaded()).
const OLDER = 1000;
const older = () => (Array.isArray(settings.get().older) ? settings.get().older : []);
const known = () => [...all(), ...older()];
// The newest 500; an unfinished download (Resume, its partial files) stays however many came after it.
function write(list) {
  const cut = list.filter((h, i) => i >= LIMIT && h.status === 'done' && h.videoId && h.file && !h.opts?.clip);
  const kept = cut.map(({ videoId, file, uri, format, date, opts }) => ({ status: 'done', videoId, file, uri, format, date, opts: { version: opts?.version, quality: opts?.quality, speed: opts?.speed, mute: opts?.mute, music: opts?.music, look: opts?.look, lang: opts?.lang } }));
  settings.save({
    history: list.filter((h, i) => i < LIMIT || h.status !== 'done'),
    ...(kept.length && { older: [...kept, ...older().filter((o) => !kept.some((k) => k.file === o.file))].slice(0, OLDER) }),
  });
}

// Old entries get an id and 'done'; downloads that were running when the app closed become 'interrupted'.
function migrate() {
  write(
    all()
      .filter((h) => h && typeof h === 'object' && (h.file == null || typeof h.file === 'string') && h.status !== 'failed') // damaged entries are dropped
      .map((h) => ({ ...h, id: h.id || crypto.randomUUID(), status: ['downloading', 'paused'].includes(h.status) ? 'interrupted' : h.status || 'done' }))
  );
}

// What the renderer shows, newest first: running and failed entries live in the progress block instead.
// `missing` is checked on every call, so it is fresh whenever the list is shown.
function list() {
  if (lock.isLocked()) return [];
  return all()
    .filter((h) => !['downloading', 'failed'].includes(h.status))
    .sort((a, b) => (b.date || 0) - (a.date || 0))
    .map((h) => {
      const exists = h.status === 'done' && !!h.file && there(h.file);
      // A folder of slideshow images keeps the size saved when it finished.
      const size = !exists ? 0 : h.format === 'slideshow' ? h.size || 0 : fs.statSync(h.file).size;
      return { ...h, name: h.renamed || (h.file ? path.basename(h.file) : h.title || h.url), missing: h.status === 'done' && !exists, size };
    });
}

const find = (id) => all().find((h) => h.id === id);

function add(entry) {
  const item = { id: crypto.randomUUID(), date: Date.now(), ...entry };
  write([item, ...all()]);
  return item;
}

// Moves the entry to the top; a finished file replaces an older row for the same file.
function update(id, patch) {
  const item = { ...find(id), ...patch };
  write([item, ...all().filter((h) => h.id !== id && !(patch.file && h.file === patch.file))]);
  return item;
}

// Changes an entry where it is (no move to the top), for example after a rename.
const patch = (id, changes) => write(all().map((h) => (h.id === id ? { ...h, ...changes } : h)));

// A missing file's new name: only in the list. `file` keeps the old one, by which it can be found again.
function renameMissing(id, wanted) {
  const { file, format } = find(id);
  const ext = format === 'slideshow' ? '' : path.extname(file);
  const base = bare(sanitize(wanted), ext.slice(1));
  if (!base) throw new Error('Enter a file name.');
  patch(id, { renamed: base + ext });
}

const remove = (id) => write(all().filter((h) => h.id !== id));
// Removing one row from the list keeps it (in memory, with its place) so "Undo" can put it back there: not at
// the end, where a download finishing meanwhile in a full history would push it out again.
// Several, one soon after the other, are put back together (UNDO: how long the page offers it). Returns how many they are.
const UNDO = 8000;
let removed = [];
let removedAt = 0;
const removeWithUndo = (id) => {
  const index = all().findIndex((h) => h.id === id);
  if (Date.now() - removedAt > UNDO) removed = [];
  removedAt = Date.now();
  if (index >= 0) removed.push({ entry: all()[index], index });
  remove(id);
  return removed.length;
};
const undoRemove = () => {
  for (const { entry, index } of removed.reverse()) write([...all().slice(0, index), entry, ...all().slice(index)]); // the last one first: each to its place
  removed = [];
};
// Clear keeps what it removed (in memory) so "Undo" can put it back. Unfinished downloads (running, paused,
// interrupted) stay, with their partial files and Resume. ids: only those finished entries (the selected rows);
// without them everything goes, also failed downloads (not shown, so not put back) and what is remembered of older ones.
let cleared = [];
let clearedOlder = [];
const clear = (ids) => {
  const gone = (h) => h.status === 'done' && (!ids || ids.includes(h.id));
  cleared = all().filter(gone);
  clearedOlder = ids ? [] : older();
  write(all().filter((h) => !gone(h) && (ids || h.status !== 'failed')));
  if (!ids) settings.save({ older: [] });
};
// Put back in date order: appended at the end, they could fall past the newest 500 and be cut.
const undoClear = () => {
  if (clearedOlder.length) settings.save({ older: [...older(), ...clearedOlder].slice(0, OLDER) });
  clearedOlder = [];
  write([...all(), ...cleared].sort((a, b) => (b.date || 0) - (a.date || 0)));
  cleared = [];
};
// Entries an Undo may still put back (their thumbnails must stay).
const undoable = () => [...removed.map((r) => r.entry), ...cleared];
const hasFile = (file) => all().some((h) => h.file === file);

// What makes a copy another file than the video as it is: its speed, without sound or music, a part of the picture, a language.
const editsOf = (o, format) => JSON.stringify(/^mp[34]$/.test(format) ? [Number(o?.speed) || 1, !!o?.music, o?.lang || '', ...(format === 'mp4' ? [!!o?.mute, o?.look || null] : [])] : 0);

// Earlier downloads of these videos in this format whose file still exists: [{ videoId, name, date }]. pick (an MP4's
// quality or TikTok version): only those saved in it count (entries without a saved quality always do). A clip is not
// the video, nor is a copy made with other options than opts (editsOf). format 'post': a photo post saved as its images (an
// 'image' may also be a video's thumbnail).
function downloaded(videoIds, format, pick, opts) {
  const wanted = new Set(videoIds);
  const saved = (h) => (format === 'post' ? h.format === 'slideshow' || (h.format === 'image' && !!h.opts?.slideshow) : (h.format || 'mp4') === format);
  const same = (h) => !h.opts?.clip && editsOf(h.opts, format) === editsOf(opts, format) && (!pick || [undefined, '', pick].includes(h.opts?.version || h.opts?.quality));
  return known()
    .filter((h) => h.status === 'done' && wanted.has(h.videoId) && saved(h) && same(h) && there(h.file))
    // A locked history does not reveal file names or dates.
    .map((h) => (lock.isLocked() ? { videoId: h.videoId } : { videoId: h.videoId, name: path.basename(h.file), date: h.date }));
}

// Adds imported downloads (backup.js), in date order, but those whose file is in the list already; older: more of what a
// list marks as "Downloaded". Returns [[its id in the file, its id here]] of the added ones.
function merge(entries, more) {
  const ids = new Set(all().map((h) => h.id));
  const files = new Set(all().map((h) => h.file));
  const fresh = [];
  const added = [];
  for (const h of entries) {
    if (files.has(h.file)) continue;
    const id = h.id && !ids.has(h.id) ? h.id : crypto.randomUUID();
    files.add(h.file);
    ids.add(id);
    fresh.push({ ...h, id });
    added.push([h.id, id]);
  }
  if (more.length) settings.save({ older: [...older(), ...more.filter((h) => !older().some((o) => o.file === h.file))].slice(0, OLDER) });
  write([...all(), ...fresh].sort((a, b) => (b.date || 0) - (a.date || 0)));
  return added.filter(([, id]) => find(id));
}

// The newest whole copy of a video, post or sound in the list whose file is still there, for the preview: { file, date,
// format, quality }; null when there is none or the history is locked.
function savedCopy(videoId) {
  if (!videoId || lock.isLocked()) return null;
  const copies = all().filter((h) => h.status === 'done' && h.videoId === videoId && h.file && !h.opts?.clip && !h.opts?.channelImage);
  const h = copies.sort((a, b) => (b.date || 0) - (a.date || 0)).find((x) => there(x.file));
  return h ? { file: h.file, date: h.date, format: h.format || 'mp4', quality: h.quality || '' } : null;
}

module.exports = { merge, savedCopy, migrate, all, known, list, find, add, update, patch, renameMissing, remove, removeWithUndo, undoRemove, clear, undoClear, undoable, hasFile, downloaded };
