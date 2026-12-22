import { $, h, helpTip } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';
import { parseRange, inRange, RANGE_ERROR } from '../lib/range.js';
import * as layout from './wide-layout.js';

const root = $('playlist');
const list = $('playlist-list');
const count = $('playlist-count');
const more = $('playlist-more');
const all = $('playlist-all');
const none = $('playlist-none');
const fresh = $('playlist-new');
const actions = root.querySelector('.playlist-actions');
const range = $('playlist-range');
const rangeMsg = $('playlist-range-msg');
const moreMsg = $('playlist-more-msg');
const rest = $('playlist-rest');
const restText = $('playlist-rest-text');
const restButton = $('playlist-rest-button');
const find = $('playlist-find');
const noneFound = $('playlist-none-found');
const FIND_FROM = 8; // rows from which the search box shows

let rows = []; // { entry, input, meta }
let running = []; // the video ids in the order the batch downloads them
let runningRows = []; // and the row each was in when it was started (a list may hold a video twice)
let total = null; // the list's length when known (YouTube playlists, TikTok playlists)
let noun = 'video'; // what the list holds, as app.js names it
let nextPage = null; // where the next page starts, when the host says (else after the rows listed)
let locked = false; // a download is running
let filling = false; // "Select all 132" is loading the rest
let restNew = false; // that line is about the new ones only ("New" was pressed)
let onChange = () => {};
let onMore = null;

// "1 of 132 selected": the list's real length, not just the rows listed so far ("100+" when unknown).
function updateCount() {
  const picked = rows.filter((r) => r.input.checked).length;
  const of = more.hidden ? rows.length : total > rows.length ? total : `${rows.length}+`;
  count.textContent = `${picked} of ${of} selected`;
  actions.hidden = rows.length < 2; // select tools only for lists of several videos
  const whole = restNew ? rows.every((r) => r.input.checked === !r.downloaded) : picked === rows.length;
  if (!filling && (!whole || more.hidden)) rest.hidden = true;
  layout.setCount(of);
  updateNew();
  onChange();
}

// "New (7)" picks the listed ones not downloaded yet; it shows once some are.
function updateNew() {
  const n = matching().filter((r) => !r.downloaded).length;
  fresh.hidden = !rows.some((r) => r.downloaded);
  fresh.textContent = `New (${n})`;
  fresh.disabled = locked || filling || !n;
}

// "Find in this list": rows whose title holds the text; All and None then act on those only.
const matching = () => rows.filter((r) => !r.li.hidden);
function filter() {
  const q = find.value.trim().toLowerCase();
  for (const r of rows) r.li.hidden = !!q && !r.entry.title.toLowerCase().includes(q);
  find.hidden = rows.length < FIND_FROM && !q;
  const none = !!q && !matching().length;
  list.hidden = none;
  noneFound.textContent = none ? `No titles match "${find.value.trim()}".${more.hidden ? '' : ' Load more to search further.'}` : '';
}
find.addEventListener('input', () => {
  filter();
  updateNew();
  list.scrollTop = 0;
  rest.hidden = rest.hidden || !!find.value.trim(); // "Select all 132" is about the whole list
});

// number: its place in the list, which "Select" takes.
function row(entry, checked, number) {
  const input = h('input', { type: 'checkbox', checked, disabled: locked });
  const length = entry.duration ? formatDuration(entry.duration) : '';
  const meta = h('span', { className: 'playlist-meta', textContent: length });
  const img = h('img', { alt: '', loading: 'lazy', src: entry.thumbnail || '' });
  img.addEventListener('error', () => (img.style.visibility = 'hidden'));
  const text = h('span', { className: 'playlist-text' }, h('span', { className: 'playlist-title', textContent: entry.title, title: entry.title, dir: 'auto' }), meta);
  const li = h('li', {}, h('label', { className: 'playlist-item' }, input, h('span', { className: 'playlist-number', textContent: number }), img, text));
  const r = { entry, input, meta, li, length };
  input.addEventListener('change', () => (pick(r, input.checked), updateCount()));
  return r;
}

// The user's own choice (picked) stays when the row turns out to be downloaded already (markDownloaded).
const pick = (r, on) => (r.input.checked = r.picked = on);

