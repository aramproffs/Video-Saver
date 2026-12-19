import { $ } from '../lib/dom.js';
import { formatDuration, parseTime } from '../lib/time.js';

const section = $('clip-section');
const on = $('clip-on');
const fields = $('clip-fields');
const start = $('clip-start');
const end = $('clip-end');
const hint = $('clip-hint');
const msg = $('clip-msg');
let duration = 0;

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
export function reset(seconds) {
  duration = seconds || 0;
  section.hidden = seconds === undefined;
  on.checked = false;
  fields.hidden = true;
  start.value = end.value = '';
  end.placeholder = duration ? formatDuration(duration) : '1:30'; // the example matches the video
  hint.textContent = duration ? `Video length: ${formatDuration(duration)}` : '';
  showError('');
}

export function setDisabled(disabled) {
  on.disabled = start.disabled = end.disabled = disabled;
}

// The fields sit in "More options", which opens, so a Download that stopped at them shows why.
export function focus() {
  section.closest('details').open = true;
  (range().start == null ? start : end).focus();
}

on.addEventListener('change', () => {
  fields.hidden = !on.checked;
  showError('');
  if (on.checked) start.focus();
});
// Validate once both fields have something in them.
for (const input of [start, end]) input.addEventListener('blur', () => start.value && end.value && read());
