import { $, h } from '../lib/dom.js';

const root = $('quality');
const box = $('quality-options');
const hint = $('quality-hint');

// Shown before video info arrives; availability comes from the main process.
// Ordered best to worst; the order decides what "next best" means when falling back.
const SETS = {
  youtube: [
    { id: 'best', label: 'Best available' },
    { id: '2160', label: '4K (2160p)' },
    { id: '1440', label: '1440p' },
    { id: '1080', label: '1080p' },
    { id: '720', label: '720p' },
    { id: '480', label: '480p' },
    { id: '360', label: '360p' },
  ],
  tiktok: [{ id: 'hd', label: 'HD' }, { id: 'normal', label: 'Normal' }],
};
const preferred = { youtube: '1080', tiktok: 'hd' };
let platform = 'youtube';

function render(options, checkedId) {
  box.replaceChildren(
    ...options.map((o) =>
      h(
        'label',
        { className: 'segment' },
        h('input', { type: 'radio', name: 'quality', value: o.id, disabled: !o.available, checked: o.id === checkedId }),
        h('span', { textContent: o.label })
      )
    )
  );
}

// Options for a platform with nothing selectable yet.
export function reset(p = 'youtube') {
  platform = p;
  render(SETS[p].map((o) => ({ ...o, available: false })), preferred[p]);
  hint.textContent = '';
}

// Picks the preferred option, else the next best below it, else the first available.
export function set(p, options) {
  platform = p;
  const order = SETS[p].map((o) => o.id);
  const want = preferred[p];
  const rank = (id) => order.indexOf(id);
  const usable = options.filter((o) => o.available);
  const pick = usable.find((o) => o.id === want) || usable.find((o) => rank(o.id) > rank(want)) || usable[0];
  render(options, pick?.id);

  const off = options.filter((o) => !o.available).map((o) => `${o.label} is ${o.reason}.`);
  const fallback = pick && pick.id !== want ? `${SETS[p][rank(want)].label} is not offered for this video. Using ${pick.label}.` : '';
  hint.textContent = [...off, fallback].filter(Boolean).join(' ');
}

// Playlists: every option, since each video falls back to its own next best.
export function setAll(p) {
  set(p, SETS[p].map((o) => ({ ...o, available: true, reason: '' })));
}

export const get = () => box.querySelector('input:checked')?.value;

export function setDisabled(disabled) {
  root.disabled = disabled;
}

export function setHidden(hidden) {
  root.hidden = hidden;
}

box.addEventListener('change', (e) => {
  preferred[platform] = e.target.value;
  hint.textContent = '';
});
