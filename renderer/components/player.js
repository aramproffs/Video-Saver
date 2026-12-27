import { $, h, icons } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';
import { openFile, openGallery, showFile } from '../lib/open-file.js';
import { showToast } from './toast.js';
import { thumbSrc } from './history-row.js';
import { subBox, lookControls } from '../lib/sub-look.js';

// "Play here" (a press on a row of Recent downloads, or its menu): a download's video, sound or picture in the
// app, from main/media.js. Arrow up and down go to the row before and after it; left and right jump in a video or sound,
// and go through a slideshow's pictures. A video this computer cannot play in an app opens in the user's own player.
// It goes on where it was stopped, shows the subtitles saved with a video in the look chosen for them (lib/sub-look.js), and
// can play the next one by itself. watch(): the loaded video before it is downloaded, from its site (main/watch.js).
// On Android a phone's own address of the file is played (window.api.mediaSrc).
const dialog = $('player');
const stage = $('player-stage');
const count = $('player-count');
const open = $('player-open');
const before = $('player-before');
const after = $('player-after');
const cut = $('player-cut');
const times = $('player-times');
const saveClip = $('player-clip');
let onEdit = () => {};
let onClip = () => {};
let onPicture = () => {};
let onHistory = () => {};
let tip = ''; // what to do, while no clip is set
let from = null; // the clip's start and end in seconds, null while not set
let to = null;
let frame = 0; // the time of the picture on screen
let items = []; // the finished rows, in the list's order
let at = 0;
let names = []; // the item's files: one, or a slideshow's
let page = 0;
let media = null;
let volume = 1; // stays while going from one to the next, as does muted
let muted = false;
let watching = null; // { title, url, lang: a spoken language other than the original's, two: its sound is a file of its own, kind, media: 'audio' for a sound, onClip } of a video that is not downloaded yet
const android = document.documentElement.dataset.platform === 'android';
const next = $('player-next');
const subs = $('player-subs');
const lookButton = $('player-look');

// prefs: playNext and playerSubs, remembered.
let prefs = {};
export function init(handlers) {
  ({ onEdit, onClip, onPicture, onHistory, prefs } = handlers);
  next.checked = !!prefs.playNext;
  next.addEventListener('change', () => window.api.setPrefs({ playNext: (prefs.playNext = next.checked) }).catch(() => {}));
}

export async function watch(video) {
  watching = video;
  dialog.classList.add('is-watch');
  dialog.showModal();
  stop();
  from = to = null;
  $('player-title').textContent = video.title;
  count.textContent = '';
  saveClip.firstElementChild.textContent = 'Use as the clip';
  const part = (name) => `vs-watch://v/${encodeURIComponent(video.url)}/${name}${video.lang ? `/${video.lang}` : ''}`;
  start(part('video'), { video: video.media !== 'audio', sound: video.two ? part('sound') : '', fails: () => say(video.kind === 'file' ? 'This computer cannot play this file in the app.' : 'This site does not let its video play here. You can still download it.') });
}

// forThumb: opened to choose the row's picture.
export async function play(item, list, { forThumb = false } = {}) {
  watching = null;
  tip = forThumb ? 'Stop at a picture you like, then press Use as thumbnail' : '';
  dialog.classList.remove('is-watch');
  saveClip.firstElementChild.textContent = 'Save clip';
  items = list;
  at = Math.max(0, items.findIndex((x) => x.id === item.id));
  dialog.showModal();
  await show(false);
}

// Lets go of the file: it can be renamed or deleted again.
function stop() {
  remember();
  for (const el of [media, sound]) el?.pause(), el?.removeAttribute('src'), el?.load();
  media = sound = null;
  cues = [];
  clearInterval(lifting);
  subs.hidden = lookButton.hidden = true;
  if ($('look-menu').matches(':popover-open')) $('look-menu').hidePopover();
  stage.replaceChildren();
  cut.hidden = true;
  dialog.classList.remove('can-cut');
}

// "3:17", or "3:17.4" between two seconds.
const clock = (s) => `${formatDuration(Math.floor(s + 0.001))}${Math.round((s % 1) * 10) % 10 ? `.${Math.round((s % 1) * 10) % 10}` : ''}`;
const long = (s) => (s < 60 ? `${Math.round(s * 10) / 10} s` : `${Math.floor(Math.round(s) / 60)} min ${Math.round(s) % 60} s`);

