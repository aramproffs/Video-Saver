const settings = require('./settings');

// The running playlist queue, saved after every step so it can be resumed after a crash:
// { items, opts, dir, index: the next one to start, open: [[index, history id]] of those half done, done, skipped } (older
// versions: index and entryId of the one half done). Cleared when the batch finishes or is canceled.
const get = () => settings.get().queue || null;
const save = (queue) => settings.save({ queue });
const clear = () => settings.save({ queue: null });

// For the "resume" banner: how many videos are left of how many.
function state() {
  const q = get();
  return q ? { total: q.items.length, left: q.items.length - q.index + (q.open?.length || 0), done: q.done } : null;
}

// Up next (renderer/components/queue.js): the downloads waiting for the running one, saved by the page whenever they
// change and shown again at the next start. Each: { key, title, thumb, detail, batch, once, save: the call that starts
// it, { call, url, opts, items, id, info: { id, title } } }.
const CALLS = ['download', 'batch', 'resume', 'redownload'];
const usable = (j) => !!j && typeof j.key === 'string' && typeof j.title === 'string' && CALLS.includes(j.save?.call);
const waiting = () => (Array.isArray(settings.get().upNext) ? settings.get().upNext.filter(usable) : []);
// What those of the last session were read as: after a restart a download's info is not there until it is read again
// (jobs.js), and only a file picked here is read.
const known = new Map(waiting().flatMap((j) => (j.save.call === 'download' ? [[j.save.url, j.save.info], ...(j.save.opts?.join || []).map((url) => [url, { id: url, title: '' }])] : (j.save.items || []).filter((x) => /^file:/i.test(x?.url || '')).map((x) => [x.url, { id: x.id, title: x.title }]))));
const saveWaiting = (list) => settings.save({ upNext: Array.isArray(list) ? list.filter(usable) : [] });
const infoOf = (url) => known.get(url);

module.exports = { get, save, clear, state, waiting, saveWaiting, infoOf };
