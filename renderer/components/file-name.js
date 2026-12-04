import { $ } from '../lib/dom.js';

const section = $('filename-section');
const input = $('filename');
const ext = $('filename-ext');
const resetButton = $('filename-reset');

let playlist = false;
let original = ''; // the video's own title, filled in as the name

const edited = () => input.value.trim() !== original.trim();

// Fills in the video's own title (selected on focus, so typing replaces it and arrows edit it).
// Playlists always use each video's own title, so the field is left out for them.
export function reset(title, isPlaylist = false) {
  playlist = isPlaylist;
  original = title || '';
  input.value = original;
  input.placeholder = original || 'Original title';
  input.disabled = playlist;
  section.hidden = playlist;
  resetButton.hidden = true;
}

// '' unless the name was changed: the title as it is gives the same file name as before (and keeps
// the " clip 10-20s" tag a clip gets when it has no name of its own).
export const get = () => (edited() ? input.value.trim() : '');

// No extension: the name is a folder's (slideshow images).
export function setExtension(value) {
  ext.textContent = value ? `.${value}` : 'folder';
}

export function setDisabled(disabled) {
  input.disabled = disabled || playlist;
  resetButton.disabled = disabled;
}

input.addEventListener('input', () => (resetButton.hidden = !edited()));
input.addEventListener('focus', () => input.select());
// A click that focuses the field would drop the selection on mouseup; keep it that once.
input.addEventListener('mouseup', (e) => {
  if (input.dataset.justFocused) e.preventDefault();
  delete input.dataset.justFocused;
});
input.addEventListener('mousedown', () => {
  if (document.activeElement !== input) input.dataset.justFocused = '1';
});
resetButton.addEventListener('click', () => {
  input.value = original;
  resetButton.hidden = true;
  input.focus();
});
