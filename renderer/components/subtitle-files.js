import { $, h } from '../lib/dom.js';
import { COMMON, pickDefault } from './subtitle-options.js';
import * as textBox from './text-box.js';

// Audio > Subtitles or Plain text (format-picker.js): only what a video's subtitles say, in one language or several, as .srt
// or as text without the times. A list offers common languages (each video its own, else auto captions).
const section = $('sub-files');
const box = $('sub-langs');
const msg = $('sub-langs-msg');
const kind = $('audio-kind-options');
const HINTS = { srt: 'For a video player. Each language is a file of its own.', txt: 'Only the words, without the times: to read, search or quote.' };
let tracks = [];
let onChange = () => {};

export const as = () => (kind.querySelector('input:checked').value === 'txt' ? 'txt' : 'srt');
function draw() {
  $('sub-kind-hint').textContent = HINTS[as()];
  $('subs-to-video').hidden = as() === 'txt';
  textBox.show(as() === 'txt' ? picked() : null);
}

// list: the video's subtitles ([{ code, auto, label }]), or 'playlist'. url: the video's link, whose text can be shown.
export function reset(list, url = '') {
  tracks = list === 'playlist' ? COMMON : list || [];
  const first = pickDefault(tracks);
  msg.textContent = '';
  box.replaceChildren(...tracks.map((t, i) => h('label', { className: 'check' }, h('input', { type: 'checkbox', value: String(i), id: `sub-lang-${i}`, checked: i === first }), h('span', { textContent: t.label }))));
  textBox.reset(url);
  draw();
}

export const available = () => tracks.length > 0;
export const setHidden = (hidden) => (section.hidden = hidden);
export const picked = () => [...box.querySelectorAll('input:checked')].map((x) => tracks[x.value]);

// Nothing picked: says so.
export function check() {
  msg.textContent = picked().length ? '' : 'Pick at least one language.';
  if (msg.textContent) box.querySelector('input')?.focus();
  return !msg.textContent;
}

export function init(changed) {
  onChange = changed;
  draw();
}
kind.addEventListener('change', draw);
section.addEventListener('change', () => {
  if (picked().length) msg.textContent = '';
  draw();
  onChange();
});
