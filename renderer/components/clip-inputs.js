import { $, h } from '../lib/dom.js';
import { formatDuration, parseTime } from '../lib/time.js';
import * as bar from './clip-bar.js';
import * as parts from './clip-parts.js';
import * as words from './word-search.js';
import { track } from './subtitle-options.js';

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
const kind = $('clip-kind');
const GIF_MAX = 15; // seconds
let video = true; // an MP4 is saved: the clip can be a GIF instead
const fade = $('fade');
const mute = $('mute');
let mp3 = false; // the clip is a sound
let fromBar = false; // the fields are being filled in here, not typed: the bar is right already
const tell = () => {
  fromBar = true;
  start.dispatchEvent(new Event('input', { bubbles: true }));
  fromBar = false;
};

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
// Whether the clip is saved as a GIF.
export const gif = () => on.checked && !kind.hidden && kind.querySelector('input:checked').value === 'gif';
// "Fade the sound in and out", where there is sound.
export const fades = () => on.checked && !$('fade-row').hidden && fade.checked;
const drawFade = () => ($('fade-row').hidden = !on.checked || gif() || (!mp3 && !$('mute-section').hidden && mute.checked));
// How many seconds are saved of the video, of all parts; null while the fields hold no clip.
export function length() {
  const all = parts.all().length ? parts.all() : [range()];
  return all.every((p) => p.start != null && p.end > p.start) ? all.reduce((n, p) => n + p.end - p.start, 0) : null;
}
export const count = () => (on.checked ? parts.all().length : 0);
export const joined = () => parts.joined(); // all of them in one file
function drawKind() {
  kind.hidden = !on.checked || !video || parts.all().length > 1;
  hint.textContent = gif() ? `No sound, 480 pixels on its longer side, up to ${GIF_MAX} seconds.` : duration ? `Video length: ${formatDuration(duration)}` : '';
  drawFade();
}
export function setVideo(value, sound = false) {
  video = value;
  mp3 = sound;
  parts.setWord(sound);
  drawKind();
}

// Puts a clip into the fields and on the bar: the player's Start here and End here, a chosen part.
function fill(s, e) {
  start.value = s > 0 ? bar.formatTime(s) : '';
  end.value = duration && e >= bar.lastOf(duration) ? '' : bar.formatTime(e);
  bar.set(s, e);
  matchChapter();
  showError('');
}
export function set(s, e) {
  if (!on.checked) on.click();
  fill(s, Math.min(e, duration || e));
  tell();
}

export function read() {
  if (!on.checked) return { clip: null };
  const all = parts.all();
  if (all.length) {
    const wrong = all.findIndex((p) => p.start >= p.end || (duration && p.end > Math.ceil(duration)));
    if (wrong >= 0) parts.focusOn(wrong);
    if (!check()) return { error: msg.textContent };
    return { clip: { start: Math.min(...all.map((p) => p.start)), end: Math.max(...all.map((p) => p.end)), parts: all, join: parts.joined() } };
  }
  if (!check()) return { error: msg.textContent };
  const { start: s, end: e } = range();
  if (gif()) return { clip: { start: s, end: e } };
  return { clip: s === 0 && duration && e >= duration ? null : { start: s, end: e } }; // the whole video needs no cutting
}
// Whether the fields hold a clip; else says why not.
function check() {
  const { start: s, end: e } = range();
  let error = '';
  if (s == null || (e == null && end.value.trim())) error = 'Use seconds or mm:ss, for example 90 or 1:30.';
  else if (e == null) error = 'Enter an end time: the length of this video is not known.';
  else if (s >= e) error = 'Start must be before end.';
  // The length shows rounded ("0:15" for 14.6 s), so that end is fine; the cut stops at the end anyway.
  else if (duration && e > Math.ceil(duration)) error = `End must be within the video (${formatDuration(duration)}).`;
  else if (gif() && e - s > GIF_MAX) error = `A GIF can be up to ${GIF_MAX} seconds long. Make the clip shorter.`;
  showError(error);
  return !error;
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
  fade.checked = false;
  parts.reset();
  words.reset(info);
  words.setHidden(true);
  end.placeholder = duration ? formatDuration(duration) : '1:30'; // the example matches the video
  bar.show(duration, info);
  bar.setHidden(true);
  kind.querySelector('[value="mp4"]').checked = true;
  drawKind();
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

kind.addEventListener('change', () => {
  drawKind();
  showError('');
  if (gif() && end.value) read();
});
mute.addEventListener('change', drawFade);
on.addEventListener('change', () => {
  drawKind();
  parts.draw(!on.checked);
  words.setHidden(!on.checked);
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
  tell();
});
// A chapter fills in both; other times are no chapter's, and the choice goes back to none.
chapter.addEventListener('change', () => {
  const c = chapters[chapter.value];
  start.value = c.start > 0 ? bar.formatTime(c.start) : '';
  end.value = duration && c.end >= Math.round(duration) ? '' : bar.formatTime(c.end);
  bar.set(c.start, c.end);
  showError('');
  tell();
});
function matchChapter() {
  const { start: s, end: e } = range();
  const i = chapters.findIndex((c) => c.start === s && c.end === Math.round(e ?? -1));
  chapter.value = i < 0 ? '' : String(i);
}
for (const input of [start, end])
  input.addEventListener('input', () => {
    matchChapter();
    const { start: s, end: e } = range();
    if (!fromBar && s != null && e != null && s < e) bar.set(s, e);
    parts.follow();
  });
parts.init({ range, set: fill, check, format: (s) => bar.formatTime(s), max: () => duration, changed: () => (drawKind(), tell()) });
// A line of what is said: the clip starts there. Its end stays where it is after that, else it is the video's.
words.init({
  trackOf: track,
  onPick: (from) => {
    const s = duration >= 30 || !duration ? Math.floor(from) : Math.round(from * 10) / 10;
    const { end: e } = range();
    fill(s, e > s ? e : duration || s + 10);
    tell();
  },
});
// Validate once both fields have something in them.
for (const input of [start, end]) input.addEventListener('blur', () => start.value && end.value && read());
