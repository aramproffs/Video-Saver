const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const settings = require('./settings');
const lock = require('./history-lock');

// History entries: { id, status, url, videoId, title, opts, dir, marker, file, format, quality, platform, date }.
// status: 'downloading' | 'paused' | 'interrupted' | 'failed' | 'done'.
const LIMIT = 50;
const all = () => settings.get().history;
// The newest 50; an unfinished download (Resume, its partial files) stays however many came after it.
const write = (list) => settings.save({ history: list.filter((h, i) => i < LIMIT || h.status !== 'done') });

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
      const exists = h.status === 'done' && !!h.file && fs.existsSync(h.file);
      // A folder of slideshow images keeps the size saved when it finished.
      const size = !exists ? 0 : h.format === 'slideshow' ? h.size || 0 : fs.statSync(h.file).size;
      return { ...h, name: h.file ? path.basename(h.file) : h.title || h.url, missing: h.status === 'done' && !exists, size };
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

const remove = (id) => write(all().filter((h) => h.id !== id));
// Removing one row from the list keeps it (in memory, with its place) so "Undo" can put it back there: not at
// the end, where a download finishing meanwhile in a full history would push it out again.
let removed = null;
const removeWithUndo = (id) => {
  const index = all().findIndex((h) => h.id === id);
  removed = index < 0 ? null : { entry: all()[index], index };
  remove(id);
};
const undoRemove = () => {
  if (removed) write([...all().slice(0, removed.index), removed.entry, ...all().slice(removed.index)]);
  removed = null;
};
// Clear keeps what it removed (in memory) so "Undo" can put it back. Unfinished downloads (running, paused,
// interrupted) stay, with their partial files and Resume. ids: only those finished entries (the selected rows).
let cleared = [];
const clear = (ids) => {
  const gone = (h) => h.status === 'done' && (!ids || ids.includes(h.id));
  cleared = all().filter(gone);
  write(all().filter((h) => !gone(h)));
};
// Put back in date order: appended at the end, they could fall past the newest 50 and be cut.
const undoClear = () => {
  write([...all(), ...cleared].sort((a, b) => (b.date || 0) - (a.date || 0)));
  cleared = [];
};
// Entries an Undo may still put back (their thumbnails must stay).
const undoable = () => [...(removed ? [removed.entry] : []), ...cleared];
const hasFile = (file) => all().some((h) => h.file === file);

// Earlier downloads of these videos in this format whose file still exists: [{ videoId, name, date }]. pick (an MP4's
// quality or TikTok version): only those saved in it count (entries without a saved quality always do).
function downloaded(videoIds, format, pick) {
  const wanted = new Set(videoIds);
  const same = (h) => !pick || [undefined, '', pick].includes(h.opts?.version || h.opts?.quality);
  return all()
    .filter((h) => h.status === 'done' && wanted.has(h.videoId) && (h.format || 'mp4') === format && same(h) && fs.existsSync(h.file))
    // A locked history does not reveal file names or dates.
    .map((h) => (lock.isLocked() ? { videoId: h.videoId } : { videoId: h.videoId, name: path.basename(h.file), date: h.date }));
}

module.exports = { migrate, all, list, find, add, update, patch, remove, removeWithUndo, undoRemove, clear, undoClear, undoable, hasFile, downloaded };
