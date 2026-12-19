import { $, h, helpTip } from '../lib/dom.js';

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
SETS.slides = SETS.tiktok; // Instagram and Facebook photo posts: HD or Normal, remembered apart from TikTok's
// Every set with videos (a single TikTok video has them under More options > Version): also HD's version sharpened (as More options > Version does for one video); their
// photo posts take HD's pictures with these.
const SHARPENED = [{ id: 'sharpen', label: 'Sharpened' }, { id: 'sharpen20', label: 'Sharpened CRF 20' }];
const sharpened = (id) => /^sharpen/.test(id);
SETS.tiktokList = [...SETS.tiktok, ...SHARPENED];
SETS.youtube.push(...SHARPENED);
SETS.other = SETS.youtube; // every other site: resolutions too
helpTip($('quality-help-btn'));
// TikTok photo posts: HD's pictures sharpened too (no CRF for pictures).
SETS.tiktokSlides = SETS.tiktokList.slice(0, 3);
// Files on this device (the Files button): as they are, or sharpened the same ways (a picture: no CRF 20).
SETS.file = [{ id: 'original', label: 'Original' }, ...SHARPENED];
// The last quality picked on each platform, remembered (prefs.youtubeQuality, tiktokQuality, otherQuality, slidesQuality,
// tiktokSlidesQuality, tiktokListQuality, fileQuality).
const preferred = { youtube: '1080', tiktok: 'hd', other: '1080', slides: 'hd', tiktokSlides: 'hd', tiktokList: 'hd', file: 'original' };
let platform = 'youtube';
let lacks = ''; // the hint about what the video lacks (set())

// As few rows as the width allows, then the rows evened out: 9 options as 5+4 or 3+3+3 (never
// 4+4+1), HD and Normal half each. Each column fits its longest label (or size under it).
// Also used by More options > Version (version-picker.js).
const GAP = 4;
export function evenColumns(el) {
  const spans = [...el.querySelectorAll('.segment > span')];
  const width = el.clientWidth - 2 * GAP; // inside the box's padding
  if (!spans.length || width <= 0) return;
  const range = document.createRange();
  const cells = spans.filter((s) => !s.closest('.segment-wide'));
  const label = Math.max(...cells.flatMap((s) => [...s.children].map((c) => (range.selectNodeContents(c), range.getBoundingClientRect().width))));
  const fit = Math.max(1, Math.floor((width + GAP) / (label + 24 + GAP)));
  el.style.setProperty('--cols', Math.ceil(cells.length / Math.ceil(cells.length / fit)));
}
const layout = () => evenColumns(box);
new ResizeObserver(layout).observe(box); // also runs once the options are first shown

let resolutions = {}; // the resolution a Sharpened option sharpens, by its id
let sizeOf = () => ''; // "~275 MB" for a quality id, '' when unknown (size-estimate.js)

function render(options, checkedId) {
  const wide = SETS[platform] === SETS.youtube; // after the resolutions, the two longer names share a row
  resolutions = Object.fromEntries(options.map((o) => [o.id, o.res]));
  $('quality-about').hidden = platform === 'file' || !options.some((o) => o.id === 'sharpen20');
  box.replaceChildren(
    ...options.map((o) =>
      h(
        'label',
        { className: wide && sharpened(o.id) ? 'segment segment-wide' : 'segment' },
        h('input', { type: 'radio', name: 'quality', value: o.id, disabled: !o.available, checked: o.id === checkedId }),
        h('span', {}, h('span', { className: 'q-label', textContent: o.label }), h('span', { className: 'q-size' }))
      )
    )
  );
  updateSizes();
}

// Each quality's estimated size under its name (Sharpened: "1080p · ~120 MB"); again when a clip changes them.
export function updateSizes() {
  for (const input of box.querySelectorAll('input')) {
    const size = input.disabled ? '' : [resolutions[input.value] && `${resolutions[input.value]}p`, sizeOf(input.value)].filter(Boolean).join(' · ');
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
  preferred.tiktokSlides = prefs.tiktokSlidesQuality;
  preferred.tiktokList = prefs.tiktokListQuality;
  preferred.file = prefs.fileQuality;
  sizeOf = sizes;
}

// Options for a platform with nothing selectable yet.
export function reset(p = 'youtube') {
  platform = p;
  render(SETS[p].map((o) => ({ ...o, available: false })), preferred[p]);
  hint.textContent = lacks = '';
}

// Picks the preferred option, else the next best below it, else the nearest above it (a small preferred size
// stays small), else the first available. Sharpened never stands in for a resolution.
// "Best" is listed only when it gets more than the top resolution, so the top one stands in for it.
export function set(p, options) {
  platform = p;
  const order = SETS[p].map((o) => o.id);
  const want = preferred[p];
  const rank = (id) => order.indexOf(id);
  const usable = options.filter((o) => o.available);
  const near = sharpened(want) ? usable : usable.filter((o) => !sharpened(o.id));
  const pick = usable.find((o) => o.id === want) || near.find((o) => rank(o.id) > rank(want)) || near.filter((o) => rank(o.id) < rank(want)).pop() || usable[0];
  render(options, pick?.id);

  // What the video lacks; it stays when another quality is picked (the picked one shows which is used).
  const off = options.filter((o) => !o.available).map((o) => `${o.label} is ${o.reason}.`);
  const said = options.some((o) => o.id === want && !o.available); // already explained by its reason
  // A lone "Best (576p)" or "Best available" (a site that gives no sizes) says itself what is saved.
  const lone = options.every((o) => o.id === 'best' || sharpened(o.id));
  const fallback = pick && pick.id !== want && want !== 'best' && !said && !lone ? `${SETS[p][rank(want)].label} is not offered for this video.` : '';
  hint.textContent = lacks = [...off, fallback].filter(Boolean).join(' ');
}

// A TikTok version was picked (version-picker.js): the Quality option that saves it is checked (not saved as the
// preference), or none for another version or Sharpened, which the hint then names (`picked`).
export function match(id, picked) {
  for (const input of box.querySelectorAll('input')) input.checked = input.value === id;
  hint.textContent = [lacks, picked && `${picked} is picked under More options > Version.`].filter(Boolean).join(' ');
}

// A note under the options for the current choice (app.js: a TikTok list's photo posts with Sharpened CRF 20).
export function note(text) {
  hint.textContent = [lacks, text].filter(Boolean).join(' ');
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
