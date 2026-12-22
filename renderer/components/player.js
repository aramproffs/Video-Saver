import { $, h, icons } from '../lib/dom.js';
import { openFile } from '../lib/open-file.js';
import { showToast } from './toast.js';
import { thumbSrc } from './history-row.js';

// "Play here" (desktop; Space on a row of Recent downloads, or its menu): a download's video, sound or picture in the
// app, from main/media.js. Arrow up and down go to the row before and after it; left and right jump in a video or sound,
// and go through a slideshow's pictures. A video this computer cannot play in an app opens in the user's own player.
const dialog = $('player');
const stage = $('player-stage');
const count = $('player-count');
const open = $('player-open');
const before = $('player-before');
const after = $('player-after');
let onEdit = () => {};
let items = []; // the finished rows, in the list's order
let at = 0;
let names = []; // the item's files: one, or a slideshow's
let page = 0;
let media = null;
let volume = 1; // stays while going from one to the next

export function init(handlers) {
  ({ onEdit } = handlers);
}

export async function play(item, list) {
  items = list;
  at = Math.max(0, items.findIndex((x) => x.id === item.id));
  dialog.showModal();
  await show(false);
}

// Lets go of the file: it can be renamed or deleted again.
function stop() {
  media?.pause();
  media?.removeAttribute('src');
  media?.load();
  media = null;
  stage.replaceChildren();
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
  count.textContent = '';
  const found = await window.api.mediaFiles(item.id).catch(() => []);
  if (items[at] !== item || !dialog.open) return;
  names = found;
  if (!names.length) return say('This file was moved or deleted.');
  draw(moved);
}

const say = (text) => (stop(), stage.replaceChildren(h('p', { className: 'hint', textContent: text })), dialog.focus());

function draw(moved) {
  const item = items[at];
  const src = `vs-media://h/${item.id}/${page}`;
  count.textContent = names.length > 1 ? `${page + 1} of ${names.length}` : '';
  stop();
  if (/\.(jpg|png)$/i.test(names[page])) {
    stage.append(h('img', { src, alt: names[page] }));
    return dialog.focus();
  }
  const video = /\.mp4$/i.test(names[page]);
  const el = h('video', { controls: true, autoplay: true, poster: video ? '' : thumbSrc(item), volume });
  media = el;
  el.setAttribute('controlslist', 'nodownload noremoteplayback');
  el.addEventListener('volumechange', () => (volume = el.volume));
  const fails = () => {
    if (media !== el) return;
    if (moved || names.length > 1) return say('This computer cannot play this video in the app. Use Open in your player.');
    dialog.close();
    showToast('This video cannot be played in the app, so it opened in your player.');
    openFile(item.file);
  };
  el.addEventListener('error', fails);
  // Its picture in a format the app cannot show (H.265 on some computers): only the sound would play.
  el.addEventListener('loadedmetadata', () => video && !el.videoWidth && fails());
  el.src = src;
  stage.append(el);
  el.focus();
}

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
  if (row) go(row);
  else if (side && names.length > 1) turn(side);
  else if (side && !media) go(side);
  else if (side) media.currentTime += side * 5;
  else if (e.key === ' ' && !e.target.closest('button')) {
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
$('player-folder').addEventListener('click', () => window.api.showFile(items[at].file));
$('player-edit').addEventListener('click', () => {
  const item = items[at];
  dialog.close();
  onEdit(item);
});
$('player-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', stop);
// A click on the backdrop lands on the <dialog> itself, outside its box.
dialog.addEventListener('click', (e) => {
  const r = dialog.getBoundingClientRect();
  if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
});
before.innerHTML = icons.up;
after.innerHTML = icons.down;
$('player-close').innerHTML = icons.x;
