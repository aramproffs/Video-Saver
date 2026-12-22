const settings = require('./settings');

// The running playlist queue, saved after every step so it can be resumed after a crash:
// { items, opts, dir, index, entryId, done, skipped }. Cleared when the batch finishes or is canceled.
const get = () => settings.get().queue || null;
const save = (queue) => settings.save({ queue });
const update = (patch) => save({ ...get(), ...patch });
const clear = () => settings.save({ queue: null });

// For the "resume" banner: how many videos are left of how many.
function state() {
  const q = get();
  return q ? { total: q.items.length, left: q.items.length - q.index, done: q.done } : null;
}

// Up next (renderer/components/queue.js): the downloads waiting for the running one, saved by the page whenever they
// change and shown again at the next start. Each: { key, title, thumb, detail, batch, once, save: the call that starts
// it, { call, url, opts, items, id, info: { id, title } } }.
const CALLS = ['download', 'batch', 'resume', 'redownload'];
const usable = (j) => !!j && typeof j.key === 'string' && typeof j.title === 'string' && CALLS.includes(j.save?.call);
const waiting = () => (Array.isArray(settings.get().upNext) ? settings.get().upNext.filter(usable) : []);
// What those of the last session were read as: after a restart a download's info is not there until it is read again
// (jobs.js), and only a file picked here is read.
const known = new Map(waiting().filter((j) => j.save.call === 'download').map((j) => [j.save.url, j.save.info]));
const saveWaiting = (list) => settings.save({ upNext: Array.isArray(list) ? list.filter(usable) : [] });
const infoOf = (url) => known.get(url);

module.exports = { get, save, update, clear, state, waiting, saveWaiting, infoOf };
