import { $ } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';

const root = $('slideshow');
const legend = $('slideshow-legend');
const options = $('slideshow-options');
const imagesLabel = options.querySelector('input[value="images"] + span');
const hint = $('slideshow-hint');
const secondsBox = $('slide-seconds-section');
const seconds = $('slide-seconds');
const mp3 = options.querySelector('input[value="mp3"]');
let info = null; // the slideshow shown, or { list: true } for the photo posts in a TikTok playlist or profile
let choices = () => ({ count: null, quality: 'hd', image: 'jpg' }); // picked slides (null: all), quality, image format

const LABEL = { images: 'Download images', video: 'Download video', mp3: 'Download MP3' };

// A story, one-photo post or one picked slide is one item: one image, and a video as long as its sound.
const count = () => choices().count ?? info?.slides;
const single = () => !info?.list && count() === 1;
const what = () => (info.story ? 'story' : info.slides === 1 ? 'photo' : 'slideshow');
const sizeOf = (quality) => (quality === 'normal' ? '720×1280' : '1080×1920');

export const get = () => options.querySelector('input:checked').value;
export const getSeconds = () => Number(seconds.value);
export const secondsShown = () => !secondsBox.hidden; // it sits in More options, which shows for it
export const ext = () => ({ images: single() ? choices().image : '', video: 'mp4', mp3: 'mp3' })[get()]; // '' = a folder
export const label = () => (get() !== 'images' ? LABEL[get()] : single() ? 'Download image' : `Download ${count()} images`);

export function update() {
  const mode = get();
  secondsBox.hidden = !info || root.hidden || mode !== 'video' || single();
  if (!info) return;
  const { quality, image } = choices();
  const img = image.toUpperCase();
  if (info.list) {
    hint.textContent = mode === 'video' ? `Each photo post becomes a ${sizeOf(quality)} MP4 with its sound.` : `Each photo post's images are saved as ${img} in a folder named after the post.`;
    return;
  }
  const n = count();
  const length = single() && info.duration ? info.duration : n * getSeconds();
  const size = quality === 'normal' ? 'smaller size (within 720×1280)' : 'original quality';
  const soundLength = info.duration ? ` (${formatDuration(info.duration)})` : ''; // to pick seconds per slide by
  hint.textContent = {
    images: single() ? `One ${img} in ${size}.` : `${n} ${img} images in ${size}, saved in a folder named after the post.`,
    video: `${sizeOf(quality)} MP4, ${length} seconds, ${info.sound ? `with the ${what()}'s sound${single() ? '' : soundLength}` : 'no sound'}.`,
    mp3: info.sound ? `Sound: ${info.sound}${soundLength}.` : `This ${what()} has no sound.`,
  }[mode];
}

// TikTok photo posts and stories: Images (Image), Video or Sound only, in place of the video
// controls. A TikTok playlist or profile ({ list: true }) gets Images or Video for the photo posts
// in it (Video at first, as before). null hides them.
export function show(slideshow) {
  info = slideshow;
  root.hidden = !info;
  if (info) {
    legend.textContent = info.list ? 'Save photo posts in this list as' : `Save ${what()} as`;
    imagesLabel.textContent = !info.list && info.slides === 1 ? 'Image' : 'Images';
    options.querySelector(`input[value="${info.list ? 'video' : 'images'}"]`).checked = true;
    mp3.closest('.segment').hidden = !!info.list;
    mp3.disabled = !info.list && !info.sound;
  }
  update();
}

// A playlist shows the choice only with Video (MP4).
export function setHidden(hidden) {
  root.hidden = hidden || !info;
  update();
}

// "Seconds per slide" is remembered (prefs.slideSeconds). state() gives the picked slide count,
// quality and image format, which the hint and file extension follow.
export function init(prefs, onChange, state) {
  choices = state;
  seconds.value = String(prefs.slideSeconds);
  options.addEventListener('change', () => (update(), onChange()));
  seconds.addEventListener('change', () => {
    update();
    window.api.setPrefs({ slideSeconds: getSeconds() });
  });
}

export function setDisabled(disabled) {
  root.disabled = disabled;
  seconds.disabled = disabled;
}