// Only the list's first video starts selected; rows added by Load more start unselected.
function add(entries) {
  const added = entries.map((e, i) => row(e, !rows.length && i === 0, rows.length + i + 1));
  rows.push(...added);
  list.style.setProperty('--digits', `${String(rows.length).length}ch`); // the numbers line up
  list.append(...added.map((r) => r.li));
  filter();
  updateCount();
  marked = onAdded(entries.map((e) => e.id));
  return added;
}

// The next page; a failure is shown under Load more (which stays, to try again). Returns the added rows (none when a
// page holds only unavailable videos), or null when it failed.
// A page that arrives after another link was loaded is dropped (null).
let shown = 0; // which list is shown
async function loadMore() {
  const asked = shown;
  more.disabled = range.disabled = true;
  more.classList.add('is-loading');
  moreMsg.textContent = '';
  const r = await onMore(nextPage ?? rows.length);
  if (asked !== shown) return null;
  more.classList.remove('is-loading');
  more.disabled = range.disabled = locked || filling;
  if (!r.ok) {
    moreMsg.textContent = r.error;
    return null;
  }
  more.hidden = !r.hasMore;
  nextPage = r.next ?? null;
  return add(r.entries);
}

let onAdded = () => {};
let marked = null; // resolves once the last added rows are marked "Downloaded"

export function init(handlers) {
  ({ onChange, onMore, onAdded } = handlers);
}

