import { $, h, helpTip } from '../lib/dom.js';
import { evenColumns, match as matchQuality } from './quality-picker.js';

// More options > Version (TikTok videos): each version TikTok keeps of the video (resolution, codec, bitrate,
// size), Sharpened and Sharpened CRF 20 (HD's version sharpened after the download: nearly lossless, or a smaller
// file). The version the Quality pick saves is checked, again whenever Quality changes; picking another saves
// that one instead, and Quality then shows the option that saves it, or none (its hint names the pick). Not remembered.
const root = $('version');
const box = $('version-options');
const SHARPENED = { sharpen: 'Sharpened', sharpen20: 'Sharpened CRF 20' };
let video = null; // the loaded video's { versions, hd, normal } (downloader/tiktok-versions.js)
let quality = ''; // the Quality pick: 'hd' or 'normal'
let sizeOf = () => ''; // "~1.6 MB" for a version id, '' when unknown (size-estimate.js)

new ResizeObserver(() => evenColumns(box)).observe(box);
helpTip($('version-help-btn'));

// A picked version that HD or Normal saves is that Quality option; any other (or Sharpened) leaves Quality unpicked.
// Registered before size-estimate.js's listener, so the Download button reads the new state.
box.addEventListener('change', () => {
  const q = ['hd', 'normal'].find((k) => video?.[k] && video[k] === checked()) || '';
  if (q) quality = q;
  matchQuality(q, q ? '' : label());
});

export function init(sizes) {
  sizeOf = sizes;
}

const option = (value, label, sub) =>
  h(
    'label',
    { className: 'segment' },
    h('input', { type: 'radio', name: 'version', value }),
    h('span', {}, h('span', { className: 'q-label', textContent: label }), h('span', { className: 'q-size', textContent: sub }))
  );

// A TikTok video's versions (info.versions), or null for anything else (hidden); then the Quality pick's is checked.
export function show(versions, q) {
  video = versions?.versions.length ? versions : null;
  root.hidden = !video;
  if (!video) return box.replaceChildren();
  box.replaceChildren(...video.versions.map((v) => option(v.id, v.label, '')), ...Object.entries(SHARPENED).map(([id, name]) => option(id, name, '')));
  updateSizes();
  sync(q);
}

// The Quality pick changed: its version is checked again (and Quality's hint no longer names another pick).
export function sync(q) {
  quality = q;
  for (const input of box.querySelectorAll('input')) input.checked = !!video && input.value === video[q];
  if (video) matchQuality(q, '');
}

// Each version's bitrate and estimated size under its name ("464 kbps · ~1.6 MB"), and each Sharpened's resolution
// and estimated size ("1080p · ~16 MB"); again when a clip changes them.
export function updateSizes() {
  if (!video) return;
  const sub = (id, parts) => (box.querySelector(`input[value="${id}"] + span .q-size`).textContent = parts.filter(Boolean).join(' · '));
  for (const v of video.versions) sub(v.id, [v.kbps ? `${v.kbps} kbps` : '', sizeOf(v.id)]);
  const hd = video.versions.find((v) => v.id === video.hd);
  for (const id of Object.keys(SHARPENED)) sub(id, [hd ? `${hd.res}p` : '', sizeOf(id)]);
  evenColumns(box);
}

const checked = () => box.querySelector('input:checked')?.value || '';

// The picked version's id, 'sharpen' or 'sharpen20'; '' when it is the one the Quality pick saves anyway, or hidden.
export const get = () => (!root.hidden && video && checked() !== video[quality] ? checked() : '');

// What the Download button says for the picked version ("576p H.264 464 kbps", "Sharpened CRF 20"); '' as for get().
export function label() {
  const id = get();
  return SHARPENED[id] || video?.versions.find((v) => v.id === id)?.name || '';
}

export function setHidden(hidden) {
  root.hidden = hidden || !video;
}
