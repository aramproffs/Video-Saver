import { $, h } from '../lib/dom.js';
import { formatDuration, parseTime } from '../lib/time.js';
import * as bar from './clip-bar.js';

const section = $('clip-section');
const on = $('clip-on');
const fields = $('clip-fields');
const start = $('clip-start');
const end = $('clip-end');
const hint = $('clip-hint');
const msg = $('clip-msg');
const chapterRow = $('clip-chapters');
const chapter = $('clip-chapter');
let duration = 0;
let chapters = []; // [{ title, start, end }] in seconds, when the video has them

function showError(text) {
  msg.textContent = text;
  start.setAttribute('aria-invalid', String(!!text));
  end.setAttribute('aria-invalid', String(!!text));
}

// Start and end in seconds (null when unreadable). An empty field is the start or the end of the video,
// as its placeholder shows (the end only when the video's length is known).
export function range() {
  const s = start.value.trim() ? parseTime(start.value) : 0;
  const e = end.value.trim() ? parseTime(end.value) : duration || null;
  return { start: s, end: e };
}

// { clip: null } when off or the whole video, { clip: { start, end } } in seconds, or { error } (also shown below the fields).
export function read() {
  if (!on.checked) return { clip: null };
  const { start: s, end: e } = range();
  let error = '';
  if (s == null || (e == null && end.value.trim())) error = 'Use seconds or mm:ss, for example 90 or 1:30.';
  else if (e == null) error = 'Enter an end time: the length of this video is not known.';
  else if (s >= e) error = 'Start must be before end.';
  // The length shows rounded ("0:15" for 14.6 s), so that end is fine; the cut stops at the end anyway.
  else if (duration && e > Math.ceil(duration)) error = `End must be within the video (${formatDuration(duration)}).`;
  showError(error);
  if (error) return { error };
  return { clip: s === 0 && duration && e >= duration ? null : { start: s, end: e } }; // the whole video needs no cutting
}

// Shown only once a single video's info is loaded.
// info: the video's, for its chapters and the frames on the bar.
export function reset(seconds, info) {
  duration = seconds || 0;
  chapters = info?.chapters || [];
  chapterRow.hidden = true;
  chapter.replaceChildren(
    h('option', { value: '', textContent: 'Choose a chapter', disabled: true, hidden: true }),
    ...chapters.map((c, i) => h('option', { value: String(i), textContent: `${i + 1}. ${c.title} (${formatDuration(c.start)} to ${formatDuration(c.end)})` }))
  );
  chapter.value = '';
  section.hidden = seconds === undefined;
  on.checked = false;
  fields.hidden = true;
  start.value = end.value = '';
  end.placeholder = duration ? formatDuration(duration) : '1:30'; // the example matches the video
  bar.show(duration, info);
  bar.setHidden(true);
  hint.textContent = duration ? `Video length: ${formatDuration(duration)}` : '';
  showError('');
}

// Each chapter becomes a file of its own (chapter-files.js): no clip then.
export function setOff(off) {
  if (off && on.checked) on.click();
  on.disabled = off;
}

export function setDisabled(disabled) {
  on.disabled = start.disabled = end.disabled = chapter.disabled = disabled;
}

// The fields sit in "More options", which opens, so a Download that stopped at them shows why.
export function focus() {
  section.closest('details').open = true;
  (range().start == null ? start : end).focus();
}

on.addEventListener('change', () => {
  fields.hidden = !on.checked;
  chapterRow.hidden = !on.checked || !chapters.length;
  bar.setHidden(!on.checked);
  showError('');
  // Not on a phone: its keyboard would cover the bar.
  if (on.checked && document.documentElement.dataset.platform !== 'android') start.focus();
});
// The bar and the fields follow each other. An end at the video's start or end empties its field, which means just that
// (the shown length is rounded). The event tells the size estimate, and clears an old error.
bar.init((s, e, max) => {
  start.value = s > 0 ? bar.formatTime(s) : '';
  end.value = e < max ? bar.formatTime(e) : '';
  showError('');
  start.dispatchEvent(new Event('input', { bubbles: true }));
});
// A chapter fills in both; other times are no chapter's, and the choice goes back to none.
chapter.addEventListener('change', () => {
  const c = chapters[chapter.value];
  start.value = c.start > 0 ? bar.formatTime(c.start) : '';
  end.value = duration && c.end >= Math.round(duration) ? '' : bar.formatTime(c.end);
  bar.set(c.start, c.end);
  showError('');
  start.dispatchEvent(new Event('input', { bubbles: true }));
});
function matchChapter() {
  const { start: s, end: e } = range();
  const i = chapters.findIndex((c) => c.start === s && c.end === Math.round(e ?? -1));
  chapter.value = i < 0 ? '' : String(i);
}
for (const input of [start, end])
  input.addEventListener('input', (ev) => {
    matchChapter();
    if (!ev.isTrusted) return; // from the bar
    const { start: s, end: e } = range();
    if (s != null && e != null && s < e) bar.set(s, e);
  });
// Validate once both fields have something in them.
for (const input of [start, end]) input.addEventListener('blur', () => start.value && end.value && read());
