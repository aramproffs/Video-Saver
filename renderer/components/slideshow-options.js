import { $, helpTip } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';
import { parseRange, parseSlideTimes, RANGE_ERROR, SLIDE_TIMES_ERROR } from '../lib/range.js';

const root = $('slideshow');
const legend = $('slideshow-legend');
const options = $('slideshow-options');
const imagesLabel = options.querySelector('input[value="images"] + span');
const hint = $('slideshow-hint');
const secondsBox = $('slide-seconds-section');
const seconds = $('slide-seconds');
const timesBox = $('slide-times-section');
const times = $('slide-times');
const timesMsg = $('slide-times-msg');
const rangeBox = $('slide-range-section');
const range = $('slide-range');
const rangeMsg = $('slide-range-msg');
const mp3 = options.querySelector('input[value="mp3"]');
const videoChoice = options.querySelector('input[value="video"]');
let info = null; // the slideshow shown, or { list: true } for the photo posts in a TikTok or Instagram list
// Picked slide count and indexes (null: all), quality, image format, Remove sound.
let choices = () => ({ count: null, picked: null, quality: 'hd', image: 'jpg', mute: false });

const LABEL = { images: 'Download images', video: 'Download video', mp3: 'Download MP3' };

// A story, one-photo post or one picked slide is one item: one image, and a video as long as its sound.
const count = () => choices().count ?? info?.slides;
const single = () => !info?.list && count() === 1;
const what = () => (info.story ? 'story' : info.slides === 1 ? 'photo' : info.platform === 'tiktok' ? 'slideshow' : 'post');
const sizeOf = (quality) => (quality === 'normal' ? '720×1280' : '1080×1920');
// The picked videos of an Instagram carousel (info.videos: their slide indexes), saved as they are with its images.
const pickedVideos = () => (info?.videos || []).filter((i) => choices().picked?.includes(i) ?? true).length;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const get = () => options.querySelector('input:checked').value;
export const getSeconds = () => Number(seconds.value);
export const secondsShown = () => !secondsBox.hidden; // it sits in More options, which shows for it
export const ext = () => ({ images: single() ? (pickedVideos() ? 'mp4' : choices().image) : '', video: 'mp4', mp3: 'mp3' })[get()]; // '' = a folder
export const label = () => (get() !== 'images' ? LABEL[get()] : single() ? (pickedVideos() ? 'Download video' : 'Download image') : `Download ${count()} ${pickedVideos() ? 'files' : 'images'}`);

// "Seconds for specific slides" (a post's video of 2+ slides, or every photo post in a list):
// { times: [[from, to, seconds], ...] } by the post's slide numbers, [] when empty or hidden, or { error }.
export function readTimes() {
  const list = timesBox.hidden || !times.value.trim() ? [] : parseSlideTimes(times.value);
  if (!list) return { error: SLIDE_TIMES_ERROR };
  if (list.some(([, , s]) => s < 0.5 || s > 60)) return { error: 'Use 0.5 to 60 seconds per slide.' };
  if (list.some(([, to]) => !info.list && to > info.slides)) return { error: `This ${what()} has ${info.slides} slides.` };
  return { times: list };
}

// "Slides to save from each photo post" (lists; a single post has slide-picker.js instead): { ranges: [[from, to], ...] }
// by each post's slide numbers, null for all of them (empty or hidden), or { error }.
export function readRange() {
  if (rangeBox.hidden || !range.value.trim()) return { ranges: null };
  const ranges = parseRange(range.value);
  return ranges ? { ranges } : { error: RANGE_ERROR };
}

// The video's seconds: each picked slide for its own seconds (a later entry wins) or Seconds per slide.
function videoLength(list) {
  const numbers = choices().picked?.map((i) => i + 1) ?? Array.from({ length: info.slides }, (_, i) => i + 1);
  const total = numbers.reduce((sum, n) => sum + list.reduce((s, [from, to, t]) => (n >= from && n <= to ? t : s), getSeconds()), 0);
  return Math.round(total * 10) / 10;
}

// One image's video lasts as long as its sound; without one (none, or Remove sound) Seconds per slide sets it.
const ownLength = () => single() && !!info.duration && !choices().mute;

