import { $ } from '../lib/dom.js';

const input = $('filename');
const ext = $('filename-ext');

let playlist = false;

// Clears the field and shows the video's own title as the placeholder.
// Playlists always use original titles, so the field is off there.
export function reset(title, isPlaylist = false) {
  playlist = isPlaylist;
  input.value = '';
  input.placeholder = playlist ? 'Original titles are used for playlists' : title || 'Original title';
  input.disabled = playlist;
}

export const get = () => input.value.trim();

export function setExtension(value) {
  ext.textContent = `.${value}`;
}

export function setDisabled(disabled) {
  input.disabled = disabled || playlist;
}