// Start here and End here: the clip as it is set so far. An end before the start (or the other way round) lets go of the other.
function drawCut(said = '') {
  const all = media?.duration || 0;
  const [a, b] = [from ?? 0, to ?? all];
  const set = from != null || to != null;
  times.textContent = said || (!set ? tip || 'Cut a clip while it plays' : to == null ? `From ${clock(a)}, no end yet` : `${clock(a)} to ${clock(b)} (${long(b - a)})`);
  saveClip.hidden = !set;
  const track = $('player-track').firstElementChild;
  track.hidden = !set || !all;
  if (!track.hidden) (track.style.left = `${(a / all) * 100}%`), (track.style.right = `${100 - (b / all) * 100}%`);
}
const round = (s) => Math.round(s * 10) / 10;
function setCut(which) {
  if (!media || cut.hidden) return;
  const now = round(media.currentTime);
  if (which === 'from') (from = now), to != null && to <= now && (to = null);
  else if (now > 0) (to = now), from != null && from >= now && (from = null);
  drawCut();
}
$('player-from').addEventListener('click', () => setCut('from'));
$('player-to').addEventListener('click', () => setCut('to'));
saveClip.addEventListener('click', () => {
  if (watching) {
    const range = [from ?? 0, to ?? media.duration];
    const { onClip: use } = watching;
    dialog.close();
    return use(...range);
  }
  onClip(items[at], { start: from ?? 0, end: to ?? Math.ceil(media.duration) });
  from = to = null;
  drawCut('The clip is being saved. It will be in Recent downloads.');
});
$('player-picture').addEventListener('click', () => {
  onPicture(items[at], frame || media.currentTime);
  drawCut('The picture is being saved. It will be in Recent downloads.');
});
// The picture on screen, as a small JPEG. (A computer reads it from the file: its page may not look into the video.)
function pictureNow() {
  const k = Math.min(1, 640 / Math.max(media.videoWidth, media.videoHeight));
  const canvas = h('canvas', { width: Math.round(media.videoWidth * k), height: Math.round(media.videoHeight * k) });
  canvas.getContext('2d').drawImage(media, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}
$('player-thumb').addEventListener('click', async () => {
  if (!media?.videoWidth) return;
  const item = items[at];
  tip = '';
  const r = await (async () => window.api.setThumb(item.id, frame || media.currentTime, android ? pictureNow() : ''))().catch(() => ({ ok: false, error: 'This picture could not be used. Try another one.' }));
  if (r.ok) {
    onHistory(r.history);
    items = items.map((x) => r.history.find((y) => y.id === x.id) || x);
  }
  if (items[at]?.id === item.id && media) drawCut(r.ok ? 'This is its thumbnail now.' : r.error);
});
// Which picture is on screen, to the thousandth: ffmpeg then takes just that one.
function watchFrames(el) {
  const next = (_now, info) => {
    if (media !== el) return;
    frame = info.mediaTime;
    el.requestVideoFrameCallback(next);
  };
  frame = 0;
  el.requestVideoFrameCallback?.(next);
}

// moved: by the arrows, so a file that cannot play says so here instead of opening another program.
async function show(moved) {
  const item = items[at];
  stop();
  page = 0;
  names = [];
  $('player-title').textContent = item.name;
  before.disabled = at === 0;
  after.disabled = at === items.length - 1;
  open.textContent = item.format === 'image' || item.format === 'slideshow' ? 'Open' : 'Open in your player';
  $('player-edit').hidden = item.format === 'slideshow';
  $('player-gallery').hidden = !android || item.format === 'mp3';
  from = to = null;
  count.textContent = '';
  const found = await window.api.mediaFiles(item.id).catch(() => []);
  if (items[at] !== item || !dialog.open || watching) return;
  names = found;
  if (!names.length) return say('This file was moved or deleted.');
  draw(moved);
}

const say = (text) => (stop(), stage.replaceChildren(h('p', { className: 'hint', textContent: text })), dialog.focus());

function draw(moved) {
  const item = items[at];
  const src = window.api.mediaSrc?.(item.id, page) || `vs-media://h/${item.id}/${page}`;
  count.textContent = names.length > 1 ? `${page + 1} of ${names.length}` : '';
  stop();
  if (/\.(jpg|png|gif)$/i.test(names[page])) {
    stage.append(h('img', { src, alt: names[page] }));
    return dialog.focus();
  }
  const video = /\.mp4$/i.test(names[page]);
  const fails = () => {
    if (moved || names.length > 1) return say(`This ${android ? 'phone' : 'computer'} cannot play this video in the app. Use Open in your player.`);
    dialog.close();
    showToast('This video cannot be played in the app, so it opened in your player.');
    openFile(item.file);
  };
  start(src, { video, poster: video ? '' : thumbSrc(item), fails, id: names.length > 1 ? '' : item.id });
  if (video && names.length < 2) readSubtitles(item, media);
}

// Plays src. sound: its sound, when that is a file of its own, kept in step with the picture. id: the download's, to go on
// where it was stopped.
function start(src, { sound: heard = '', video = true, poster = '', fails: failed, id = '' }) {
  const el = h('video', { controls: true, autoplay: true, poster, volume, muted });
  media = el;
  playing = id;
  el.setAttribute('controlslist', `nodownload noremoteplayback${android ? ' nofullscreen' : ''}`);
  el.addEventListener('volumechange', () => ({ volume, muted } = el));
  const fails = () => media === el && failed();
  el.addEventListener('error', fails);
  if (heard) follow(el, heard);
  if (id) goOn(el, id);
  el.addEventListener('ended', () => media === el && ended());
  // Its picture in a format the app cannot show (H.265 on some computers): only the sound would play.
  el.addEventListener('loadedmetadata', () => (video && !el.videoWidth ? fails() : media === el && drawCut()));
  cut.hidden = !watching && names.length > 1; // a slideshow's videos are files in a folder
  dialog.classList.toggle('can-cut', !cut.hidden);
  $('player-picture').hidden = $('player-thumb').hidden = !video || !!watching;
  if (video) watchFrames(el);
  drawCut();
  el.src = src;
  stage.append(el);
  if (video && !watching) showWords(el);
  el.focus();
}

// A sound of its own, in step with the picture: where that waits or jumps, it does too.
let sound = null;
function follow(el, src) {
  const a = (sound = h('audio', { src, volume, muted, preload: 'auto' }));
  const same = () => Math.abs(a.currentTime - el.currentTime) > 0.2 && (a.currentTime = el.currentTime);
  const go = () => (same(), el.paused || a.play().catch(() => {}));
  el.addEventListener('playing', go);
  for (const type of ['pause', 'waiting', 'seeking', 'ended']) el.addEventListener(type, () => a.pause());
  el.addEventListener('seeked', go);
  el.addEventListener('ratechange', () => (a.playbackRate = el.playbackRate));
  el.addEventListener('volumechange', () => ((a.volume = el.volume), (a.muted = el.muted)));
  el.addEventListener('timeupdate', () => !el.paused && !el.seeking && same());
  a.addEventListener('waiting', () => sound === a && !el.seeking && el.play().catch(() => {}));
}

// Where each download was stopped (its history id: seconds), the last 200; only in ones of a minute or more, and not near
// their ends.
const PLACES = 'player-places';
const places = () => {
  try {
    return JSON.parse(localStorage.getItem(PLACES)) || {};
  } catch {
    return {};
  }
};
let playing = ''; // the id whose place is remembered
function remember() {
  if (!playing || !(media?.duration >= 60)) return;
  const { [playing]: _old, ...others } = places();
  const now = media.currentTime;
  const worth = now > 10 && now < media.duration - 10;
  localStorage.setItem(PLACES, JSON.stringify(Object.fromEntries([...Object.entries(others).slice(-199), ...(worth ? [[playing, Math.floor(now)]] : [])])));
}
function goOn(el, id) {
  const place = places()[id];
  if (!place) return;
  el.addEventListener('loadedmetadata', () => {
    if (media !== el || place > el.duration - 10) return;
    el.currentTime = place;
    const pill = h('div', { className: 'player-pill' }, h('span', { textContent: `Continued from ${clock(place)}` }), h('button', { type: 'button', textContent: 'Start over', onclick: () => ((el.currentTime = 0), el.play().catch(() => {}), pill.remove()) }));
    stage.append(pill);
    setTimeout(() => pill.remove(), 8000);
  }, { once: true });
}
let lastKept = 0;
setInterval(() => {
  if (!playing || !media || media.paused || Math.abs(media.currentTime - lastKept) < 4) return; // also when the app is closed meanwhile
  lastKept = media.currentTime;
  remember();
}, 5000);

// "Then play the next one": the next video or sound of the list.
function ended() {
  remember();
  if (watching || !next.checked) return;
  const i = items.findIndex((x, j) => j > at && /^mp[34]$/.test(x.format || 'mp4'));
  if (i > 0) go(i - at);
}

// The subtitles saved with a video, over its picture.
let cues = [];
let tracks = [];
let words = null; // where they are shown (lib/sub-look.js)
let lifting;
const languages = new Intl.DisplayNames(['en'], { type: 'language' });
function nameOf(code, i) {
  try {
    return languages.of(code.replace(/[-_]orig$/i, '')) || code;
  } catch {
    return code || (tracks.length > 1 ? `Subtitles ${i + 1}` : 'On');
  }
}
async function readSubtitles(item, el) {
  const found = (await window.api.mediaSubtitles?.(item.id).catch(() => [])) || [];
  if (media !== el || !found.length) return;
  tracks = found;
  subs.replaceChildren(...found.map((t, i) => h('option', { value: String(i), textContent: `Subtitles: ${nameOf(t.code, i)}` })), h('option', { value: '', textContent: 'Subtitles: off' }));
  subs.value = prefs.playerSubs === false ? '' : '0';
  subs.hidden = false;
  pickSubtitles();
}
function pickSubtitles() {
  cues = tracks[subs.value]?.cues || [];
  lookButton.hidden = !subs.value;
  tellWords();
}
subs.addEventListener('change', () => {
  window.api.setPrefs({ playerSubs: (prefs.playerSubs = subs.value !== '') }).catch(() => {});
  pickSubtitles();
});
function tellWords() {
  const now = media?.currentTime || 0;
  const said = cues.filter((c) => c.start <= now && now < c.end).map((c) => c.text).join('\n');
  // While their look is being changed there is always something to look at.
  words?.say(said || (cues.length && $('look-menu').matches(':popover-open') ? cues.find((c) => c.start > now)?.text || cues[0].text : ''));
}
function showWords(el) {
  words = subBox(stage, () => {
    if (!el.videoWidth) return null;
    const [w, tall] = [stage.clientWidth, stage.clientHeight];
    const k = Math.min(w / el.videoWidth, tall / el.videoHeight);
    const [pw, ph] = [el.videoWidth * k, el.videoHeight * k];
    return { left: (w - pw) / 2, top: (tall - ph) / 2, width: pw, height: ph };
  });
  const tick = () => {
    if (media !== el) return;
    if (cues.length) tellWords();
    requestAnimationFrame(tick);
  };
  tick();
  // Above the player's own controls while those show: paused, or a moment after the pointer moved.
  let moved = 0;
  stage.onpointermove = () => (moved = Date.now());
  stage.onpointerleave = () => (moved = 0);
  lifting = setInterval(() => words?.lift(el.paused || Date.now() - moved < 3000 ? 72 : 0), 150);
}
$('look-controls').append(lookControls());
$('look-menu').addEventListener('toggle', tellWords);

function go(by) {
  if (!items[at + by]) return;
  at += by;
  show(true);
}
function turn(by) {
  if (!names[page + by]) return;
  page += by;
  draw(true);
}
before.addEventListener('click', () => go(-1));
after.addEventListener('click', () => go(1));

// Before the player's own keys, whose up and down change the volume.
dialog.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  const side = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  const row = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  const which = { KeyI: 'from', KeyO: 'to' }[e.code];
  if (e.target.closest('.look-menu, select, .sub-box') && !which) return; // these have their own use for the keys
  if (which && media) setCut(which);
  else if (row && watching) return;
  else if (row) go(row);
  else if (side && !watching && names.length > 1) turn(side);
  else if (side && !media) return watching ? undefined : go(side);
  else if (side) media.currentTime += side * 5;
  else if (e.key === ' ' && !e.target.closest('button, input')) {
    if (!media) dialog.close(); // a picture: Space looks at it and puts it back
    else if (media.paused) media.play().catch(() => {});
    else media.pause();
  } else return;
  e.preventDefault();
  e.stopPropagation();
}, true);

open.addEventListener('click', () => {
  const { file } = items[at];
  dialog.close();
  openFile(file);
});
$('player-gallery').addEventListener('click', () => (media?.pause(), openGallery(items[at].file)));
$('player-folder').addEventListener('click', () => showFile(items[at].file));
$('player-edit').addEventListener('click', () => {
  const item = items[at];
  dialog.close();
  onEdit(item);
});
$('player-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  stop();
  watching = null;
});
// A click on the backdrop lands on the <dialog> itself, outside its box.
dialog.addEventListener('click', (e) => {
  const r = dialog.getBoundingClientRect();
  if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
});
before.innerHTML = icons.up;
after.innerHTML = icons.down;
$('player-close').innerHTML = icons.x;
