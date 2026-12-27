import { $ } from '../lib/dom.js';

// Title and creator (the file's artist tag, which players show) of an MP3 (one video, a sound or a post's sound), saved inside the file for players, with the
// thumbnail as its cover. Settings > Miscellaneous > Creator and cover in MP3s turns both of those off; the title stays. So does
// Creator box for videos saved as audio, but not for sound pages and a music site's tracks: those keep what the site says.
// Lists use each video's own.
const section = $('mp3-details');
const title = $('mp3-title');
const artist = $('mp3-artist');
const artistField = $('mp3-artist-field');
const hint = $('mp3-hint');
let tags = null; // { title, artist } as the site says, null for none to edit
let more = true;
let box = false;
let sound = false; // the link is a sound, not a video or a post

function draw() {
  artistField.hidden = !(more && box);
  hint.textContent = more && (box || sound) ? `Saved inside the file, with the ${box ? '' : 'creator and the '}thumbnail as its cover, so your player shows them.` : 'Saved inside the file, so your player shows it.';
}

export function show(value, isSound = false) {
  tags = value;
  sound = isSound;
  draw();
  title.value = tags?.title || '';
  artist.value = tags?.artist || '';
}

// The two settings.
export function setUp({ mp3Details, creatorBox }) {
  more = mp3Details;
  box = creatorBox;
  draw();
}

export function setHidden(hidden) {
  section.hidden = hidden || !tags;
}

// For the download's options: only what was changed; a title that was emptied is the video's own.
export function get() {
  if (section.hidden) return { more, box };
  const typed = { title: title.value.trim(), artist: artist.value.trim() };
  return { more, box, ...(typed.title && typed.title !== tags.title && { title: typed.title }), ...(more && box && typed.artist !== tags.artist && { artist: typed.artist }) };
}
