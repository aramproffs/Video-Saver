import { $, h, icons } from '../lib/dom.js';
import { showToast } from './toast.js';
import { wantsCookies, addCookies } from './add-cookies.js';
import * as whenDone from './when-done.js';
import { canReport, copyDetails } from '../lib/failure-details.js';

// "Up next": downloads added while another one runs, started one after another by app.js. A job is
// { key, title, thumb, detail, run(), save }; key tells two downloads of the same link and options apart. Those
// waiting are kept for the next start (save: the call run() makes, as plain data) and then wait for Start, or for
// the next download to end. Dragging a row's grip (or its arrow keys) changes the order.
// A job that failed while others waited stays listed with its reason, Retry and Remove.
const root = $('queue');
const title = $('queue-title');
const list = $('queue-list');
const startButton = $('queue-start');
const clearButton = $('queue-clear');
const kept = $('queue-kept');
let entries = []; // { job, failed: '' or the reason, id: of the failed download, for its partial files }
let onRetry = () => {};
let onChange = () => {}; // an entry was removed by hand: the Download button may offer it again
let onDrop = () => {}; // a failed download (its id) will not be tried again
let held = false; // those of the last session: nothing starts them but Start or another download's end
let restored = false; // the kept ones are in the list: only then is it saved again
let onStart = () => {};
let listRuns = false; // the running download is a list: "When everything is finished" is offered then too
let locked = false; // the history is locked: what the last session left names no videos
let onEdit = () => {}; // a waiting download goes back into the form (its job)
let edited = null; // { url, at }: the one that did, so that it gets its place back when it is queued again
const retryButton = $('queue-retry');

// runJob: makes run() from a kept job's `save` (app.js).
export function init(handlers) {
  ({ onRetry, onChange, onDrop, onStart, onEdit } = handlers);
  startButton.addEventListener('click', () => onStart());
  retryButton.addEventListener('click', () => {
    const failed = entries.filter((e) => e.failed);
    entries = entries.filter((e) => !e.failed);
    render();
    for (const e of failed) onRetry(e.job);
  });
}

export function restore(jobs, runJob) {
  restored = true;
  if (!jobs.length) return;
  held = !entries.length;
  entries.unshift(...jobs.map((job) => ({ job: { ...job, run: runJob(job.save) }, failed: '', old: true })));
  render();
}
export const isHeld = () => held && count() > 0;
export function setLocked(value) {
  locked = value;
  render();
}

export function setListRuns(value) {
  listRuns = value;
  render();
}

const waiting = () => entries.filter((e) => !e.failed);
export const count = () => waiting().length;
export const has = (key) => waiting().some((e) => e.job.key === key);

export function add(job) {
  const at = edited && edited.url === job.form?.url ? edited.at : entries.length;
  edited = null;
  entries.splice(at, 0, { job, failed: '' });
  render();
}

// Its name was pressed: the form gets its link and options, and it leaves the list until it is queued again.
function edit(entry) {
  const at = entries.indexOf(entry);
  edited = { url: entry.job.form.url, at };
  remove(entry);
  onEdit(entry.job);
  showToast('Back in the form. Queue it again when it is right.', 'Undo', () => {
    if (!has(entry.job.key)) entries.splice(at, 0, entry);
    edited = null;
    render();
    onChange();
    if (!held) onStart(); // the running download may have ended meanwhile
  });
}

// The next waiting job, taken off the list; null when none waits.
export function next() {
  held = false;
  const entry = waiting()[0];
  if (!entry) return null;
  entries = entries.filter((e) => e !== entry);
  render();
  return entry.job;
}

// report: for "Copy details" (lib/failure-details.js).
export function fail(job, reason, id, report) {
  entries.push({ job, failed: reason, id, report });
  render();
}

// Takes a job off the list by its key (its unfinished download was removed from the history).
export function drop(key) {
  const entry = entries.find((e) => e.job.key === key);
  if (entry) remove(entry);
}

function remove(entry) {
  entries = entries.filter((e) => e !== entry);
  render();
  onChange();
}

// Empties the list; Undo puts everything back. Failed ones keep their partial files until then.
clearButton.addEventListener('click', () => {
  const gone = entries;
  let undone = false;
  entries = [];
  render();
  onChange();
  setTimeout(() => !undone && gone.forEach((e) => e.id && onDrop(e.id)), 8500);
  showToast(`${gone.length === 1 ? '1 download' : `${gone.length} downloads`} removed from the list.`, 'Undo', () => {
    undone = true;
    entries = [...gone, ...entries.filter((e) => !gone.some((g) => g.job.key === e.job.key))];
    render();
    onChange();
    if (!held) onStart(); // the running download may have ended meanwhile
  });
});

