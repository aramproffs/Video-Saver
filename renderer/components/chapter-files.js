import { $, h } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';

// More options > "Save each chapter as its own file": a video or MP3 cut into its chapters (downloader/chapters.js), for
// videos that have some. Off again for each new link; it and a clip rule each other out (app.js).
const section = $('chapters-section');
const box = $('chapters-on');
const list = $('chapters-list');
const hint = $('chapters-hint');
let chapters = [];
let hidden = false;

const sync = () => {
  section.hidden = hidden || !chapters.length;
  list.hidden = hint.hidden = !box.checked;
};

export const count = () => (!section.hidden && box.checked ? chapters.length : 0);

export function reset(info) {
  chapters = info?.chapters || [];
  box.checked = false;
  list.replaceChildren(...chapters.map((c, i) => h('li', {}, h('span', { textContent: `${i + 1}. ${c.title}`, dir: 'auto' }), h('span', { textContent: `${formatDuration(c.start)} to ${formatDuration(c.end)}` }))));
  sync();
}

export function setHidden(value) {
  hidden = value;
  sync();
}

box.addEventListener('change', sync);
