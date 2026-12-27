import * as progress from './components/progress.js';
import * as queue from './components/queue.js';
import * as history from './components/history.js';
import * as whenDone from './components/when-done.js';
import { play } from './lib/sound.js';
import { showFieldError, clearFieldErrors, boxName } from './lib/field-errors.js';
import { wantsCookies } from './components/add-cookies.js';

// Runs downloads one at a time: the one started now, then those waiting in the queue ("Up next").
// A job is { key, title, thumb, detail, run() }: run() starts it and resolves with how it ended; key is
// the link and options, so the form can tell whether it shows the running job. batch: { ids } for a list ({ links: true }: several link bars).
// once: it cannot be started anew (Resume of an unfinished download, which a cancel removes). first: run() of a job
// that goes on from an earlier try, to start it anew.
let running = null; // the job running, or paused (the queue waits for it)
let app = {}; // { prefs, shownKey(), onStart(job), onSettled(), onIdle(canceled), onUpdate(retry), onEditWaiting(job), runJob(save) } from app.js

export const current = () => running;
// A download runs, is paused or is about to start; not when only downloads of the last session wait for Start.
export const busy = () => !!running || (queue.count() > 0 && !queue.isHeld());

export function init(handlers) {
  app = handlers;
  queue.init({ onEdit: (job) => app.onEditWaiting(job), onRetry: submit, onStart: next, onChange: () => app.onSettled(), onDrop: async (id) => history.render(await window.api.discard(id)) });
}

// Starts the job now, or adds it to the queue while another one runs or is paused. The same download (same
// key) already running or waiting is not added again: a double click saves one copy.
export function submit(job) {
  if (running?.key === job.key || queue.has(job.key)) return;
  if (running) queue.add(job);
  else run(job);
  app.onSettled();
}

function next() {
  const job = !running && queue.next();
  if (job) run(job);
}

// A live stream's recording ended (recorder.js), next to which downloads may still run. canceled: by hand, not failed.
export function recordingEnded(ok, canceled) {
  if (app.prefs.sound && ok) play('done', app.prefs);
  app.onSettled();
  if (!running && !queue.isHeld() && !queue.count()) app.onIdle(canceled);
}

// After a download ended: the next one, or everything is finished. canceled: that last one was, by hand.
function goOnOrRest(canceled) {
  next();
  if (!running) app.onIdle(canceled);
}

// What a list download skipped (and the rest, when it stopped) as a download of its own; null when nothing was.
function skippedOf(r, job) {
  if (!r.again?.items.length) return null;
  const { items, opts } = r.again;
  const save = { call: 'batch', items, opts, dir: job.save?.dir };
  return { key: `skipped ${JSON.stringify([items.map((v) => v.url), opts])}`, title: job.title, thumb: job.thumb, detail: `${items.length} skipped before`, batch: { ids: items.map((v) => v.id), rows: items.map((v) => v.row) }, save, run: app.runJob(save) };
}

async function run(job) {
  running = job;
  app.onSettled();
  if (app.shownKey() === job.key) clearFieldErrors();
  app.onStart(job);
  progress.start(job.title);
  const pending = job.run();
  // Main marks the entry as running before it answers this, so its Resume/Remove row disappears.
  window.api.getSettings().then((s) => running === job && history.render(s.history)); // not once it has ended: its result is newer
  // A call that throws (instead of answering with an error) must not leave every later download waiting.
  const r = await pending.catch((e) => ({ ok: false, error: e?.message || 'Download failed. Try again.' }));
  if (r.history) history.render(r.history);
  if (app.prefs.sound && r.ok && !r.paused && !r.cancelled && (!r.batch || r.done > 0)) play('done', app.prefs); // no sound for failures
  const first = job.first || job.run;
  if (r.paused) {
    progress.showPaused(() => run({ ...job, first, run: () => window.api.resume(r.id) }), () => discard(r.id));
    return app.onSettled();
  }
  running = null;
  // With more waiting, the next one starts at once: a failure stays listed under Up next instead.
  const more = queue.count() > 0;
  // So does one before the computer shuts down: Up next is kept, the result under the button is not.
  const listFailed = more || whenDone.chosen() === 'shutdown';
  // Continues the failed download; anew when it was removed meanwhile (Clear history).
  const goOn = async () => {
    const x = await window.api.resume(r.id);
    return x.gone && !job.once ? first() : x;
  };
  const retry = r.id ? { ...job, first, run: goOn } : job;
  const again = () => submit(retry);
  const report = { site: job.site, error: r.error, detail: r.detail }; // "Copy details"
  if (r.batch) {
    const rest = skippedOf(r, job);
    if (!more) progress.batchDone(r, !!job.batch?.links && r.done === r.total && app.shownKey() === job.key, rest && (() => submit(rest))); // several link bars: "New link", as for one
    // Only what was skipped is listed, to try again; canceled: dropped, as below.
    if (listFailed && !r.cancelled && rest) queue.fail(rest, `${rest.save.items.length} of ${r.total} not ${r.local ? 'saved' : 'downloaded'}. ${r.skipped[0].reason}`);
  } else if (r.ok) {
    if (!more) progress.done(r.result, { thumb: job.thumb, final: app.shownKey() === job.key });
  } else if (r.cancelled) {
    if (!more) progress.canceled(!job.once && (() => submit({ ...job, run: first })), r.local); // canceled: nothing is left to go on with
  } else if (listFailed) {
    if (!more) progress.hide();
    queue.fail(retry, r.error, r.id, report);
  } else {
    // The message goes to the box it belongs to (link, quality, folder...) when the form shows this
    // download; the result points there.
    const update = r.update && (() => app.onUpdate(again));
    if (app.shownKey() === job.key && showFieldError(r.field, r.error)) progress.error(`${r.local ? 'Could not save' : 'Download failed'}. The problem is shown at ${boxName(r.field)}.`, again, update, false, wantsCookies(r.error), report);
    else progress.error(r.error, again, update, true, false, report);
  }
  app.onSettled();
  goOnOrRest(!!r.cancelled);
}

// Drops the paused download (and its .part files); the queue goes on.
async function discard(id) {
  running = null;
  progress.hide();
  history.render(await window.api.discard(id));
  app.onSettled();
  goOnOrRest(true);
}
