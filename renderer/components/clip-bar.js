import { $, h } from '../lib/dom.js';
import { formatDuration, formatTenths } from '../lib/time.js';
import { videoPicture } from '../lib/video-picture.js';
import { timeMarks } from '../lib/time-marks.js';
import * as crop from './crop-option.js';

// More options > Download a clip: the video as a bar whose two ends are dragged to the clip's start and end (range
// inputs, so the arrow keys move them too). Along it lie the video's frames: a file on this device's own, read by ffmpeg
// (window.api.frameAt), or those the site keeps for its seek bar (YouTube: info.frames, downloader/storyboard.js); without
// either the bar is plain. While an end moves, the frame at that moment shows above it. Over the bar the picture at the end
// that was moved last shows large (lib/video-picture.js), where one can be read. clip-inputs.js has the times.
const bar = $('clip-bar');
const strip = $('clip-frames');
const part = $('clip-part');
const ticks = $('clip-ticks');
const from = $('clip-from');
const to = $('clip-to');
const peek = $('clip-peek');
const peekFrame = $('clip-peek-frame');
const stage = $('clip-stage');
const picture = videoPicture(stage);
const marks = $('clip-marks');
const mark = timeMarks(marks);
const HEIGHT = 40; // of the strip (components.css)
const PEEK = 90; // of the frame above an end
let video = null; // { max, step, url: a file's link, frames: a site's, ratio: a frame's width by its height, cells }
let onMove = () => {};
let asked = null; // the moment whose frame is wanted above the end
let reading = false;
let turn = 0; // the strip whose frames are being read
let held = false; // an end is held by the pointer
let hideTimer;

// moved(start, end) in seconds while an end is dragged.
export function init(moved) {
  onMove = moved;
  from.addEventListener('input', () => slide(from));
  to.addEventListener('input', () => slide(to));
  for (const end of [from, to]) {
    end.addEventListener('pointerdown', () => (held = true));
    for (const type of ['blur', 'pointerup', 'pointercancel']) end.addEventListener(type, () => (held = false, (peek.hidden = true)));
  }
  new ResizeObserver(() => fill()).observe(bar);
  crop.onLook(() => picture.setLook(crop.get()));
}

// Seconds between two places of an end: tenths for a short video, where a second is a big step.
export const stepOf = (seconds) => (seconds < 30 ? 0.1 : 1);
// The bar's far end for a video of that length.
export const lastOf = (seconds) => (stepOf(seconds) < 1 ? Math.floor(seconds * 10) / 10 : Math.round(seconds));

// info: what the page shows of the video; hidden without a length.
export function show(seconds, info) {
  turn++;
  asked = null;
  strip.replaceChildren();
  ticks.replaceChildren();
  peekFrame.replaceChildren();
  peek.hidden = true;
  const step = stepOf(seconds);
  const max = lastOf(seconds);
  const file = info?.kind === 'file' && info.media === 'video' ? info.url : '';
  const frames = info?.frames || null;
  const ratio = file ? info.ratio || 16 / 9 : frames ? frames.w / frames.h : 0;
  const pictures = !!file || !!info?.watch; // whether the picture at any moment can be read
  video = max > step ? { max, step, url: file, frames, ratio, cells: 0, pictures, info } : null;
  wanted = null;
  stage.hidden = true;
  picture.clear();
  mark(video ? max : 0);
  if (!video) return;
  // Where the video's chapters begin.
  for (const { start } of info?.chapters || []) {
    if (start <= 0 || start >= max) continue;
    const tick = h('i');
    tick.style.left = `${(100 * start) / max}%`;
    ticks.append(tick);
  }
  for (const end of [from, to]) Object.assign(end, { min: 0, max, step });
  set(0, max);
}

export function setHidden(hidden) {
  bar.hidden = marks.hidden = hidden || !video;
  stage.hidden = bar.hidden || !video.pictures;
  fill();
  if (!stage.hidden) showPicture(from);
}

// The picture at an end, large: one at a time; moved on meanwhile, only the last place is read next.
let wanted = null; // the end whose picture is wanted
let showing = false;
async function showPicture(end) {
  if (stage.hidden) return;
  wanted = end;
  $('clip-stage-time').textContent = `${end === from ? 'Start' : 'End'} ${formatTenths(Number(end.value))}`;
  if (showing) return;
  showing = true;
  while (wanted) {
    const mine = video;
    const at = Number(wanted.value);
    wanted = null;
    const good = await picture.show(mine.info, Math.max(0, Math.min(at, mine.max - 0.3))); // there is none at the very end
    if (good) mine.shown = true;
    else if (mine === video && !mine.shown) (mine.pictures = false), (stage.hidden = true), (wanted = null); // its site gives none
  }
  showing = false;
}

