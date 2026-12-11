import { $, h } from '../lib/dom.js';

const root = $('quality');
const box = $('quality-options');
const hint = $('quality-hint');

// Shown before video info arrives; availability comes from the main process.
// Ordered best to worst; the order decides what "next best" means when falling back.
const SETS = {
  youtube: [
    { id: 'best', label: 'Best' },
    { id: '2160', label: '4K' },
    { id: '1440', label: '1440p' },
    { id: '1080', label: '1080p' },
    { id: '720', label: '720p' },
    { id: '480', label: '480p' },
    { id: '360', label: '360p' },
    { id: '240', label: '240p' },
    { id: '144', label: '144p' },
  ],
  tiktok: [{ id: 'hd', label: 'HD' }, { id: 'normal', label: 'Normal' }],
};
SETS.other = SETS.youtube; // every other site: resolutions too
SETS.slides = SETS.tiktok; // Instagram and Facebook photo posts: HD or Normal, remembered apart from TikTok's
// The last quality picked on each platform, remembered (prefs.youtubeQuality, tiktokQuality, otherQuality, slidesQuality).
const preferred = { youtube: '1080', tiktok: 'hd', other: '1080', slides: 'hd' };
let platform = 'youtube';

// As few rows as the width allows, then the rows evened out: 9 options as 5+4 or 3+3+3 (never
// 4+4+1), HD and Normal half each. Each column fits its longest label (or size under it).
const GAP = 4;
function layout() {
  const spans = [...box.querySelectorAll('.segment > span')];
  const width = box.clientWidth - 2 * GAP; // inside the box's padding
  if (!spans.length || width <= 0) return;
  const range = document.createRange();
  const label = Math.max(...spans.flatMap((s) => [...s.children].map((c) => (range.selectNodeContents(c), range.getBoundingClientRect().width))));
  const fit = Math.max(1, Math.floor((width + GAP) / (label + 24 + GAP)));
  box.style.setProperty('--cols', Math.ceil(spans.length / Math.ceil(spans.length / fit)));
}
new ResizeObserver(layout).observe(box); // also runs once the options are first shown

let sizeOf = () => ''; // "~275 MB" for a quality id, '' when unknown (size-estimate.js)

function render(options, checkedId) {
  box.replaceChildren(
    ...options.map((o) =>
      h(
        'label',
        { className: 'segment' },
        h('input', { type: 'radio', name: 'quality', value: o.id, disabled: !o.available, checked: o.id === checkedId }),
        h('span', {}, h('span', { className: 'q-label', textContent: o.label }), h('span', { className: 'q-size' }))
      )
    )
  );
  updateSizes();
}

// Each quality's estimated size under its name; again when a clip changes them.
export function updateSizes() {
  for (const input of box.querySelectorAll('input')) {
    const size = input.disabled ? '' : sizeOf(input.value);
    const el = input.nextElementSibling.querySelector('.q-size');
    el.textContent = size;
    el.hidden = !size;
  }
  layout();
}

export function init(prefs, sizes) {
  preferred.youtube = prefs.youtubeQuality;
  preferred.tiktok = prefs.tiktokQuality;
  preferred.other = prefs.otherQuality;
  preferred.slides = prefs.slidesQuality;
  sizeOf = sizes;
}

// Options for a platform with nothing selectable yet.
export function reset(p = 'youtube') {
  platform = p;
  render(SETS[p].map((o) => ({ ...o, available: false })), preferred[p]);
  hint.textContent = '';
}

// Picks the preferred option, else the next best below it, else the nearest above it (a small preferred size
// stays small), else the first available.
// "Best" is listed only when it gets more than the top resolution, so the top one stands in for it.
export function set(p, options) {
  platform = p;
  const order = SETS[p].map((o) => o.id);
  const want = preferred[p];
  const rank = (id) => order.indexOf(id);
  const usable = options.filter((o) => o.available);
  const pick = usable.find((o) => o.id === want) || usable.find((o) => rank(o.id) > rank(want)) || usable.filter((o) => rank(o.id) < rank(want)).pop() || usable[0];
  render(options, pick?.id);

  // What the video lacks; it stays when another quality is picked (the picked one shows which is used).
  const off = options.filter((o) => !o.available).map((o) => `${o.label} is ${o.reason}.`);
  const said = options.some((o) => o.id === want && !o.available); // already explained by its reason
  // A lone "Best (576p)" or "Best available" (a site that gives no sizes) says itself what is saved.
  const lone = options.every((o) => o.id === 'best');
  const fallback = pick && pick.id !== want && want !== 'best' && !said && !lone ? `${SETS[p][rank(want)].label} is not offered for this video.` : '';
  hint.textContent = [...off, fallback].filter(Boolean).join(' ');
}

// Playlists: every option, since each video falls back to its own next best.
export function setAll(p) {
  set(p, SETS[p].map((o) => ({ ...o, available: true, reason: '' })));
}

export const get = () => box.querySelector('input:checked')?.value;
export const label = () => box.querySelector('input:checked + span .q-label')?.textContent || '';

export function setDisabled(disabled) {
  root.disabled = disabled;
}

export function setHidden(hidden) {
  root.hidden = hidden;
}

box.addEventListener('change', (e) => {
  preferred[platform] = e.target.value;
  window.api.setPrefs({ [`${platform}Quality`]: e.target.value });
});
