import { $, h } from '../lib/dom.js';
import { getLook } from '../lib/sub-look.js';

const section = $('subs-section');
const on = $('subs-on');
const fields = $('subs-fields');
const lang = $('subs-lang');
const mode = $('subs-mode');
const hint = $('subs-hint');
let tracks = [];
let offered = false;
let mp3 = false;
let locked = false;
let batch = false;
let retimed = false;
let clipped = false;
let wanted = 'srt'; // how they are saved, as picked; where only those in the picture fit, that

// Playlists: languages are not known per video, so offer common ones; each video uses its own
// subtitles in that language, or auto captions when there are none.
export const COMMON = [
  ['en', 'English'], ['sv', 'Swedish'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'],
  ['it', 'Italian'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh-Hans', 'Chinese'],
].map(([code, label]) => ({ code, label, auto: 'both' }));

// Not there for MP3 and for a video without any. A file or an embedded track has the whole video's times, so for a changed video
// only subtitles in its picture are offered.
function sync() {
  const off = mp3 || !tracks.length;
  const only = retimed ? 'another speed' : { chapters: 'a file for each chapter', parts: 'several parts', gif: 'a GIF' }[clipped] || (clipped && 'a clip that starts after 0:00');
  section.hidden = !offered || off;
  on.disabled = locked || off;
  if (off) on.checked = false;
  fields.hidden = !on.checked;
  lang.disabled = locked;
  for (const radio of mode.querySelectorAll('input')) {
    radio.disabled = locked || (!!only && radio.value !== 'burn');
    radio.checked = radio.value === (only ? 'burn' : wanted);
  }
  const burnt = on.checked && burns();
  hint.textContent = !on.checked ? '' : [only && `With ${only}, only "In the video" fits.`, burnt && 'Every app shows them. The video is converted, so it takes longer, and they cannot be switched off later.', batch && 'Videos without subtitles in this language use auto captions, or none.'].filter(Boolean).join(' ');
  onSync();
}
const burns = () => mode.querySelector('input:checked')?.value === 'burn';
let onSync = () => {}; // what follows them (burn-look.js)
export const init = (cb) => (onSync = cb);

// Prefer the app's language, then English, then the first track.
export function pickDefault(list = tracks) {
  const ui = navigator.language.slice(0, 2);
  const i = [ui, 'en'].map((c) => list.findIndex((t) => t.code.split('-')[0] === c)).find((x) => x >= 0);
  return Math.max(0, i ?? 0);
}

// tracks: [{ code, auto, label }] from the video info, or 'playlist'; undefined hides the section.
export function reset(list) {
  offered = list !== undefined;
  batch = list === 'playlist';
  tracks = batch ? COMMON : list || [];
  clipped = false; // the clip resets with the video too
  on.checked = false;
  wanted = 'srt';
  lang.replaceChildren(...tracks.map((t) => h('option', { value: keyOf(t), textContent: t.label })));
  lang.selectedIndex = tracks.length ? pickDefault() : -1;
  sync();
}
const keyOf = (t) => `${t.code}${t.auto === true ? '~auto' : ''}`;

// The language of the last video (kept options: lang's value), in what this one has: the same, else the same language by
// another name or as auto captions. Without it, no subtitles.
export function keepLanguage(key) {
  if (!on.checked || !key) return;
  const base = (k) => k.replace('~auto', '').split('-')[0];
  const t = tracks.find((x) => keyOf(x) === key) || tracks.find((x) => !x.auto && base(x.code) === base(key)) || tracks.find((x) => base(x.code) === base(key));
  if (t) lang.value = keyOf(t);
  else on.checked = false;
  sync();
}
// Turned on for one of the languages, drawn in the picture (Audio > Subtitles > "Put them in the video instead").
export function putInVideo(t) {
  if (!on.checked) on.click();
  if (t) lang.selectedIndex = tracks.indexOf(t);
  mode.querySelector('input[value="burn"]').click();
  lang.dispatchEvent(new Event('change', { bubbles: true }));
}
// The chosen language, also while no subtitles are saved ("Find what is said").
export const track = () => tracks[lang.selectedIndex] || null;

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
// clip that starts at 0:00; nor are they cut into chapters ('chapters') or parts ('parts'), and a GIF has none ('gif').
export function setClip(late) {
  clipped = late;
  sync();
}

export function setDisabled(disabled) {
  locked = disabled;
  sync();
}

// null when off, else { code, auto, mode }, in the picture also { look }.
export function read() {
  if (!on.checked || on.disabled || !track()) return null;
  const { code, auto } = track();
  return { code, auto, mode: mode.querySelector('input:checked').value, ...(burns() && { look: getLook() }) };
}

on.addEventListener('change', sync);
lang.addEventListener('change', sync);
mode.addEventListener('change', (e) => {
  wanted = e.target.value;
  sync();
});

// "?" help next to "Save as": shown on hover and keyboard focus (CSS); a tap toggles it, Esc hides it.
const help = $('subs-help-btn');
help.addEventListener('click', () => help.classList.toggle('is-open'));
help.addEventListener('keydown', (e) => e.key === 'Escape' && help.classList.add('is-closed'));
help.addEventListener('blur', () => help.classList.remove('is-open', 'is-closed'));
