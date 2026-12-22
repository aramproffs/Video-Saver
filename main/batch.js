const store = require('./history-store');
const settings = require('./settings');
const jobs = require('./jobs');
const queue = require('./queue-store');

let batch = null; // { cancelled, wake } while a playlist download runs

// How much of one item a progress event stands for (0 to 1): its picture, its sound, then what ffmpeg does with it. Each
// starts at 0% again, so the caller keeps the highest.
function shareOf({ stage = '', percent }) {
  if (percent == null) return 0;
  if (/Downloading video$/.test(stage)) return percent * 0.8;
  if (/Downloading audio$/.test(stage)) return 0.8 + percent * 0.1;
  if (/Downloading( clip| thumbnail| image)?$/.test(stage)) return percent * 0.9;
  if (/Finishing$/.test(stage)) return 0.9; // steps may follow
  if (/(slides|sound|Making video|to MP3)$/.test(stage)) return percent * 0.95; // a photo post counts its own steps
  return 0.9 + percent * 0.1;
}

// Downloads playlist items one after another with the same options. Items that fail (private,
// removed, or still failing after retries) are skipped and reported at the end. Pause holds the
// batch on the current item until resume() or cancel(). An item may have options of its own (`opts`: links of
// different sites saved together, whose qualities differ).
// The queue is saved after every step (queue-store), so after a crash `from` continues where it
// stopped: the same position, counts and half-done item.
// The result's `again`: what was skipped (and, when it stopped, the rest), to download just that.
async function run(items, opts, send, from = {}) {
  if (batch || jobs.active()) return { ok: false, error: 'Another download is running.' };
  const dir = from.dir || settings.get().saveDir;
  const blocked = jobs.folderError(dir);
  if (blocked) return blocked;
  batch = { cancelled: false, wake: null };
  let done = from.done || 0;
  let file = null; // the last one saved, for "Show in folder"
  let uri; // and, on Android, what its notification opens
  const skipped = [...(from.skipped || [])];
  let stopped = ''; // why the rest was not tried: the save folder is full or gone
  let left = []; // that rest
  // How far the whole list is, and the seconds left for it by how long its videos took so far (without pauses).
  const spent = [];
  let since = 0, part = 0;
  queue.save({ items, opts, dir, index: from.index || 0, entryId: from.entryId || null, done, skipped });
  try {
    for (let i = from.index || 0; i < items.length && !batch.cancelled; i++) {
      const item = items[i];
      const tag = (status, extra) => ({ index: i, total: items.length, status, ...extra });
      const whole = () => ({ percent: (i + part) / items.length, left: spent.length ? (spent.reduce((a, b) => a + b, 0) / spent.length) * (items.length - i - part) : null });
      const itemSend = (p) => {
        part = Math.max(part, shareOf(p));
        send({ ...p, batch: tag('downloading', whole()) });
      };
      part = 0;
      since = Date.now();
      send({ stage: 'Starting', percent: 0, batch: tag('downloading', whole()) });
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
        send({ paused: true, batch: tag('paused', whole()) });
        const paused = Date.now();
        if ((await new Promise((resolve) => (batch.wake = resolve))) === 'cancel') break;
        since += Date.now() - paused;
        // Cleared from the history while paused: skipped, and the list goes on.
        const kept = store.find(entry.id);
        r = kept ? await jobs.run(kept, itemSend) : { ok: false, error: 'This download is no longer in the list.' };
      }
      if (r.paused) {
        jobs.discard(entry.id); // canceled while paused
        break;
      }
      if (r.cancelled) break;
      if (r.ok) {
        done++;
        spent.push((Date.now() - since) / 1000);
        file = r.result?.file || file;
        uri = r.result?.uri || uri;
        send({ batch: tag('done') });
      } else {
        jobs.discard(entry.id); // with its partial files, which nothing would continue
        skipped.push({ title: item.title, reason: r.error, item });
        send({ batch: tag('skipped', { reason: r.error }) });
        if (r.field === 'folder' && i < items.length - 1) {
          stopped = r.error;
          left = items.slice(i + 1);
          break;
        }
      }
      queue.update({ index: i + 1, entryId: null, done, skipped });
    }
    return { ok: true, batch: true, cancelled: batch.cancelled, done, total: items.length, skipped, stopped, again: { items: [...skipped.flatMap((s) => s.item || []), ...left], opts }, file, uri, history: store.list() };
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
