import { $ } from '../lib/dom.js';

const root = $('format');
const options = $('format-options');
const mp4 = options.querySelector('input[value="mp4"]');
const image = options.querySelector('input[value="image"]');
const hint = $('format-hint');
let swapped = false; // MP4 was swapped for MP3 because the link has no video

export const get = () => options.querySelector('input:checked').value;

// A link with no video (audio only, such as a podcast): no Video (MP4), so MP3 is picked without changing the remembered
// format; the next link with video gets MP4 back. noImage (a sound file without a cover): no Thumbnail either.
// Returns true when it changed the pick.
export function setAudioOnly(on, what = 'link', noImage = false) {
  mp4.disabled = on;
  image.disabled = noImage;
  hint.textContent = on ? `This ${what} has no ${noImage ? 'video or picture' : 'video'}, so it is saved as MP3.` : '';
  const fromMp4 = on && mp4.checked; // only MP4 comes back later (Thumbnail is a one-off)
  const swap = on ? fromMp4 || (noImage && image.checked) : swapped && get() === 'mp3';
  if (swap) options.querySelector(`input[value="${on ? 'mp3' : 'mp4'}"]`).checked = true;
  swapped = on && (swapped || fromMp4);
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
