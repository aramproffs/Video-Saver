import { $, h, helpTip } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';
import { parseRange, inRange, RANGE_ERROR } from '../lib/range.js';

const root = $('playlist');
const list = $('playlist-list');
const count = $('playlist-count');
const more = $('playlist-more');
const all = $('playlist-all');
const none = $('playlist-none');
const actions = root.querySelector('.playlist-actions');
const range = $('playlist-range');
const rangeMsg = $('playlist-range-msg');
const moreMsg = $('playlist-more-msg');
const rest = $('playlist-rest');
const restText = $('playlist-rest-text');
const restButton = $('playlist-rest-button');

let rows = []; // { entry, input, meta }
let running = []; // the video ids in the order the batch downloads them
let total = null; // the list's length when known (YouTube playlists, TikTok playlists)
let locked = false; // a download is running
let filling = false; // "Select all 132" is loading the rest
let onChange = () => {};
let onMore = null;

// "1 of 132 selected": the list's real length, not just the rows listed so far ("100+" when unknown).
function updateCount() {
  const picked = rows.filter((r) => r.input.checked).length;
  const of = more.hidden ? rows.length : total > rows.length ? total : `${rows.length}+`;
  count.textContent = `${picked} of ${of} selected`;
  actions.hidden = rows.length < 2; // select tools only for lists of several videos
  if (!filling && (picked < rows.length || more.hidden)) rest.hidden = true;
  onChange();
}

function row(entry, checked) {
  const input = h('input', { type: 'checkbox', checked, disabled: locked });
  const length = entry.duration ? formatDuration(entry.duration) : '';
  const meta = h('span', { className: 'playlist-meta', textContent: length });
  const img = h('img', { alt: '', loading: 'lazy', src: entry.thumbnail || '' });
  img.addEventListener('error', () => (img.style.visibility = 'hidden'));
  const text = h('span', { className: 'playlist-text' }, h('span', { className: 'playlist-title', textContent: entry.title, title: entry.title, dir: 'auto' }), meta);
  const li = h('li', {}, h('label', { className: 'playlist-item' }, input, img, text));
  input.addEventListener('change', updateCount);
  return { entry, input, meta, li, length };
}

// Only the list's first video starts selected; rows added by Load more start unselected.
function add(entries) {
  const added = entries.map((e, i) => row(e, !rows.length && i === 0));
  rows.push(...added);
  list.append(...added.map((r) => r.li));
  updateCount();
  onAdded(entries.map((e) => e.id));
  return added;
}

// The next page; a failure is shown under Load more (which stays, to try again). Returns the added rows.
// A page that arrives after another link was loaded is dropped.
let shown = 0; // which list is shown
async function loadMore() {
  const asked = shown;
  more.disabled = range.disabled = true;
  more.classList.add('is-loading');
  moreMsg.textContent = '';
  const r = await onMore(rows.length);
  if (asked !== shown) return [];
  more.classList.remove('is-loading');
  more.disabled = range.disabled = locked || filling;
  if (!r.ok) {
    moreMsg.textContent = r.error;
    return [];
  }
  more.hidden = !r.hasMore;
  return add(r.entries);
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
    if (r.downloaded && unselect && !was && !r.picked) r.input.checked = false; // "Select all 132" keeps them
    if (!r.meta.className.match(/is-(done|skipped|paused|downloading)/)) {
      r.meta.textContent = r.downloaded ? ['Downloaded', r.length].filter(Boolean).join(', ') : r.length;
    }
  }
  updateCount();
}

export const ids = () => rows.map((r) => r.entry.id);

// info: { entries, total, hasMore } from the main process.
export function show(info) {
  shown++;
  filling = false;
  more.classList.remove('is-loading');
  more.disabled = range.disabled = locked;
  rows = [];
  list.replaceChildren();
  range.value = rangeMsg.textContent = moreMsg.textContent = '';
  total = info.total || null;
  more.hidden = !info.hasMore;
  rest.hidden = true;
  add(info.entries);
  root.hidden = false;
}

