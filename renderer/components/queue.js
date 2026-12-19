import { $, h, icons } from '../lib/dom.js';

// "Up next": downloads added while another one runs, started one after another by app.js. A job is
// { key, title, thumb, detail, run() }; key tells two downloads of the same link and options apart.
// A job that failed while others waited stays listed with its reason, Retry and Remove.
const root = $('queue');
const title = $('queue-title');
const list = $('queue-list');
let entries = []; // { job, failed: '' or the reason }
let onRetry = () => {};
let onChange = () => {}; // an entry was removed by hand: the Download button may offer it again

export function init(handlers) {
  ({ onRetry, onChange } = handlers);
}

const waiting = () => entries.filter((e) => !e.failed);
export const count = () => waiting().length;
export const has = (key) => waiting().some((e) => e.job.key === key);

export function add(job) {
  entries.push({ job, failed: '' });
  render();
}

// The next waiting job, taken off the list; null when none waits.
export function next() {
  const entry = waiting()[0];
  if (!entry) return null;
  entries = entries.filter((e) => e !== entry);
  render();
  return entry.job;
}

export function fail(job, reason) {
  entries.push({ job, failed: reason });
  render();
}

function remove(entry) {
  entries = entries.filter((e) => e !== entry);
  render();
  onChange();
}

function row(entry) {
  const { job, failed } = entry;
  const thumb = job.thumb ? h('img', { className: 'queue-thumb', alt: '', src: job.thumb }) : h('span', { className: 'queue-thumb' });
  thumb.addEventListener?.('error', () => (thumb.style.visibility = 'hidden'));
  const actions = [];
  if (failed) {
    // Submitted like a new download (runner.js): one that is running or waiting again meanwhile is not added twice.
    const retry = () => {
      remove(entry);
      onRetry(job);
    };
    actions.push(h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Retry', onclick: retry }));
  }
  actions.push(h('button', { className: 'btn btn-ghost btn-icon', type: 'button', innerHTML: icons.x, title: 'Remove', ariaLabel: `Remove ${job.title}`, onclick: () => remove(entry) }));
  return h(
    'li',
    { className: failed ? 'is-failed' : '' },
    thumb,
    h('div', { className: 'queue-text' }, h('p', { className: 'queue-title', textContent: job.title, title: job.title, dir: 'auto' }), h('p', { className: 'queue-meta', textContent: failed ? `Failed: ${failed}` : job.detail })),
    h('div', { className: 'queue-actions' }, ...actions)
  );
}

function render() {
  window.api.setWaiting?.(count()); // desktop: quitting with downloads waiting asks first
  root.hidden = !entries.length;
  title.textContent = count() ? `Up next (${count()})` : 'Not downloaded';
  list.replaceChildren(...entries.map(row));
}
