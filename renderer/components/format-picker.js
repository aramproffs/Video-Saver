import { $ } from '../lib/dom.js';

const root = $('format');
const options = $('format-options');
const mp4 = options.querySelector('input[value="mp4"]');
const hint = $('format-hint');
let swapped = false; // MP4 was swapped for MP3 because the link has no video

export const get = () => options.querySelector('input:checked').value;

// A link with no video (a song, a podcast): no Video (MP4), so MP3 is picked without changing the remembered
// format; the next link with video gets MP4 back. Returns true when it changed the pick.
export function setAudioOnly(on) {
  mp4.disabled = on;
  hint.textContent = on ? 'This link has no video, so it is saved as MP3.' : '';
  const swap = on ? mp4.checked : swapped && get() === 'mp3';
  if (swap) options.querySelector(`input[value="${on ? 'mp3' : 'mp4'}"]`).checked = true;
  swapped = on && (swapped || swap);
  return swap;
}

// Starts on the last format picked (prefs.format: MP4 or MP3); Thumbnail is a one-off and not remembered.
export function init(prefs, onChange) {
  options.querySelector(`input[value="${prefs.format}"]`).checked = true;
  options.addEventListener('change', () => {
    if (get() !== 'image') window.api.setPrefs({ format: get() });
    onChange(get());
  });
}

export function setDisabled(disabled) {
  root.disabled = disabled;
}