// Puts the ends where the typed times are.
export function set(start, end) {
  if (!video) return;
  const before = [from.value, to.value];
  from.value = start;
  to.value = end;
  draw();
  if (from.value !== before[0]) showPicture(from);
  else if (to.value !== before[1]) showPicture(to);
}

function draw() {
  const [a, b] = [from, to].map((x) => Number(x.value) / video.max);
  part.style.setProperty('--from', a);
  part.style.setProperty('--to', b);
  // Both ends at the far right: the start stays within reach.
  from.style.zIndex = a > 0.5 ? 2 : '';
  for (const x of [from, to]) x.setAttribute('aria-valuetext', formatTime(Number(x.value)));
}

export const formatTime = (s) => (video?.step < 1 ? `${Math.round(s * 10) / 10}` : formatTenths(s));

function slide(end) {
  if (!video) return;
  const { max, step } = video;
  // The ends never cross: a clip is at least one step long.
  if (end === from && Number(from.value) > Number(to.value) - step) from.value = Number(to.value) - step;
  if (end === to && Number(to.value) < Number(from.value) + step) to.value = Number(from.value) + step;
  draw();
  const at = Number(end.value);
  onMove(Number(from.value), Number(to.value), max);
  $('clip-peek-time').textContent = video.step < 1 ? `${at.toFixed(1)} s` : formatDuration(at);
  peek.style.setProperty('--at', at / max);
  showPicture(end);
  peekFrame.hidden = !video.ratio || (!stage.hidden && !video.frames); // the large one is as quick
  peek.hidden = false;
  clearTimeout(hideTimer);
  if (!held) hideTimer = setTimeout(() => held || (peek.hidden = true), 1500); // moved by a key
  if (!peekFrame.hidden) look(at);
}

// A site's frame at a moment, as an element `height` px high: its place on its sheet.
function siteFrame(at, height) {
  const { urls, cols, rows, w, h: tall, every } = video.frames;
  const n = Math.min(Math.floor(at / every), urls.length * cols * rows - 1);
  const sheet = Math.min(Math.floor(n / (cols * rows)), urls.length - 1);
  const [width, place] = [(height * w) / tall, n % (cols * rows)];
  const cell = h('div', { className: 'clip-frame' });
  Object.assign(cell.style, {
    width: `${width}px`,
    height: `${height}px`,
    backgroundImage: `url(${JSON.stringify(urls[sheet])})`,
    backgroundSize: `${cols * width}px auto`,
    backgroundPosition: `${-(place % cols) * width}px ${-Math.floor(place / cols) * height}px`,
  });
  return cell;
}

// ffmpeg reads a file's frame at the very end only just before it.
const fileFrame = (at) => window.api.frameAt(video.url, Math.min(at, video.max - 0.1)).catch(() => '');

// The frame above the end being moved. A file's is read by ffmpeg, one at a time: moved on meanwhile, only the last
// place asked for is read next.
async function look(at) {
  if (video.frames) return peekFrame.replaceChildren(siteFrame(at, PEEK));
  asked = at;
  if (reading) return;
  reading = true;
  while (asked != null) {
    const mine = video;
    const next = asked;
    asked = null;
    const src = await fileFrame(next);
    if (src && mine === video) peekFrame.replaceChildren(h('img', { alt: '', src }));
  }
  reading = false;
}

// The frames along the bar, as many as fit its width, each from the moment its middle stands for (the last one may be cut by the edge).
async function fill() {
  if (bar.hidden || !video?.ratio) return;
  const width = strip.clientWidth;
  const cell = HEIGHT * video.ratio; // a frame's width
  const count = Math.max(1, Math.ceil(width / cell));
  if (!width || count === video.cells) return;
  video.cells = count;
  const mine = ++turn;
  const times = Array.from({ length: count }, (_, i) => Math.min(1, ((i + 0.5) * cell) / width) * video.max);
  if (video.frames) return strip.replaceChildren(...times.map((t) => siteFrame(t, HEIGHT)));
  const cells = times.map(() => h('div', { className: 'clip-frame' }));
  for (const c of cells) Object.assign(c.style, { width: `${cell}px`, height: `${HEIGHT}px` });
  strip.replaceChildren(...cells);
  // Two at a time, and none any more once another video (or width) is shown.
  let next = 0;
  const work = async () => {
    while (next < count && mine === turn) {
      const i = next++;
      const src = await fileFrame(times[i]);
      if (src && mine === turn) cells[i].replaceChildren(h('img', { alt: '', src }));
    }
  };
  await Promise.all([work(), work()]);
}
