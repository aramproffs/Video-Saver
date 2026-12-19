import { $ } from '../lib/dom.js';

// More options > Thumbnail quality, with Thumbnail picked: Normal (as the site sends it) or Sharpened (by ffmpeg
// after the download). Remembered (prefs.thumbQuality).
const root = $('thumb-quality');
const options = $('thumb-quality-options');

const value = () => options.querySelector('input:checked').value;
export const get = () => (value() === 'sharpen' ? 'sharpen' : 'hd'); // as a download's quality: a photo post's images in a list follow it
export const label = () => (value() === 'sharpen' ? 'Sharpened' : '');

export function init(prefs, onChange) {
  options.querySelector(`input[value="${prefs.thumbQuality}"]`).checked = true;
  options.addEventListener('change', () => {
    window.api.setPrefs({ thumbQuality: value() });
    onChange();
  });
}

export function setHidden(hidden) {
  root.hidden = hidden;
}
