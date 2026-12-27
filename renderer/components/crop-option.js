import { $, h } from '../lib/dom.js';
import { videoPicture } from '../lib/video-picture.js';
import { timeMarks } from '../lib/time-marks.js';

// More options > Crop or turn: one video (a link or a file of this device) turned by quarter turns, mirrored, or cut to a
// part of its picture: a frame over one of its pictures, moved by dragging it and, with "Free", by its corners. The arrow
// keys move it, with Shift they change its size. downloader/look.js does it. Off again for each new link.
const section = $('crop-section');
const on = $('crop-on');
const fields = $('crop-fields');
const shapes = $('crop-shape');
const stage = $('crop-stage');
const moment = $('crop-moment');
const mirror = $('crop-mirror');
const kept = $('crop-state'); // the choice as text, for Up next and "Keep for the next videos"
const mark = timeMarks($('crop-marks'));
const RATIOS = { tall: 9 / 16, square: 1 };
const LEAST = 0.08; // of a side
const START = { shape: 'all', turn: 0, flip: false, x: 0, y: 0, w: 1, h: 1 };
let now = { ...START };
let info = null;
let onChange = () => {};
const seen = new Set(); // what follows the choice: the subtitles' preview

const frame = h('div', { className: 'crop-frame', tabIndex: 0, ariaLabel: 'What is kept. The arrow keys move it, with Shift they change its size.' }, ...['nw', 'ne', 'sw', 'se'].map((c) => h('i', { className: `crop-corner is-${c}` })));
frame.setAttribute('role', 'group');
stage.append(frame);
const picture = videoPicture(stage, draw);
const between = (v, low, high) => Math.min(high, Math.max(low, v));

// Width by height of the turned video, and of the picture that is kept.
function ratio() {
  const size = info?.ratio || 16 / 9;
  return now.turn % 180 ? 1 / size : size;
}
export const shown = () => !section.hidden && on.checked;
export function get() {
  if (!shown() || (now.shape === 'all' && !now.turn && !now.flip)) return null;
  const round = (v) => Math.round(v * 1e4) / 1e4;
  return { shape: now.shape, turn: now.turn, flip: now.flip, x: round(now.x), y: round(now.y), w: round(now.w), h: round(now.h) };
}
// How much of the picture is kept (for the size), and a word for the button.
export const share = () => (get() ? now.w * now.h : 1);
export function label() {
  const c = get();
  return !c ? '' : { tall: 'vertical', square: 'square', free: 'cropped' }[c.shape] || (c.turn ? 'turned' : 'mirrored');
}
export const onLook = (cb) => seen.add(cb);

function draw() {
  const c = picture.canvas;
  frame.hidden = now.shape === 'all' || c.hidden;
  frame.classList.toggle('is-free', now.shape === 'free');
  mirror.setAttribute('aria-pressed', String(now.flip));
  shapes.querySelector(`[value="${now.shape}"]`).checked = true;
  if (frame.hidden) return;
  Object.assign(frame.style, { left: `${c.offsetLeft + now.x * c.offsetWidth}px`, top: `${c.offsetTop + now.y * c.offsetHeight}px`, width: `${now.w * c.offsetWidth}px`, height: `${now.h * c.offsetHeight}px` });
}
function changed() {
  kept.value = get() ? JSON.stringify(get()) : '';
  picture.setLook({ turn: now.turn, flip: now.flip });
  draw();
  seen.forEach((cb) => cb());
  onChange();
}

// The largest frame of a shape, in the middle.
function fit(shape) {
  const wanted = RATIOS[shape];
  const all = ratio();
  if (!wanted) return shape === 'free' ? { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } : { x: 0, y: 0, w: 1, h: 1 };
  const w = Math.min(1, wanted / all), tall = Math.min(1, all / wanted);
  return { x: (1 - w) / 2, y: (1 - tall) / 2, w, h: tall };
}
const setShape = (shape) => ((now = { ...now, shape, ...fit(shape) }), changed());
function turn(by) {
  now = { ...now, turn: (now.turn + by + 360) % 360 };
  Object.assign(now, fit(now.shape));
  changed();
}

