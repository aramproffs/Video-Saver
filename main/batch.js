const store = require('./history-store');
const settings = require('./settings');
const jobs = require('./jobs');
const queue = require('./queue-store');
const prefs = require('./prefs');

// The list that runs, null while none does.
let batch = null;

// How much of one item a progress event stands for (0 to 1): its download, then what ffmpeg does with it, which starts
// at 0% again, so the caller keeps the highest.
function shareOf({ stage = '', percent }) {
  if (percent == null) return 0;
  if (/Downloading( clip| thumbnail| image)?$/.test(stage)) return percent * 0.9;
  if (/Finishing$/.test(stage)) return 0.9; // steps may follow
  if (/(slides|sound|Making video|to MP3)$/.test(stage)) return percent * 0.95; // a photo post counts its own steps
  return 0.9 + percent * 0.1;
}

// How many videos are saved side by side (Settings > Miscellaneous > Videos at once in a list). One at a time when each is
// encoded anew or has its music removed: the computer is busy enough with one.
const atOnceFor = (opts, n) => {
  const encodes = opts.music || (opts.format !== 'mp3' && ((Number(opts.speed) || 1) !== 1 || opts.everywhere || opts.join || opts.look || opts.subs?.mode === 'burn' || [opts.quality, opts.version].some((q) => /^sharpen/.test(q || ''))));
  return Math.min(encodes ? 1 : prefs.get().atOnce, n);
};

