import { $ } from '../lib/dom.js';

// More options > "Remove sound": the saved video has no sound (videos, playlists and slideshow videos;
// hidden for MP3 and images). Off again for every new link, so no later download loses its sound unseen.
const section = $('mute-section');
const box = $('mute');

export const get = () => !section.hidden && box.checked;

export function setHidden(hidden) {
  section.hidden = hidden;
}

export function reset() {
  box.checked = false;
}
