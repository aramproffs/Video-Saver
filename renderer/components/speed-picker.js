import { $ } from '../lib/dom.js';

const select = $('speed');
const hint = $('speed-hint');

// Playback speed of the saved file (video and MP3). Back to 1x for each new link (reset), like Remove sound, so no
// later download changes speed unseen; the Download button names a changed one ("2x").
export const get = () => Number(select.value);
let changed = () => {};

const sync = () => {
  hint.textContent = get() === 1 ? '' : 'The file is re-encoded at this speed, which takes extra time.';
  changed(get());
};

export function init(onChange) {
  changed = onChange;
  select.addEventListener('change', sync);
}

export function reset() {
  select.value = '1';
  sync();
}

export function setDisabled(disabled) {
  select.disabled = disabled;
}
