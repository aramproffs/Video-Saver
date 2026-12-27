import { $, helpTip } from '../lib/dom.js';

// More options > "Remove music": the saved video or MP3 keeps its voices and loses its music (the Voc_FT model, on
// this device; Settings > Music remover sets its memory use). Videos and sounds (single, playlists, files on this
// device); hidden for images and slideshows, unavailable while Remove sound is on. Off again for every new link.
const section = $('music-section');
const box = $('music');
const mute = $('mute');

export const get = () => !section.hidden && !box.disabled && box.checked;

// "Listen": five seconds of it without its music first (downloader/music-sample.js), from the clip's start or a third into
// the video. Pressed again, it stops. What was made is kept until the link, its start or the spoken language changes. It
// ends when a video or sound plays in the app, and when a download starts to remove music.
const listen = $('music-listen');
const label = listen.lastElementChild;
const hint = $('music-listen-hint');
let url = '';
let startOf = () => 0;
let langOf = () => '';
let sound = null; // the sample that plays
let made = null; // the last sample: { at, lang, src }
let turn = 0;
export function setSource(link, start, lang) {
  startOf = start;
  langOf = lang;
  if ((link || '') === url) return;
  url = link || '';
  forget();
}
function forget() {
  quiet();
  if (made) URL.revokeObjectURL(made.src);
  made = null;
}
function quiet() {
  turn++;
  if (listen.classList.contains('is-loading')) window.api.stopSample?.();
  sound?.pause();
  sound = null;
  listen.classList.remove('is-loading');
  label.textContent = 'Listen';
  hint.textContent = '';
  listen.hidden = !url || !box.checked || box.disabled;
}
let told = false;
const tellSample = (p) => listen.classList.contains('is-loading') && (hint.textContent = `Making 5 seconds, ${Math.round(p * 100)}%`);
listen.addEventListener('click', async () => {
  const busy = sound || listen.classList.contains('is-loading');
  quiet();
  if (busy) return;
  const [at, lang] = [startOf(), langOf()];
  if (made?.at === at && made.lang === lang) return play();
  const mine = turn;
  told ||= (window.api.onSample?.(tellSample), true); // once it is used: window.api may come after this file
  listen.classList.add('is-loading');
  label.textContent = 'Stop';
  hint.textContent = 'Making 5 seconds';
  const r = await window.api.musicSample(url, at, lang).catch((e) => ({ ok: false, error: e.message }));
  if (mine !== turn) return;
  listen.classList.remove('is-loading');
  if (!r.ok) return (label.textContent = 'Listen'), void (hint.textContent = r.cancelled ? 'A download is removing music now. Listen once it has ended.' : r.error);
  const bytes = Uint8Array.from(atob(r.sound.split(',')[1]), (c) => c.charCodeAt(0));
  if (made) URL.revokeObjectURL(made.src);
  made = { at, lang, src: URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' })) };
  play();
});
function play() {
  const mine = (sound = new Audio(made.src));
  const end = () => sound === mine && quiet(); // not one that was started after it
  label.textContent = 'Stop';
  hint.textContent = '5 seconds, without the music';
  mine.addEventListener('ended', end);
  mine.play().catch(end);
}

// Not the pictures that move without sound in Recent downloads.
document.addEventListener('play', (e) => !e.target.muted && (sound || listen.classList.contains('is-loading')) && quiet(), true);

export function setHidden(hidden) {
  section.hidden = hidden;
  sync(); // Remove sound is hidden for MP3, so it no longer rules this out
}

export function reset() {
  forget();
  box.checked = false;
  sync();
}

function sync() {
  box.disabled = !$('mute-section').hidden && mute.checked;
  if (listen.hidden !== (!url || !box.checked || box.disabled)) quiet();
}

mute.addEventListener('change', sync);
box.addEventListener('change', sync);
helpTip($('music-help-btn'));
