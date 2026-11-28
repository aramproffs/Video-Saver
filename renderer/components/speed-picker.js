import { $ } from '../lib/dom.js';

const select = $('speed');
const hint = $('speed-hint');

// Playback speed of the saved file (YouTube and TikTok, video and MP3). Kept across links.
export const get = () => Number(select.value);

export function init(onChange) {
  select.addEventListener('change', () => {
    hint.textContent = get() === 1 ? '' : 'The file is re-encoded at this speed after downloading, which takes extra time.';
    onChange(get());
  });
}

export function setDisabled(disabled) {
  select.disabled = disabled;
}
