import { $, h, helpTip, icons } from '../lib/dom.js';
import { parseRange, inRange, rangeText, RANGE_ERROR } from '../lib/range.js';
import * as viewer from './slide-viewer.js';

// TikTok slideshows: the slides as a grid of checkboxes (all picked at first), Select all / none and the
// "select by number" box, so only some images are saved or put in the video.
const root = $('slides');
const grid = $('slides-grid');
const count = $('slides-count');
const range = $('slides-range');
const msg = $('slides-msg');
let inputs = [];
let hidden = false;
let noun = 'images'; // 'items' for a carousel with videos
let onChange = () => {};

function updateCount() {
  count.textContent = `${picked().length} of ${inputs.length} ${noun} selected`;
  onChange();
}

function check(want) {
  inputs.forEach((x, i) => (x.checked = want(i + 1)));
  updateCount();
}

// The picked slides (0-based); null when there is no grid (a one-image post: that image).
export const picked = () => (inputs.length ? inputs.flatMap((x, i) => (x.checked ? [i] : [])) : null);

export function init(handler) {
  onChange = handler;
}

// info: a slideshow with its slide links (images; a carousel's videos show their picture, marked
// "Video" by number); null or a one-image post shows no grid.
export function show(info) {
  const urls = info?.images?.length > 1 ? info.images : [];
  const videos = info?.videos || [];
  noun = videos.length ? 'items' : 'images';
  inputs = urls.map(() => h('input', { type: 'checkbox', checked: true }));
  grid.replaceChildren(
    ...urls.map((src, i) => {
      const img = h('img', { src, alt: '', loading: 'lazy' });
      img.addEventListener('error', () => (img.style.visibility = 'hidden'));
      const name = `${videos.includes(i) ? 'Video' : 'Image'} ${i + 1}`;
      const large = h('button', { className: 'slide-large', type: 'button', innerHTML: icons.zoom, title: 'See it large', ariaLabel: `See ${name} large`, onclick: () => viewer.open(i, { urls, inputs }, (n) => `${videos.includes(n) ? 'Video' : 'Image'} ${n + 1}`) });
      return h('li', {}, h('label', { className: 'slide', title: name }, inputs[i], img, h('span', { className: 'slide-number', textContent: videos.includes(i) ? name : String(i + 1) })), large);
    })
  );
  for (const x of inputs) x.addEventListener('change', updateCount);
  range.value = '';
  msg.textContent = '';
  root.hidden = hidden || !inputs.length;
  if (inputs.length) updateCount();
}

// Only these slides, by number (a waiting download that is changed).
export function pickNumbers(numbers) {
  range.value = rangeText(numbers);
  range.dispatchEvent(new Event('change'));
  range.value = '';
}

// Hidden while saving only the sound.
export function setHidden(hide) {
  hidden = hide;
  root.hidden = hidden || !inputs.length;
}

export function setDisabled(disabled) {
  root.disabled = disabled;
}

$('slides-all').addEventListener('click', () => check(() => true));
$('slides-none').addEventListener('click', () => check(() => false));
range.addEventListener('change', () => {
  const ranges = range.value.trim() ? parseRange(range.value) : null;
  msg.textContent = range.value.trim() && !ranges ? RANGE_ERROR : '';
  if (!ranges) return;
  if (ranges.some(([, to]) => to > inputs.length)) msg.textContent = `There are only ${inputs.length} ${noun}.`;
  if (ranges.some(([from]) => from <= inputs.length)) check((n) => inRange(ranges, n));
});
helpTip($('slides-range-btn'));
