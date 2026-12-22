import { $ } from '../lib/dom.js';

// Title and artist of an MP3 (one video, a sound or a post's sound), saved inside the file for players, with the
// thumbnail as its cover. Settings > Accessibility > Artist and cover in MP3s turns both of those off; the title stays.
// Lists use each video's own.
const section = $('mp3-details');
const title = $('mp3-title');
const artist = $('mp3-artist');
const artistField = $('mp3-artist-field');
const hint = $('mp3-hint');
let tags = null; // { title, artist } as the site says, null for none to edit
let more = true;

function draw() {
  artistField.hidden = !more;
  hint.textContent = more ? 'Saved inside the file, with the thumbnail as its cover, so your player shows them.' : 'Saved inside the file, so your player shows it.';
}

export function show(value) {
  tags = value;
  title.value = tags?.title || '';
  artist.value = tags?.artist || '';
}

export function setMore(value) {
  more = value;
  draw();
}

export function setHidden(hidden) {
  section.hidden = hidden || !tags;
}

// For the download's options: only what was changed; a title that was emptied is the video's own.
export function get() {
  if (section.hidden) return { more };
  const typed = { title: title.value.trim(), artist: artist.value.trim() };
  return { more, ...(typed.title && typed.title !== tags.title && { title: typed.title }), ...(more && typed.artist !== tags.artist && { artist: typed.artist }) };
}
