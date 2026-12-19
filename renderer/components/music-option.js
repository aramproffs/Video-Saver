import { $, helpTip } from '../lib/dom.js';

// More options > "Remove music": the saved video or MP3 keeps its voices and loses its music (the Voc_FT model, on
// this device; Settings > Music remover sets its memory use). Videos and sounds (single, playlists, files on this
// device); hidden for images and slideshows, unavailable while Remove sound is on. Off again for every new link.
const section = $('music-section');
const box = $('music');
const mute = $('mute');

export const get = () => !section.hidden && !box.disabled && box.checked;

export function setHidden(hidden) {
  section.hidden = hidden;
  sync(); // Remove sound is hidden for MP3, so it no longer rules this out
}

export function reset() {
  box.checked = false;
  sync();
}

const sync = () => (box.disabled = !$('mute-section').hidden && mute.checked);

mute.addEventListener('change', sync);
helpTip($('music-help-btn'));