// Marks videos already downloaded in the current format; newly listed ones also start unselected.
// checked: the videos that were looked up (a new page's); the other rows keep their marks.
export function markDownloaded(ids, unselect, checked) {
  const done = new Set(ids);
  const asked = new Set(checked);
  for (const r of rows) {
    if (!asked.has(r.entry.id)) continue;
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
  noun = info.noun || (info.audioOnly ? 'track' : 'video'); // an Instagram profile's posts, a music site's tracks
  filling = restNew = false;
  more.classList.remove('is-loading');
  all.disabled = none.disabled = more.disabled = range.disabled = restButton.disabled = locked;
  rows = [];
  list.replaceChildren();
  range.value = find.value = rangeMsg.textContent = moreMsg.textContent = '';
  total = info.total || null;
  more.hidden = !info.hasMore;
  nextPage = info.next ?? null;
  rest.hidden = true;
  add(info.entries);
  root.hidden = false;
  layout.setList(true);
}

export function hide() {
  shown++;
  root.hidden = true;
  layout.setList(false);
  rows = [];
  list.replaceChildren();
}

// row: its place in the list, so a video listed twice gets its status on the right row.
export const selected = () => rows.flatMap((r, row) => (r.input.checked ? [{ id: r.entry.id, url: r.entry.url, title: r.entry.title, row }] : []));
export const loaded = () => rows.length;

export function setDisabled(disabled) {
  locked = disabled;
  for (const r of rows) r.input.disabled = disabled;
  all.disabled = none.disabled = more.disabled = range.disabled = restButton.disabled = disabled;
}

// Called when a batch starts: the ids of the videos it covers, in order. The rows are found by id, so a
// batch from the queue marks its list only while that list is shown.
export function startBatch(ids, at = []) {
  running = ids;
  runningRows = at;
}

// Per-item status from progress events: { index, status, reason }, percent while downloading.
export function setStatus({ index, status, reason }, percent) {
  const id = running[index];
  const r = rows[runningRows[index]]?.entry.id === id ? rows[runningRows[index]] : rows.find((row) => row.entry.id === id);
  if (!r) return;
  const text = { downloading: percent != null ? `${Math.round(percent * 100)}%` : 'Downloading', paused: 'Paused', done: 'Done', skipped: 'Skipped' }[status];
  r.meta.textContent = text;
  r.meta.title = reason || '';
  r.meta.className = `playlist-meta is-${status}`;
  if (status === 'done') (r.downloaded = true), updateNew();
  // The row comes into view inside the list only: the page stays where the user is reading.
  if (status === 'downloading' && percent == null && !r.li.hidden) {
    const box = list.getBoundingClientRect();
    const at = r.li.getBoundingClientRect();
    if (at.top < box.top) list.scrollTop += at.top - box.top;
    else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom;
  }
}

// "Select all" picks the rows listed so far. When the list has more, it then offers the rest, as mail
// apps do: "All 100 listed videos are selected. Select all 132".
all.addEventListener('click', () => {
  restNew = false;
  matching().forEach((r) => pick(r, true));
  updateCount();
  offerRest(`All ${rows.length} listed ${noun}s are selected.`, total > rows.length ? `Select all ${total}` : 'Select the rest too');
});
// "New" leaves out what is downloaded already, here and in the rest.
fresh.addEventListener('click', () => {
  restNew = true;
  matching().forEach((r) => pick(r, !r.downloaded));
  updateCount();
  offerRest(`The new ones of the ${rows.length} listed ${noun}s are selected.`, 'Find new ones in the rest too');
});
function offerRest(text, button) {
  if (more.hidden || find.value.trim()) return;
  restText.textContent = text;
  restButton.lastElementChild.textContent = button;
  rest.hidden = false;
}
none.addEventListener('click', () => (matching().forEach((r) => pick(r, false)), updateCount()));
// Pages loaded one after another (the rest after "Select all", or up to a number typed in the box): the line under
// the list says how far it is, and its button is Stop. A download starting or a failed page stops it too.
let stopped = false;
function startFilling() {
  filling = true;
  stopped = false;
  all.disabled = none.disabled = fresh.disabled = true;
  restButton.disabled = false;
  restButton.lastElementChild.textContent = 'Stop';
  rest.hidden = false;
}
function endFilling() {
  filling = false;
  all.disabled = none.disabled = more.disabled = range.disabled = restButton.disabled = locked;
  updateNew();
  rest.hidden = true; // done, stopped, or a page failed (its error shows under Load more)
}

// Loads the remaining pages, selecting them as they come.
restButton.addEventListener('click', async () => {
  if (filling) return void (stopped = true); // Stop
  const asked = shown;
  startFilling();
  while (!more.hidden && !locked && !stopped) {
    const added = await loadMore();
    if (!added || locked) break;
    if (restNew) await marked;
    if (asked !== shown) return;
    added.forEach((r) => pick(r, !(restNew && r.downloaded)));
    restText.textContent = restNew ? `${rows.length} ${noun}s listed so far, ${rows.filter((r) => r.input.checked).length} of them new.` : `${rows.length} ${noun}s listed and selected so far.`;
    updateCount();
  }
  if (asked !== shown) return; // another list is shown now
  endFilling();
  updateCount();
});
more.addEventListener('click', async () => {
  const [first] = (await loadMore()) || [];
  // The new rows are below the ones in view: scroll the list to them.
  if (first && !first.li.hidden) list.scrollTop += first.li.getBoundingClientRect().top - list.getBoundingClientRect().top;
});
// "10" selects the first 10, "4-7" videos 4 to 7; numbers past the loaded rows load more pages first.
range.addEventListener('change', async () => {
  const text = range.value.trim();
  const ranges = text ? parseRange(text) : null;
  rangeMsg.textContent = text && !ranges ? RANGE_ERROR : '';
  if (!ranges) return;
  const asked = shown;
  const last = Math.max(...ranges.map(([, to]) => to));
  if (rows.length < last && !more.hidden && !locked && !filling) {
    startFilling();
    while (rows.length < last && !more.hidden && !locked && !stopped) {
      restText.textContent = `Listing ${noun}s up to ${last}: ${rows.length} so far.`;
      if (!(await loadMore())) break;
    }
    if (asked === shown) endFilling();
  }
  if (asked !== shown) return; // another link was loaded meanwhile
  if (last > rows.length && more.hidden) rangeMsg.textContent = `This list has only ${rows.length} ${noun}${rows.length === 1 ? '' : 's'}.`;
  if (!rows.some((_r, i) => inRange(ranges, i + 1))) return; // none of them: the choice stays as it is
  rows.forEach((r, i) => pick(r, inRange(ranges, i + 1)));
  updateCount();
});
helpTip($('playlist-range-btn'));
