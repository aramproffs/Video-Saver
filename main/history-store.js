const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const settings = require('./settings');
const lock = require('./history-lock');

// History entries: { id, status, url, videoId, title, opts, dir, marker, file, format, quality, platform, date }.
// status: 'downloading' | 'paused' | 'interrupted' | 'failed' | 'done'.
const LIMIT = 50;
const all = () => settings.get().history;
const write = (list) => settings.save({ history: list.slice(0, LIMIT) });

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
// Removing one row from the list keeps it (in memory) so "Undo" can put it back.
let removed = null;
const removeWithUndo = (id) => {
  removed = find(id) || null;
  remove(id);
};
const undoRemove = () => {
  if (removed) write([...all(), removed]);
  removed = null;
};
// Clear keeps what it removed (in memory) so "Undo" can put it back.
let cleared = [];
const clear = () => {
  cleared = all().filter((h) => h.status !== 'downloading');
  write(all().filter((h) => h.status === 'downloading'));
};
const undoClear = () => {
  write([...all(), ...cleared]);
  cleared = [];
};
const hasFile = (file) => all().some((h) => h.file === file);

// Earlier downloads of these videos in this format whose file still exists: [{ videoId, name, date }].
function downloaded(videoIds, format) {
  const wanted = new Set(videoIds);
  return all()
    .filter((h) => h.status === 'done' && wanted.has(h.videoId) && (h.format || 'mp4') === format && fs.existsSync(h.file))
    // A locked history does not reveal file names or dates.
    .map((h) => (lock.isLocked() ? { videoId: h.videoId } : { videoId: h.videoId, name: path.basename(h.file), date: h.date }));
}

module.exports = { migrate, all, list, find, add, update, patch, remove, removeWithUndo, undoRemove, clear, undoClear, hasFile, downloaded };