// A corner drawn to (x, y): with a shape of its own the frame keeps it.
function stretch(corner, x, y) {
  const left = corner[1] === 'w', top = corner[0] === 'n';
  const [fx, fy] = [left ? now.x + now.w : now.x, top ? now.y + now.h : now.y]; // the corner that stays
  let w = between(left ? fx - x : x - fx, LEAST, left ? fx : 1 - fx);
  let tall = between(top ? fy - y : y - fy, LEAST, top ? fy : 1 - fy);
  const wanted = RATIOS[now.shape];
  if (wanted) {
    const k = wanted / ratio(); // its width by its height, as fractions
    w = Math.min(w, (top ? fy : 1 - fy) * k);
    tall = w / k;
  }
  now = { ...now, w, h: tall, x: left ? fx - w : fx, y: top ? fy - tall : fy };
  changed();
}
const move = (x, y) => ((now = { ...now, x: between(x, 0, 1 - now.w), y: between(y, 0, 1 - now.h) }), changed());

frame.addEventListener('pointerdown', (e) => {
  if (e.button) return;
  e.preventDefault();
  frame.focus({ preventScroll: true });
  frame.setPointerCapture(e.pointerId);
  const corner = e.target.className.match?.(/is-([ns][we])/)?.[1];
  const c = picture.canvas;
  const start = { x: now.x, y: now.y, px: e.clientX, py: e.clientY };
  const drag = (m) => {
    const r = c.getBoundingClientRect();
    if (corner) stretch(corner, (m.clientX - r.left) / r.width, (m.clientY - r.top) / r.height);
    else move(start.x + (m.clientX - start.px) / r.width, start.y + (m.clientY - start.py) / r.height);
  };
  frame.addEventListener('pointermove', drag);
  frame.addEventListener('lostpointercapture', () => frame.removeEventListener('pointermove', drag), { once: true });
});
frame.addEventListener('keydown', (e) => {
  const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] || [];
  if (dx === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  if (e.shiftKey) stretch('se', now.x + now.w + dx * 0.02, now.y + now.h + dy * 0.02);
  else move(now.x + dx * 0.01, now.y + dy * 0.01);
});

// Not its very end, where there is no picture any more.
export function second() {
  const all = info?.duration || 0;
  return Math.min((all * moment.value) / 100, all - Math.min(1, all / 20));
}
const look = () => shown() && info && picture.show(info, second());

export function reset(loaded) {
  info = loaded || null;
  on.checked = false;
  fields.hidden = true;
  moment.value = 33;
  $('crop-moment-row').hidden = !info?.duration || !(info.watch || info.kind === 'file');
  mark(info?.duration);
  picture.clear();
  now = { ...START };
  $('crop-hint').textContent = 'The video is converted, so it takes longer.';
  changed();
}
export function setHidden(hidden) {
  if (section.hidden === hidden) return;
  section.hidden = hidden;
  if (on.checked) seen.forEach((cb) => cb());
}
// The choice brought back (Up next, kept options): its frame, or for a video of another shape the middle.
function bring(text) {
  try {
    const c = JSON.parse(text);
    now = { ...START, turn: [90, 180, 270].includes(c.turn) ? c.turn : 0, flip: !!c.flip, shape: ['tall', 'square', 'free'].includes(c.shape) ? c.shape : 'all' };
    const same = !RATIOS[now.shape] || Math.abs((c.w * ratio()) / c.h - RATIOS[now.shape]) < 0.02;
    Object.assign(now, now.shape !== 'all' && same && c.w > 0 && c.h > 0 ? { x: between(c.x, 0, 1), y: between(c.y, 0, 1), w: between(c.w, LEAST, 1), h: between(c.h, LEAST, 1) } : fit(now.shape));
    changed();
  } catch {} // nothing kept
}

export function init(handler) {
  onChange = handler;
  on.addEventListener('change', () => {
    fields.hidden = !on.checked;
    look();
    changed();
  });
  shapes.addEventListener('change', (e) => (e.stopPropagation(), setShape(e.target.value)));
  $('crop-left').addEventListener('click', () => turn(-90));
  $('crop-right').addEventListener('click', () => turn(90));
  mirror.addEventListener('click', () => {
    // The frame stays on what it was on.
    now = { ...now, flip: !now.flip, x: 1 - now.x - now.w };
    changed();
  });
  moment.addEventListener('change', (e) => (e.stopPropagation(), look()));
  moment.addEventListener('input', (e) => e.stopPropagation());
  kept.addEventListener('change', () => bring(kept.value));
  new ResizeObserver(draw).observe(stage);
}
