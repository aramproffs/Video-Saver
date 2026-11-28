import { $ } from '../lib/dom.js';

const on = $('thumb-on');
const fields = $('thumb-fields');
const name = $('thumb-name');
let playlist = false;

// The name field shows while the box is checked. Kept across links, like the format choice.
export const get = () => on.checked;
export const getName = () => (on.checked && !playlist ? name.value.trim() : '');

// Playlists name each thumbnail after its video, so a custom name is off there.
export function setPlaylist(isPlaylist) {
  playlist = isPlaylist;
  name.value = '';
  name.placeholder = playlist ? 'Original titles are used for playlists' : 'Same as the file name';
  name.disabled = playlist;
}

export function setDisabled(disabled) {
  on.disabled = disabled;
  name.disabled = disabled || playlist;
}

on.addEventListener('change', () => {
  fields.hidden = !on.checked;
  if (on.checked && !playlist) name.focus();
});
