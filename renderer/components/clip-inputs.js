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

// { clip: null } when off, { clip: { start, end } } in seconds, or { error } (also shown below the fields).
export function read() {
  if (!on.checked) return { clip: null };
  const s = parseTime(start.value);
  const e = parseTime(end.value);
  let error = '';
  if (s == null || e == null) error = 'Use mm:ss or hh:mm:ss, for example 1:05.';
  else if (s >= e) error = 'Start must be before end.';
  else if (duration && e > duration) error = `End must be within the video (${formatDuration(duration)}).`;
  showError(error);
  return error ? { error } : { clip: { start: s, end: e } };
}

// Shown only once a single video's info is loaded.
export function reset(seconds) {
  duration = seconds || 0;
  section.hidden = seconds === undefined;
  on.checked = false;
  fields.hidden = true;
  start.value = end.value = '';
  hint.textContent = duration ? `Video length: ${formatDuration(duration)}` : '';
  showError('');
}

export function setDisabled(disabled) {
  on.disabled = start.disabled = end.disabled = disabled;
}

export function focus() {
  (parseTime(start.value) == null ? start : end).focus();
}

on.addEventListener('change', () => {
  fields.hidden = !on.checked;
  showError('');
  if (on.checked) start.focus();
});
// Validate once both fields have something in them.
for (const input of [start, end]) input.addEventListener('blur', () => start.value && end.value && read());
