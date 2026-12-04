import { $ } from '../lib/dom.js';

// More options > Image format: JPG or PNG for saved images (thumbnails and slideshow images; profile
// pictures and banners are always PNG). Remembered (prefs.imageFormat).
const root = $('image-format');
const options = $('image-format-options');

export const get = () => options.querySelector('input:checked').value;

export function init(prefs, onChange) {
  options.querySelector(`input[value="${prefs.imageFormat}"]`).checked = true;
  options.addEventListener('change', () => {
    window.api.setPrefs({ imageFormat: get() });
    onChange();
  });
}

export function setHidden(hidden) {
  root.hidden = hidden;
}

export function setDisabled(disabled) {
  root.disabled = disabled;
}
