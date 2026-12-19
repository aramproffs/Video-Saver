import { $, h } from './dom.js';

// Where each kind of error is shown: the box (section) it belongs to and its name in messages.
const BOXES = {
  url: ['url-section', 'Link'],
  quality: ['quality', 'Quality'],
  subs: ['subs-section', 'Subtitles'],
  thumbnail: ['format', 'Format'],
  thumbQuality: ['thumb-quality', 'Thumbnail quality'],
  clip: ['clip-section', 'Clip'],
  speed: ['speed-section', 'Playback speed'],
  mute: ['mute-section', 'Remove sound'],
  music: ['music-section', 'Remove music'],
  version: ['version', 'Version'],
  filename: ['filename-section', 'File name'],
  folder: ['folder-section', 'Save folder'],
};

export const boxName = (field) => BOXES[field]?.[1] || '';

function clear(box) {
  box.classList.remove('has-error');
  box.querySelector(':scope > .box-error')?.remove();
}

// Marks the box in red, shows the message right under it and brings it into view.
// Returns false when the field has no box (the caller then shows the error elsewhere).
export function showFieldError(field, message) {
  if (field === 'version' && $('version').hidden) field = 'quality'; // Sharpened: under Quality but for a TikTok video
  const box = BOXES[field] && $(BOXES[field][0]);
  if (!box || box.hidden) return false;
  const more = box.closest('details');
  if (more) more.open = true; // speed, subtitles and clip sit inside "More options"
  clear(box);
  box.classList.add('has-error');
  box.append(h('div', { className: 'field-msg box-error', role: 'alert', textContent: message }));
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  box.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
  // A box of choices (Format, Quality, Version) focuses the picked one; a legend's "?" is never the target.
  const target = box.querySelector(':scope > .segmented input:checked:not(:disabled)') || box.querySelector('input:not([type=hidden]):not(:disabled), select, button:not(:disabled):not(.help-btn)');
  target?.focus({ preventScroll: true });
  return true;
}

export function clearFieldErrors() {
  for (const [id] of Object.values(BOXES)) {
    const box = $(id);
    if (box) clear(box);
  }
}

// Changing anything inside a marked box removes its error.
for (const [id] of Object.values(BOXES)) {
  const box = $(id);
  const reset = () => box.classList.contains('has-error') && clear(box);
  box?.addEventListener('input', reset);
  box?.addEventListener('change', reset);
}