// Moves an entry to another place in the list.
function move(entry, to) {
  const rest = entries.filter((e) => e !== entry);
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, entry);
  entries = rest;
}

// The grip: dragged, its row changes places with those it passes; the arrow keys move it one place.
function grip(entry) {
  const button = h('button', { className: 'grip', type: 'button', innerHTML: icons.grip, title: 'Drag to change the order', ariaLabel: `Move ${nameOf(entry)}: arrow up or down` });
  button.addEventListener('keydown', (e) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    move(entry, entries.indexOf(entry) + by);
    render();
    list.children[entries.indexOf(entry)]?.querySelector('.grip')?.focus();
  });
  button.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const li = button.closest('li');
    button.setPointerCapture(e.pointerId);
    li.classList.add('is-dragged');
    const middle = (x) => x.getBoundingClientRect().top + x.offsetHeight / 2;
    // The rows it passes move, not this one: a row taken out of the page would lose the pointer.
    const drag = ({ clientY: y }) => {
      for (let x; (x = li.nextElementSibling) && y > middle(x); ) li.before(x);
      for (let x; (x = li.previousElementSibling) && y < middle(x); ) li.after(x);
    };
    const end = () => {
      button.removeEventListener('pointermove', drag);
      li.classList.remove('is-dragged');
      if (!li.isConnected) return; // redrawn meanwhile (a download ended): the order stays
      move(entry, [...list.children].indexOf(li));
      render();
    };
    button.addEventListener('pointermove', drag);
    button.addEventListener('lostpointercapture', end, { once: true });
  });
  return button;
}

const nameOf = ({ job, old }) => (old && locked ? 'Hidden while the history is locked' : job.title);

function row(entry) {
  const { job, failed } = entry;
  const name = nameOf(entry);
  const thumb = job.thumb && name === job.title ? h('img', { className: 'queue-thumb', alt: '', src: job.thumb }) : h('span', { className: 'queue-thumb' });
  thumb.addEventListener?.('error', () => (thumb.style.visibility = 'hidden'));
  const actions = [];
  if (failed) {
    // Submitted like a new download (runner.js): one that is running or waiting again meanwhile is not added twice.
    const retry = () => {
      remove(entry);
      onRetry(job);
    };
    if (wantsCookies(failed)) actions.push(h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Add cookies', onclick: () => addCookies(retry) }));
    actions.push(h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Retry', onclick: retry }));
    if (canReport(entry.report)) actions.push(h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Copy details', onclick: () => copyDetails(entry.report) }));
  }
  actions.push(h('button', { className: 'btn btn-ghost btn-icon', type: 'button', innerHTML: icons.x, title: 'Remove', ariaLabel: `Remove ${name}`, onclick: () => (remove(entry), entry.id && onDrop(entry.id)) }));
  return h(
    'li',
    { className: failed ? 'is-failed' : '' },
    ...(entries.length > 1 ? [grip(entry)] : []),
    thumb,
    h('div', { className: 'queue-text' }, failed || !job.form || name !== job.title ? h('p', { className: 'queue-title', textContent: name, title: name, dir: 'auto' }) : h('button', { className: 'queue-title', type: 'button', textContent: name, title: `Change "${name}"`, dir: 'auto', onclick: () => edit(entry) }), h('p', { className: 'queue-meta', textContent: failed ? `Failed: ${failed}` : job.detail })),
    h('div', { className: 'queue-actions' }, ...actions)
  );
}

// Kept for the next start. failed: also those that failed, to try again then (before the computer shuts down).
export function keep(failed = false) {
  if (!restored) return;
  const list = entries.filter((e) => e.job.save && (!e.failed || (failed && !e.job.once)));
  window.api.saveUpNext(list.map(({ job: { key, title, thumb, detail, batch, once, save, form } }) => ({ key, title, thumb, detail, batch, once, save, form })));
}

function render() {
  keep();
  whenDone.offer(count() > 0 || listRuns);
  root.hidden = !entries.length;
  startButton.hidden = !isHeld();
  retryButton.hidden = entries.length - count() < 2;
  kept.hidden = !count();
  title.textContent = count() ? `Up next (${count()})` : 'Not downloaded';
  list.replaceChildren(...entries.map(row));
}
