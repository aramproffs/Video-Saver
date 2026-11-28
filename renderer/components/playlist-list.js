import { $, h } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';

const root = $('playlist');
const list = $('playlist-list');
const count = $('playlist-count');
const more = $('playlist-more');
const all = $('playlist-all');
const none = $('playlist-none');

let rows = []; // { entry, input, meta }
let running = []; // rows in the order the batch downloads them
let onChange = () => {};
let onMore = null;

function updateCount() {
  count.textContent = `${rows.filter((r) => r.input.checked).length} of ${rows.length} selected`;
  onChange();
}

function row(entry) {
  const input = h('input', { type: 'checkbox', checked: true });
  const length = entry.duration ? formatDuration(entry.duration) : '';
  const meta = h('span', { className: 'playlist-meta', textContent: length });
  const img = h('img', { alt: '', loading: 'lazy', src: entry.thumbnail || '' });
  img.addEventListener('error', () => (img.style.visibility = 'hidden'));
  const li = h('li', {}, h('label', { className: 'playlist-item' }, input, img, h('span', { className: 'playlist-title', textContent: entry.title, title: entry.title, dir: 'auto' }), meta));
  input.addEventListener('change', updateCount);
  return { entry, input, meta, li, length };
}

function add(entries) {
  const added = entries.map(row);
  rows.push(...added);
  list.append(...added.map((r) => r.li));
  updateCount();
  onAdded(entries.map((e) => e.id));
}

let onAdded = () => {};

export function init(handlers) {
  ({ onChange, onMore, onAdded } = handlers);
}

// Marks videos already downloaded in the current format; newly listed ones also start unselected.
export function markDownloaded(ids, unselect) {
  const done = new Set(ids);
  for (const r of rows) {
    const was = r.downloaded;
    r.downloaded = done.has(r.entry.id);
    if (r.downloaded && unselect && !was) r.input.checked = false;
    if (!r.meta.className.match(/is-(done|skipped|paused|downloading)/)) {
      r.meta.textContent = r.downloaded ? ['Downloaded', r.length].filter(Boolean).join(', ') : r.length;
    }
  }
  updateCount();
}

export const ids = () => rows.map((r) => r.entry.id);

// info: { entries, hasMore } from the main process.
export function show(info) {
  rows = [];
  list.replaceChildren();
  add(info.entries);
  more.hidden = !info.hasMore;
  root.hidden = false;
}

export function hide() {
  root.hidden = true;
  rows = [];
  list.replaceChildren();
}

export const selected = () => rows.filter((r) => r.input.checked).map((r) => ({ id: r.entry.id, url: r.entry.url, title: r.entry.title }));
export const loaded = () => rows.length;

export function setDisabled(disabled) {
  for (const r of rows) r.input.disabled = disabled;
  all.disabled = none.disabled = more.disabled = disabled;
}

// Called when a batch starts: remembers which rows it covers, in order.
export function startBatch() {
  running = rows.filter((r) => r.input.checked);
}

// Per-item status from progress events: { index, status, reason }, percent while downloading.
export function setStatus({ index, status, reason }, percent) {
  const r = running[index];
  if (!r) return;
  const text = { downloading: percent != null ? `${Math.round(percent * 100)}%` : 'Downloading', paused: 'Paused', done: 'Done', skipped: 'Skipped' }[status];
  r.meta.textContent = text;
  r.meta.title = reason || '';
  r.meta.className = `playlist-meta is-${status}`;
  if (status === 'downloading' && percent == null) r.li.scrollIntoView({ block: 'nearest' });
}

all.addEventListener('click', () => (rows.forEach((r) => (r.input.checked = true)), updateCount()));
none.addEventListener('click', () => (rows.forEach((r) => (r.input.checked = false)), updateCount()));
more.addEventListener('click', async () => {
  more.disabled = true;
  more.classList.add('is-loading');
  const r = await onMore(rows.length);
  more.classList.remove('is-loading');
  more.disabled = false;
  if (r.ok) {
    add(r.entries);
    more.hidden = !r.hasMore;
  }
});
