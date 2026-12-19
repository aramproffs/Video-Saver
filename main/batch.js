const store = require('./history-store');
const settings = require('./settings');
const jobs = require('./jobs');
const queue = require('./queue-store');

let batch = null; // { cancelled, wake } while a playlist download runs

// Downloads playlist items one after another with the same options. Items that fail (private,
// removed, or still failing after retries) are skipped and reported at the end. Pause holds the
// batch on the current item until resume() or cancel(). An item may have options of its own (`opts`: links of
// different sites saved together, whose qualities differ).
// The queue is saved after every step (queue-store), so after a crash `from` continues where it
// stopped: the same position, counts and half-done item.
async function run(items, opts, send, from = {}) {
  if (batch || jobs.active()) return { ok: false, error: 'Another download is running.' };
  const dir = from.dir || settings.get().saveDir;
  const blocked = jobs.folderError(dir);
  if (blocked) return blocked;
  batch = { cancelled: false, wake: null };
  let done = from.done || 0;
  let file = null; // the last one saved, for "Show in folder"
  const skipped = [...(from.skipped || [])];
  queue.save({ items, opts, dir, index: from.index || 0, entryId: from.entryId || null, done, skipped });
  try {
    for (let i = from.index || 0; i < items.length && !batch.cancelled; i++) {
      const item = items[i];
      const tag = (status, extra) => ({ index: i, total: items.length, status, ...extra });
      const itemSend = (p) => send({ ...p, batch: tag('downloading') });
      send({ stage: 'Starting', percent: 0, batch: tag('downloading') });
      // After a crash the interrupted item continues from its .part files; one already finished is counted.
      const earlier = i === from.index && from.entryId ? store.find(from.entryId) : null;
      if (earlier?.status === 'done') {
        done++;
        queue.update({ index: i + 1, entryId: null, done });
        continue;
      }
      const entry = earlier || store.add({ status: 'downloading', url: item.url, videoId: item.id, title: item.title, opts: { ...opts, ...item.opts }, dir });
      queue.update({ index: i, entryId: entry.id });
      let r = await jobs.run(entry, itemSend);
      while (r.paused && !batch.cancelled) {
        send({ paused: true, batch: tag('paused') });
        if ((await new Promise((resolve) => (batch.wake = resolve))) === 'cancel') break;
        // Cleared from the history while paused: skipped, and the list goes on.
        const paused = store.find(entry.id);
        r = paused ? await jobs.run(paused, itemSend) : { ok: false, error: 'This download is no longer in the list.' };
      }
      if (r.paused) {
        jobs.discard(entry.id); // canceled while paused
        break;
      }
      if (r.cancelled) break;
      if (r.ok) {
        done++;
        file = r.result?.file || file;
        send({ batch: tag('done') });
      } else {
        jobs.discard(entry.id); // with its partial files, which nothing would continue
        skipped.push({ title: item.title, reason: r.error });
        send({ batch: tag('skipped', { reason: r.error }) });
      }
      queue.update({ index: i + 1, entryId: null, done, skipped });
    }
    return { ok: true, batch: true, cancelled: batch.cancelled, done, total: items.length, skipped, file, history: store.list() };
  } finally {
    // Reached only while the app is running: finished or canceled. A crash or quit keeps the queue.
    queue.clear();
    batch = null;
  }
}

// Continues the queue saved before an unexpected close.
function restore(send) {
  const q = queue.get();
  if (!q) return { ok: false, error: 'There is nothing to resume.' };
  return run(q.items, q.opts, send, q);
}

// Drops the saved queue and the half-downloaded item's .part files. While a playlist runs, the saved queue is
// that one's (it replaced the old one): nothing is dropped.
function discardSaved() {
  if (batch) return store.list();
  const q = queue.get();
  if (q?.entryId) jobs.discard(q.entryId);
  queue.clear();
  return store.list();
}

function cancel() {
  if (!batch) return;
  batch.cancelled = true;
  batch.wake?.('cancel');
}

const resume = () => batch?.wake?.('resume');

module.exports = { run, cancel, resume, restore, discardSaved, saved: queue.state };
