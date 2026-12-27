import { $ } from '../lib/dom.js';

const root = $('sound-choice');
const options = $('sound-choice-options');
const hint = $('sound-choice-hint');
const soundOption = options.querySelector('input[value="sound"]');
const browseOption = options.querySelector('input[value="browse"]');
let page = null;

export const get = () => options.querySelector('input:checked').value;

function update() {
  const n = page.videos.entries.length;
  const lines = [];
  if (!page.hasSound) lines.push("This sound's file could not be found, but the videos using it can be downloaded.");
  if (!n) lines.push('TikTok lists no videos using this sound, so only the sound itself can be downloaded.');
  else if (get() === 'browse' && n < page.total) lines.push(`The ${n} most popular of ${page.total.toLocaleString()} videos using this sound. TikTok does not list more outside its app.`);
  if (get() === 'sound') lines.push('Saved as an MP3 with its title and creator.');
  hint.textContent = lines.join(' ');
}

// TikTok sound pages: the sound as an MP3, or the videos using it as a playlist. null hides the choice.
export function show(sound) {
  page = sound;
  root.hidden = !page;
  if (!page) return;
  soundOption.disabled = !page.hasSound;
  browseOption.disabled = !page.videos.entries.length;
  (page.hasSound ? soundOption : browseOption).checked = true;
  update();
}

export function init(onChange) {
  options.addEventListener('change', () => {
    update();
    onChange(get());
  });
}

export function setDisabled(disabled) {
  root.disabled = disabled;
}
