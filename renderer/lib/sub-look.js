import { h } from './dom.js';

// How subtitles look, in the picture (More options > Download subtitles) and in the player: one look for both, remembered
// (pref subLook). downloader/burn.js draws them into a video with the same numbers: x is the middle of their box and y its
// lower edge (its upper one in the upper half), width how wide it may get, as fractions of the picture; size is in percent of
// the picture's shorter side. edge and thick: the outline's color and how thick it is, in percent of the letters' size.
export const USUAL = { x: 0.5, y: 0.94, width: 0.8, size: 5.5, color: '#ffffff', back: 'outline', edge: '#101010', thick: 7, bold: true };
const FONT = document.documentElement.dataset.platform === 'android' ? { name: 'Roboto', tall: 1.172 } : { name: 'Arial', tall: 1.117 };
const COLORS = [['#ffffff', 'White'], ['#ffe14d', 'Yellow'], ['#7fe3ff', 'Light blue'], ['#8df08a', 'Green']];
const EDGES = [['#101010', 'Black'], ['#ffffff', 'White'], ['#d3222a', 'Red'], ['#1f4fd8', 'Blue']];
const BACKS = [['outline', 'Outline'], ['box', 'Dark box'], ['none', 'Nothing']];
const between = (v, low, high) => Math.min(high, Math.max(low, v));

let look = { ...USUAL };
const drawn = new Set(); // what shows the look: called when it changes
let saving;

export const getLook = () => ({ ...look });
export const onLook = (cb) => drawn.add(cb);
export function init(saved) {
  look = { ...USUAL, ...saved };
  drawn.forEach((cb) => cb());
}
function change(patch) {
  look = { ...look, ...patch };
  drawn.forEach((cb) => cb());
  clearTimeout(saving);
  saving = setTimeout(() => window.api.setPrefs({ subLook: look }).catch(() => {}), 400);
}

// The words on a picture: moved by dragging them (or with the arrow keys), made wider or narrower by their sides (Shift and
// the arrow keys). stage: the element over the picture; rect(): where in it the picture is, { left, top, width, height }.
export function subBox(stage, rect) {
  const words = h('span', { className: 'sub-words', dir: 'auto' });
  const sides = ['left', 'right'].map((side) => h('i', { className: `sub-side is-${side}` }));
  const box = h('div', { className: 'sub-box', tabIndex: 0, ariaLabel: 'Subtitles. The arrow keys move them, with Shift they get wider or narrower.' }, h('span', { className: 'sub-line' }, words), ...sides);
  box.setAttribute('role', 'group');
  const guide = h('i', { className: 'sub-guide', hidden: true });
  stage.append(guide, box);
  let lift = 0; // pixels it is moved up, over a player's controls

  const draw = () => {
    const r = rect();
    box.hidden = !words.textContent || !(r?.width > 0);
    if (box.hidden) return;
    const em = (Math.min(r.width, r.height) * look.size) / 100;
    const top = look.y <= 0.5;
    const width = Math.min(look.width, 1);
    const left = between(look.x - width / 2, 0, 1 - width);
    Object.assign(box.style, {
      left: `${r.left + left * r.width}px`, width: `${width * r.width}px`, fontSize: `${em}px`, lineHeight: FONT.tall, fontFamily: `${FONT.name}, sans-serif`, fontWeight: look.bold ? 700 : 400, color: look.color,
      top: top ? `${r.top + look.y * r.height}px` : 'auto', bottom: top ? 'auto' : `${Math.max(stage.clientHeight - r.top - look.y * r.height, lift)}px`,
    });
    box.dataset.back = look.back;
    box.style.setProperty('--edge', look.edge);
    box.style.setProperty('--thick', `${(2 * look.thick) / 100}em`); // half of a letter's stroke lies under it
    Object.assign(guide.style, { left: `${r.left + r.width / 2}px`, top: `${r.top}px`, height: `${r.height}px` });
  };

  const place = (x, y) => {
    const r = rect();
    const half = look.width / 2;
    const tall = box.offsetHeight / r.height;
    x = half >= 0.5 ? 0.5 : between(x, half, 1 - half);
    if (Math.abs(x - 0.5) < 0.015) x = 0.5;
    guide.hidden = x !== 0.5;
    const middle = between(y, tall / 2, Math.max(tall / 2, 1 - tall / 2)); // y: where its middle is wanted
    change({ x, y: middle < 0.5 ? between(middle - tall / 2, 0, 0.5) : between(middle + tall / 2, 0.501, 1) });
  };
  const widen = (width) => change({ width: between(width, 0.15, 2 * Math.min(look.x, 1 - look.x)) });
  const middleY = () => {
    const r = rect(), b = box.getBoundingClientRect(), s = stage.getBoundingClientRect();
    return (b.top + b.height / 2 - s.top - r.top) / r.height;
  };

  box.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    box.focus({ preventScroll: true });
    box.setPointerCapture(e.pointerId);
    box.classList.add('is-held');
    const side = e.target.closest('.sub-side');
    const start = { x: look.x, y: middleY(), width: look.width, px: e.clientX, py: e.clientY };
    const move = (m) => {
      const r = rect();
      if (side) return widen(start.width + (2 * (m.clientX - start.px) * (side.classList.contains('is-left') ? -1 : 1)) / r.width); // both sides, so that its middle stays
      place(start.x + (m.clientX - start.px) / r.width, start.y + (m.clientY - start.py) / r.height);
    };
    const end = () => {
      box.removeEventListener('pointermove', move);
      box.classList.remove('is-held');
      guide.hidden = true;
    };
    box.addEventListener('pointermove', move);
    box.addEventListener('lostpointercapture', end, { once: true });
  });
  box.addEventListener('click', (e) => e.stopPropagation()); // over a video, a click would pause it
  box.addEventListener('keydown', (e) => {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] || [];
    if (dx === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) widen(look.width + (dx || -dy) * 0.02);
    else place(look.x + dx * (Math.abs(look.x + dx * 0.01 - 0.5) < 0.015 ? 0.03 : 0.01), middleY() + dy * 0.01);
    guide.hidden = true;
  });
  onLook(draw);
  new ResizeObserver(draw).observe(stage);
  return {
    box,
    draw,
    say: (text) => ((words.textContent = text), draw()),
    lift: (px) => (px === lift || box.classList.contains('is-held') ? null : ((lift = px), draw())),
  };
}