export function hide() {
  shown++;
  root.hidden = true;
  rows = [];
  list.replaceChildren();
}

export const selected = () => rows.filter((r) => r.input.checked).map((r) => ({ id: r.entry.id, url: r.entry.url, title: r.entry.title }));
export const loaded = () => rows.length;

export function setDisabled(disabled) {
  locked = disabled;
  for (const r of rows) r.input.disabled = disabled;
  all.disabled = none.disabled = more.disabled = range.disabled = restButton.disabled = disabled;
}

// Called when a batch starts: the ids of the videos it covers, in order. The rows are found by id, so a
// batch from the queue marks its list only while that list is shown.
export function startBatch(ids) {
  running = ids;
}

// Per-item status from progress events: { index, status, reason }, percent while downloading.
export function setStatus({ index, status, reason }, percent) {
  const r = rows.find((row) => row.entry.id === running[index]);
  if (!r) return;
  const text = { downloading: percent != null ? `${Math.round(percent * 100)}%` : 'Downloading', paused: 'Paused', done: 'Done', skipped: 'Skipped' }[status];
  r.meta.textContent = text;
  r.meta.title = reason || '';
  r.meta.className = `playlist-meta is-${status}`;
  // The row comes into view inside the list only: the page stays where the user is reading.
  if (status === 'downloading' && percent == null) {
    const box = list.getBoundingClientRect();
    const at = r.li.getBoundingClientRect();
    if (at.top < box.top) list.scrollTop += at.top - box.top;
    else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom;
  }
}

// "Select all" picks the rows listed so far. When the list has more, it then offers the rest, as mail
// apps do: "All 100 listed videos are selected. Select all 132".
all.addEventListener('click', () => {
  rows.forEach((r) => (r.input.checked = true));
  updateCount();
  if (more.hidden) return;
  restText.textContent = `All ${rows.length} listed videos are selected.`;
  restButton.lastElementChild.textContent = total > rows.length ? `Select all ${total}` : 'Select the rest too';
  rest.hidden = false;
});
none.addEventListener('click', () => (rows.forEach((r) => (r.input.checked = false)), updateCount()));
// Loads the remaining pages, selecting them as they come; stops if a download starts or a page fails.
restButton.addEventListener('click', async () => {
  filling = true;
  restButton.disabled = all.disabled = none.disabled = true;
  restButton.classList.add('is-loading');
  while (!more.hidden && !locked) {
    const added = await loadMore();
    if (!added.length || locked) break;
    added.forEach((r) => ((r.input.checked = true), (r.picked = true)));
    restText.textContent = `${rows.length} videos listed and selected so far.`;
    updateCount();
  }
  filling = false;
  restButton.classList.remove('is-loading');
  restButton.disabled = all.disabled = none.disabled = more.disabled = range.disabled = locked;
  rest.hidden = true; // done, stopped by a download, or a page failed (its error shows under Load more)
  updateCount();
});
more.addEventListener('click', async () => {
  const [first] = await loadMore();
  // The new rows are below the ones in view: scroll the list to them.
  if (first) list.scrollTop += first.li.getBoundingClientRect().top - list.getBoundingClientRect().top;
});
// "10" selects the first 10, "4-7" videos 4 to 7; numbers past the loaded rows load more pages first.
range.addEventListener('change', async () => {
  const text = range.value.trim();
  const ranges = text ? parseRange(text) : null;
  rangeMsg.textContent = text && !ranges ? RANGE_ERROR : '';
  if (!ranges) return;
  const asked = shown;
  const last = Math.max(...ranges.map(([, to]) => to));
  while (rows.length < last && !more.hidden && !locked && (await loadMore()).length);
  if (asked !== shown) return; // another link was loaded meanwhile
  rows.forEach((r, i) => (r.input.checked = inRange(ranges, i + 1)));
  updateCount();
});
helpTip($('playlist-range-btn'));