// Downloads playlist items with the same options, one after another or up to three side by side. Items that fail (private,
// removed, or still failing after retries) are skipped and reported at the end. Pause holds all of them until resume() or
// cancel(); one that ffmpeg is working on ends first, since that would start over. An item may have options of its own
// (`opts`: links of different sites saved together, whose qualities differ).
// The queue is saved after every step (queue-store), so after a crash `from` continues where it stopped: the same counts,
// the half-done items (`open`: [[index, history id]]) and then the rest from `index` on.
// The result's `again`: what was skipped (and, when it stopped, the rest), to download just that.
async function run(items, opts, send, from = {}) {
  if (batch || jobs.active()) return { ok: false, error: 'Another download is running.' };
  const dir = from.dir || settings.get().saveDir;
  const blocked = jobs.folderError(dir);
  if (blocked) return blocked;
  const total = items.length;
  const me = (batch = { cancelled: false, paused: false, gate: null, wake: null, send, now: new Map() }); // now: index -> { id, part, speed, stage } of those that run
  const atOnce = atOnceFor(opts, total);
  // Saved by a version that had one at a time: its index is the half-done item's.
  const half = from.open || (from.entryId ? [[from.index, from.entryId]] : []);
  const open = new Map(half);
  let next = (from.index || 0) + (!from.open && from.entryId ? 1 : 0);
  let done = from.done || 0;
  let file = null; // the last one saved, for "Show in folder"
  let uri; // and, on Android, what its notification opens
  const skipped = [...(from.skipped || [])];
  let stopped = ''; // why the rest was not tried: the save folder is full or gone
  const spent = []; // the seconds each video took so far (without pauses)
  const keep = () => queue.save({ items, opts, dir, index: next, open: [...open], done, skipped });
  keep();
  // How far the whole list is, the seconds left for it, and how fast all of them come in together.
  const whole = () => {
    const parts = [...me.now.values()];
    const over = done + skipped.length + parts.reduce((n, x) => n + x.part, 0);
    const mean = spent.reduce((x, y) => x + y, 0) / spent.length;
    const lanes = Math.max(1, Math.min(atOnce, total - done - skipped.length));
    return { percent: Math.min(1, over / total), left: spent.length ? (mean * (total - over)) / lanes : null, speed: parts.reduce((n, x) => n + x.speed, 0), atOnce, done, paused: me.paused };
  };
  const one = async (i, earlierId) => {
    const item = items[i];
    const state = { id: earlierId, part: 0, speed: 0, stage: '' };
    me.now.set(i, state);
    const tag = (status, extra) => ({ index: i, total, status, ...extra });
    const itemSend = (p) => {
      state.part = Math.max(state.part, shareOf(p));
      state.speed = p.speed || 0;
      state.stage = p.stage || state.stage;
      send({ ...p, batch: tag('downloading', whole()) });
    };
    let since = Date.now();
    send({ stage: 'Starting', percent: 0, batch: tag('downloading', whole()) });
    // After a crash an interrupted item continues from its .part files; one already finished is counted.
    const earlier = earlierId ? store.find(earlierId) : null;
    if (earlier?.status === 'done') return void done++;
    const entry = earlier || store.add({ status: 'downloading', url: item.url, videoId: item.id, title: item.title, opts: { ...opts, ...item.opts }, dir });
    state.id = entry.id;
    open.set(i, entry.id);
    keep();
    let r = await jobs.run(entry, itemSend, true);
    while (r.paused && !me.cancelled) {
      if (!me.paused) hold(me); // the app is closing
      state.speed = 0;
      send({ batch: tag('paused', whole()) });
      const paused = Date.now();
      await me.gate;
      if (me.cancelled) break;
      since += Date.now() - paused;
      // Cleared from the history while paused: skipped, and the list goes on.
      const kept = store.find(entry.id);
      r = kept ? await jobs.run(kept, itemSend, true) : { ok: false, error: 'This download is no longer in the list.' };
    }
    if (r.paused) return void jobs.discard(entry.id); // canceled while paused
    if (r.cancelled) return;
    me.now.delete(i);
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
      if (r.field === 'folder' && next < total) stopped = r.error;
    }
  };
  const lane = async () => {
    for (;;) {
      if (!half.length && next >= total) return; // paused during the last one: the list has ended
      while (me.paused && !me.cancelled) await me.gate;
      if (me.cancelled || stopped) return;
      const [i, id] = half.shift() || (next < total ? [next++] : []);
      if (i === undefined) return;
      try {
        await one(i, id);
      } finally {
        me.now.delete(i);
        if (!me.cancelled) open.delete(i), keep();
      }
    }
  };
  try {
    const ended = await Promise.allSettled(Array.from({ length: Math.max(atOnce, 1) }, lane));
    const broke = ended.find((x) => x.reason);
    if (broke) throw broke.reason;
    const left = stopped ? [...half.map(([i]) => items[i]), ...items.slice(next)] : [];
    return { ok: true, batch: true, cancelled: me.cancelled, done, total, skipped, stopped, again: { items: [...skipped.flatMap((s) => s.item || []), ...left], opts }, file, uri, local: items.every((x) => /^file:/i.test(x.url)), history: store.list() };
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
  for (const id of [q?.entryId, ...(q?.open || []).map((x) => x[1])]) if (id) jobs.discard(id);
  queue.clear();
  return store.list();
}

// Holds the lanes at a gate, which resume() or cancel() opens.
function hold(b) {
  b.paused = true;
  b.gate = new Promise((resolve) => (b.wake = resolve));
}
const release = (b) => {
  b.paused = false;
  b.wake?.();
};

// Pauses what downloads now; what ffmpeg works on ends first. Returns whether a list runs.
const BUSY = /(Downloading clip|Making video|Converting to MP3|Converting|Changing speed|Removing sound|Removing music|Sharpening|Adding details|Splitting into chapters|Setting the volume|Making the GIF|Adding subtitles|Cropping|Joining|Finishing)$/;
function pause() {
  if (!batch) return false;
  if (batch.paused) return true;
  hold(batch);
  const now = [...batch.now.values()];
  jobs.pause(now.filter((x) => x.id && !BUSY.test(x.stage)).map((x) => x.id));
  batch.send({ paused: true });
  return true;
}

function cancel() {
  if (!batch) return;
  batch.cancelled = true;
  release(batch);
}

const resume = () => batch && release(batch);

module.exports = { run, pause, cancel, resume, restore, discardSaved, saved: queue.state };
