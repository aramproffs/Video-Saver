import { $, h } from '../lib/dom.js';

const section = $('subs-section');
const on = $('subs-on');
const fields = $('subs-fields');
const lang = $('subs-lang');
const mode = $('subs-mode');
const hint = $('subs-hint');
let tracks = [];
let mp3 = false;
let locked = false;
let batch = false;
let retimed = false;
let clipped = false;

// Playlists: languages are not known per video, so offer common ones; each video uses its own
// subtitles in that language, or auto captions when there are none.
const COMMON = [
  ['en', 'English'], ['sv', 'Swedish'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'],
  ['it', 'Italian'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh-Hans', 'Chinese'],
].map(([code, label]) => ({ code, label, auto: 'both' }));

// Off (with the reason) when there is nothing to download or the format is MP3.
function sync() {
  const reason = mp3
    ? 'Subtitles are not available for MP3.'
    : retimed
      ? 'Subtitles are off when the playback speed is changed.'
      : clipped === 'chapters'
        ? 'Subtitles are off when each chapter is its own file.'
      : clipped
        ? 'Subtitles are off for a clip that starts after 0:00: their times would not match it.'
        : tracks.length
        ? ''
        : 'This video has no subtitles.';  on.disabled = locked || !!reason;
  if (reason) on.checked = false;
  fields.hidden = !on.checked;
  lang.disabled = locked;
  for (const radio of mode.querySelectorAll('input')) radio.disabled = locked;
  hint.textContent = reason || (batch && on.checked ? 'Videos without subtitles in this language use auto captions, or none.' : '');
}

// Prefer the app's language, then English, then the first track.
function pickDefault() {
  const ui = navigator.language.slice(0, 2);
  const i = [ui, 'en'].map((c) => tracks.findIndex((t) => t.code.split('-')[0] === c)).find((x) => x >= 0);
  return Math.max(0, i ?? 0);
}

// tracks: [{ code, auto, label }] from the video info, or 'playlist'; undefined hides the section.
export function reset(list) {
  section.hidden = list === undefined;
  batch = list === 'playlist';
  tracks = batch ? COMMON : list || [];
  clipped = false; // the clip resets with the video too
  on.checked = false;
  lang.replaceChildren(...tracks.map((t, i) => h('option', { value: String(i), textContent: t.label })));
  lang.value = String(pickDefault());
  sync();
}

export function setFormat(format) {
  mp3 = format === 'mp3';
  sync();
}

// Subtitle timing would no longer match a sped-up or slowed-down file.
export function setSpeed(speed) {
  retimed = speed !== 1;
  sync();
}

// A clip gets the whole video's subtitles with their own times (they are not cut with it), which only fit a
// clip that starts at 0:00; nor are they cut into chapters ('chapters').
export function setClip(late) {
  clipped = late;
  sync();
}

export function setDisabled(disabled) {
  locked = disabled;
  sync();
}

// null when off, else { code, auto, mode }.
export function read() {
  if (!on.checked || on.disabled) return null;
  const t = tracks[+lang.value];
  return { code: t.code, auto: t.auto, mode: mode.querySelector('input:checked').value };
}

on.addEventListener('change', sync);

// "?" help next to "Save as": shown on hover and keyboard focus (CSS); a tap toggles it, Esc hides it.
const help = $('subs-help-btn');
help.addEventListener('click', () => help.classList.toggle('is-open'));
help.addEventListener('keydown', (e) => e.key === 'Escape' && help.classList.add('is-closed'));
help.addEventListener('blur', () => help.classList.remove('is-open', 'is-closed'));