export function update() {
  const mode = get();
  secondsBox.hidden = !info || root.hidden || mode !== 'video' || ownLength();
  timesBox.hidden = secondsBox.hidden || single(); // in a list: for each photo post
  rangeBox.hidden = !info?.list || root.hidden || mode === 'mp3';
  const r = readRange();
  rangeMsg.textContent = r.error || '';
  range.setAttribute('aria-invalid', String(!!r.error));
  const t = readTimes();
  timesMsg.textContent = t.error || '';
  times.setAttribute('aria-invalid', String(!!t.error));
  if (!info) return;
  const { quality, image, mute } = choices();
  const img = image.toUpperCase();
  if (info.list) {
    hint.textContent = {
      images: `Each photo post's images are saved as ${img} in a folder named after the post. Choose slides under More options.`,
      video: `Each photo post becomes a ${sizeOf(quality)} MP4 ${mute ? 'without sound' : 'with its sound'}. Choose slides and seconds under More options.`,
      mp3: "Only the sound of each photo post is saved, as MP3.",
    }[mode];
    return;
  }
  const n = count();
  const v = pickedVideos();
  const length = ownLength() ? info.duration : videoLength(t.times || []);
  const size = quality === 'normal' ? 'smaller size (within 720×1280)' : quality === 'sharpen' ? 'original quality, sharpened' : 'original quality';
  const soundLength = info.duration ? ` (${formatDuration(info.duration)})` : ''; // to pick seconds per slide by
  const files = v ? [n > v && `${plural(n - v, `${img} image`)} in ${size}`, plural(v, 'MP4 video')].filter(Boolean).join(' and ') : `${n} ${img} images in ${size}`;
  hint.textContent = {
    images: single() ? (v ? 'One MP4 video, as it was posted.' : `One ${img} in ${size}.`) : `${files}, saved in a folder named after the post.`,
    video: `${sizeOf(quality)}${quality === 'sharpen' ? ' sharpened' : ''} MP4, ${length} second${length === 1 ? '' : 's'}, ${info.sound && !mute ? `with the ${what()}'s sound${single() ? '' : soundLength}` : 'no sound'}.`,
    mp3: info.sound ? `Sound: ${info.sound}${soundLength}.` : `This ${what()} has no sound.`,
  }[mode] + (info.more ? ` Facebook lists only the first ${info.slides} of this post's ${info.slides + info.more} photos.` : '');
}

// TikTok photo posts and stories, Instagram and Facebook photo posts: Images (Image), Video or Sound
// only, in place of the video controls; an Instagram carousel with videos saves its files (Images and
// videos) only. A TikTok or Instagram list ({ list: true }) gets Images or Video for the photo posts in it
// (Video at first, as before; Images for an Instagram profile: `photos`), or Sound only, with the slides to save
// and their seconds set by number for every photo post (`links`: several link bars). null hides them.
export function show(slideshow) {
  info = slideshow;
  root.hidden = !info;
  times.value = range.value = ''; // their slide numbers belong to one post or list
  if (info) {
    const videos = !info.list && info.videos?.length > 0;
    legend.textContent = info.links ? 'Save photo posts as' : info.list ? 'Save photo posts in this list as' : `Save ${what()} as`;
    imagesLabel.textContent = !info.list && info.slides === 1 ? 'Image' : videos ? 'Images and videos' : 'Images';
    options.querySelector(`input[value="${info.list && !info.photos ? 'video' : 'images'}"]`).checked = true;
    videoChoice.closest('.segment').hidden = videos;
    mp3.closest('.segment').hidden = !!info.photos || videos; // Instagram's photo posts have no sound
    mp3.disabled = !info.list && !info.sound;
  }
  update();
}

// A playlist shows the choice only with Video (MP4).
export function setHidden(hidden) {
  root.hidden = hidden || !info;
  update();
}

// "Seconds per slide" is remembered (prefs.slideSeconds); "Seconds for specific slides" is read when
// it changes (Enter or leaving it). state() gives the picked slides, quality, image format and Remove
// sound, which the hint and file extension follow.
export function init(prefs, onChange, state) {
  choices = state;
  seconds.value = String(prefs.slideSeconds);
  options.addEventListener('change', () => (update(), onChange()));
  seconds.addEventListener('change', () => {
    update();
    window.api.setPrefs({ slideSeconds: getSeconds() });
  });
  times.addEventListener('change', update);
  range.addEventListener('change', update);
  helpTip($('slide-times-btn'));
  helpTip($('slide-range-btn'));
}

// A download started with unreadable slides or slide times: the message and the box, in "More options".
export function focusError() {
  update();
  timesBox.closest('details').open = true;
  (readRange().error ? range : times).focus();
}

export function setDisabled(disabled) {
  root.disabled = disabled;
  seconds.disabled = times.disabled = range.disabled = disabled;
}
