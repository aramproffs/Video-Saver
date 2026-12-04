import { $ } from '../lib/dom.js';

const root = $('format');
const options = $('format-options');

export const get = () => options.querySelector('input:checked').value;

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
