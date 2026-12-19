import * as progress from './components/progress.js';
import * as queue from './components/queue.js';
import * as history from './components/history.js';
import { showToast } from './components/toast.js';
import { play } from './lib/sound.js';
import { showFieldError, clearFieldErrors, boxName } from './lib/field-errors.js';

// Runs downloads one at a time: the one started now, then those waiting in the queue ("Up next").
// A job is { key, title, thumb, detail, run() }: run() starts it and resolves with how it ended; key is
// the link and options, so the form can tell whether it shows the running job. batch: { ids } for a list ({ links: true }: several link bars).
let running = null; // the job running, or paused (the queue waits for it)
let app = {}; // { prefs, shownKey(), onStart(job), onSettled(), onUpdate(retry) } from app.js

export const current = () => running;

export function init(handlers) {
  app = handlers;
  queue.init({ onRetry: submit, onChange: () => app.onSettled() });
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
  if (r.paused) {
    progress.showPaused(() => run({ ...job, run: () => window.api.resume(r.id) }), () => discard(r.id));
    return app.onSettled();
  }
  running = null;
  // With more waiting, the next one starts at once: a failure stays listed under Up next instead.
  const more = queue.count() > 0;
  const retry = r.id ? { ...job, run: () => window.api.resume(r.id) } : job; // continues the failed download
  const again = () => submit(retry);
  if (r.batch) {
    if (!more) progress.batchDone(r, !!job.batch?.links && r.done === r.total && app.shownKey() === job.key); // several link bars: "New link", as for one
    else if (!r.cancelled && !r.done) queue.fail(job, r.skipped?.[0]?.reason || 'None of the videos were downloaded.'); // canceled: dropped, as below
    else if (!r.cancelled && r.skipped.length) showToast(`Downloaded ${r.done} of ${r.total} from "${job.title}". Skipped "${r.skipped[0].title}"${r.skipped.length > 1 ? ` and ${r.skipped.length - 1} more` : ''}: ${r.skipped[0].reason}`, 'OK');
  } else if (r.ok) {
    if (!more) progress.done(r.result, { thumb: job.thumb, final: app.shownKey() === job.key });
  } else if (r.cancelled) {
    if (!more) progress.canceled(() => submit(job), r.local);
  } else if (more) {
    queue.fail(retry, r.error);
  } else {
    // The message goes to the box it belongs to (link, quality, folder...) when the form shows this
    // download; the result points there.
    const update = r.update && (() => app.onUpdate(again));
    if (app.shownKey() === job.key && showFieldError(r.field, r.error)) progress.error(`${r.local ? 'Could not save' : 'Download failed'}. The problem is shown at ${boxName(r.field)}.`, again, update, false);
    else progress.error(r.error, again, update);
  }
  app.onSettled();
  next();
}

// Drops the paused download (and its .part files); the queue goes on.
async function discard(id) {
  running = null;
  progress.hide();
  history.render(await window.api.discard(id));
  app.onSettled();
  next();
}
