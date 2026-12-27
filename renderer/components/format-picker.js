import { $ } from '../lib/dom.js';

const root = $('format');
const options = $('format-options');
const mp4 = options.querySelector('input[value="mp4"]');
const image = options.querySelector('input[value="image"]');
const mp3 = options.querySelector('input[value="mp3"]');
// Under Audio (MP3): the sound, or only what is said, as subtitles or as text, where the video has subtitles.
const audio = $('audio-kind');
const sound = audio.querySelector('input[value="mp3"]');
let hasSubs = false;
let hidden = false; // the format's own choices do not apply (a slideshow, a sound page)
const drawAudio = () => (audio.hidden = hidden || !hasSubs || !mp3.checked);
export const setHidden = (value) => ((root.hidden = hidden = value), drawAudio());
const hint = $('format-hint');
let swapped = false; // MP4 was swapped for MP3 because the link has no video

// 'mp4', 'mp3', 'image' (Thumbnail) or 'subs' (Audio > Subtitles or Plain text: subtitle-files.js).
const picked = () => options.querySelector('input:checked').value;
export const get = () => (mp3.checked && hasSubs && !sound.checked ? 'subs' : picked());

// A link with no video (audio only, such as a podcast): no Video (MP4), so MP3 is picked without changing the remembered
// format; the next link with video gets MP4 back. noImage (a sound file without a cover): no Thumbnail either.
// Returns true when it changed the pick.
export function setAudioOnly(on, what = 'link', noImage = false) {
  mp4.disabled = on;
  image.disabled = noImage;
  const none = noImage ? 'video or picture' : 'video';
  hint.textContent = !on ? '' : what === 'files' ? `These files have no ${none}, so they are saved as MP3.` : `This ${what} has no ${none}, so it is saved as MP3.`;
  const fromMp4 = on && mp4.checked; // only MP4 comes back later (Thumbnail is a one-off)
  const swap = on ? fromMp4 || (noImage && image.checked) : swapped && mp3.checked;
  if (swap) options.querySelector(`input[value="${on ? 'mp3' : 'mp4'}"]`).checked = true;
  swapped = on && (swapped || fromMp4);
  return swap;
}

// Whether there are subtitles to save by themselves; without them Audio is its sound again. Returns true when it changed
// the pick.
export function setSubtitles(on) {
  const was = get();
  hasSubs = on;
  if (!on) sound.checked = true;
  drawAudio();
  return get() !== was;
}

// Starts on the last format picked (prefs.format: MP4 or MP3); Thumbnail and the subtitles are one-offs.
export function init(prefs, onChange) {
  options.querySelector(`input[value="${prefs.format}"]`).checked = true;
  options.addEventListener('change', () => {
    if (/^mp[34]$/.test(picked())) window.api.setPrefs({ format: picked() });
    drawAudio();
    onChange(get());
  });
  audio.addEventListener('change', () => onChange(get()));
  drawAudio();
}

export function setDisabled(disabled) {
  root.disabled = disabled;
}
