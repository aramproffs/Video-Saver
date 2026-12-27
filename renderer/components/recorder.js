import { $, h } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';
import { formatDuration } from '../lib/time.js';
import { showToast } from './toast.js';
import { showFile } from '../lib/open-file.js';
import { canReport, copyDetails } from '../lib/failure-details.js';

// Live streams being recorded (downloader/live.js), in a panel of their own: they go on next to the downloads, which
// neither wait for them nor hold them up. "Re-download" of one is here too: a stream that has ended is downloaded. Each says how long and how large it is, with Stop and save and Cancel.
const root = $('recordings');
const list = $('recordings-list');
let app = {}; // { onHistory(list), onEnd(ok, canceled), onChange(), again(job) }
let rows = []; // { job, id: its history entry's, once it is known, title, li, text, stop, cancel, failed }

export const init = (handlers) => (app = handlers);
export const has = (key) => rows.some((r) => !r.failed && r.job.key === key);
export const busy = () => rows.some((r) => !r.failed);

function draw() {
  root.hidden = !rows.length;
  list.replaceChildren(...rows.map((r) => r.li));
  app.onChange();
}
function drop(row) {
  rows = rows.filter((r) => r !== row);
  draw();
}

function make(job) {
  const text = h('p', { className: 'queue-meta', textContent: 'Starting' });
  const button = (label, onclick, style = 'ghost') => h('button', { className: `btn btn-${style}`, type: 'button', textContent: label, onclick });
  const row = { job, id: '', title: job.title, text };
  row.stop = button('Stop and save', () => {
    row.stop.disabled = row.cancel.disabled = true;
    window.api.stopRecording(row.id);
  }, 'secondary');
  row.cancel = button('Cancel', () => window.api.cancelRecording(row.id));
  row.stop.disabled = row.cancel.disabled = true; // until it is known by its id
  row.actions = h('div', { className: 'queue-actions' }, row.stop, row.cancel);
  row.li = h('li', { className: 'recording' }, job.thumb ? h('img', { className: 'queue-thumb', alt: '', src: job.thumb }) : h('span', { className: 'queue-thumb' }), h('div', { className: 'queue-text' }, h('p', { className: 'queue-title', textContent: job.title, title: job.title, dir: 'auto' }), text), row.actions);
  // kept: what was recorded is still there (its row under Recent downloads has it too), and trying again saves that.
  row.fail = (reason, report, kept) => {
    row.failed = true;
    row.li.classList.add('is-failed');
    text.textContent = `Failed: ${reason}${kept ? ' What was recorded is kept.' : ''}`;
    row.actions.replaceChildren(
      button('Try again', () => (drop(row), app.again(kept ? { ...job, run: () => window.api.resume(row.id) } : job)), 'secondary'),
      ...(canReport(report) ? [button('Copy details', () => copyDetails(report))] : []),
      button('Remove', () => drop(row))
    );
  };
  return row;
}

// job: as runner.js runs them. Resolves once the recording has ended.
export async function start(job) {
  if (has(job.key)) return;
  const row = make(job);
  rows = rows.filter((r) => !r.failed || r.id !== job.save?.id); // its failed one, resumed from Recent downloads
  rows.push(row);
  draw();
  const pending = job.run();
  // Resume: main marks the entry as running before it answers this, so its row disappears.
  window.api.getSettings().then((s) => rows.includes(row) && !row.failed && app.onHistory(s.history));
  const r = await pending.catch((e) => ({ ok: false, error: e?.message || 'Download failed. Try again.' }));
  if (r.history) app.onHistory(r.history);
  if (r.ok && !r.paused) {
    drop(row);
    showToast(`${row.recorded ? 'Recording saved' : 'Saved'}: ${r.result.title}`, 'Show in folder', () => showFile(r.result.file));
  } else if (r.ok || r.cancelled) drop(row);
  else {
    row.id = r.id || row.id;
    row.fail(r.error, { site: job.site, error: r.error, detail: r.detail }, r.recorded);
    app.onChange();
  }
  app.onEnd(!!r.ok && !r.paused, !!(r.cancelled || r.paused));
}

// A progress event of a recording ({ recording: { id, title }, live: { seconds, bytes, saving } }).
export function progress(p) {
  const row = rows.find((r) => r.id === p.recording.id) || rows.find((r) => !r.id && !r.failed && r.title === p.recording.title) || rows.find((r) => !r.id && !r.failed);
  if (!row) return;
  if (!row.id) {
    row.id = p.recording.id;
    row.cancel.disabled = false;
  }
  const { seconds = 0, bytes = 0, saving } = p.live || {};
  row.recorded ||= !!p.live;
  if (saving) row.stop.disabled = row.cancel.disabled = true;
  else row.stop.disabled = !(bytes > 0);
  row.text.textContent = saving ? 'Saving' : bytes > 0 ? `${formatDuration(seconds)}, ${formatBytes(bytes)}` : p.stage === 'Recording' ? 'Starting' : `${p.stage || 'Starting'}${p.percent > 0 ? ` ${Math.floor(p.percent * 100)}%` : ''}`;
}