// Size, color, what is behind the letters, the outline's color and thickness, bold and Reset, as fields.
let count = 0;
export function lookControls() {
  const n = ++count;
  const size = h('input', { className: 'range', type: 'range', min: 3, max: 14, step: 0.5, ariaLabel: 'Size of the subtitles' });
  const radio = (name, value, label, className, ...inside) => h('label', { className, title: label }, h('input', { type: 'radio', name: `${name}-${n}`, value, ariaLabel: label }), ...inside);
  // A row of colors to pick from, the last one any other. key: what of the look it sets.
  const swatches = (key, list) => {
    const own = h('input', { type: 'color', title: 'Another color', ariaLabel: 'Another color' });
    const dots = list.map(([value, label]) => {
      const dot = h('span');
      dot.style.background = value;
      return radio(`sub-${key}`, value, label, 'swatch', dot);
    });
    own.addEventListener('input', () => change({ [key]: own.value }));
    for (const d of dots) d.firstChild.addEventListener('change', (e) => change({ [key]: e.target.value }));
    const draw = () => {
      own.value = look[key];
      for (const d of dots) d.firstChild.checked = d.firstChild.value === look[key];
      own.parentElement.classList.toggle('is-chosen', !list.some(([v]) => v === look[key]));
    };
    return { el: h('div', { className: 'swatches' }, ...dots, h('label', { className: 'swatch is-own' }, own)), draw };
  };
  const colors = swatches('color', COLORS);
  const edges = swatches('edge', EDGES);
  const thick = h('input', { className: 'range', type: 'range', min: 2, max: 16, step: 1, ariaLabel: 'How thick the outline is' });
  const backs = BACKS.map(([value, label]) => radio('sub-back', value, label, 'segment', h('span', { textContent: label })));
  const bold = h('input', { type: 'checkbox' });
  const reset = h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Reset the look' });
  const field = (label, ...nodes) => h('div', { className: 'field', role: 'group', ariaLabel: label }, h('span', { className: 'label', textContent: label }), ...nodes);
  const outline = [field('Outline color', edges.el), field('Outline thickness', thick)];
  const el = h(
    'div',
    { className: 'look-controls' },
    field('Size', size),
    field('Color', colors.el),
    field('Behind the letters', h('div', { className: 'segmented' }, ...backs)),
    ...outline,
    h('div', { className: 'look-end' }, h('label', { className: 'check' }, bold, h('span', { textContent: 'Bold' })), reset)
  );
  const draw = () => {
    size.value = look.size;
    colors.draw();
    edges.draw();
    thick.value = look.thick;
    for (const f of outline) f.hidden = look.back !== 'outline';
    for (const b of backs) b.firstChild.checked = b.firstChild.value === look.back;
    bold.checked = look.bold;
  };
  size.addEventListener('input', () => change({ size: Number(size.value) }));
  thick.addEventListener('input', () => change({ thick: Number(thick.value) }));
  for (const b of backs) b.firstChild.addEventListener('change', (e) => change({ back: e.target.value }));
  bold.addEventListener('change', () => change({ bold: bold.checked }));
  reset.addEventListener('click', () => change(USUAL));
  onLook(draw);
  draw();
  return el;
}
