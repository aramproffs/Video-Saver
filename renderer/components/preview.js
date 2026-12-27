import { $, h, icons, reveal } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';
import { openFile, showFile } from '../lib/open-file.js';

const root = $('preview');
const thumb = $('thumb');
const title = $('preview-title');
const channel = $('preview-channel');
const duration = $('preview-duration');

thumb.addEventListener('error', () => (thumb.hidden = true));

// A link that takes longer than this gets a line that says it is still being read.
const SLOW = 8000;
const reading = $('reading');
let slow;
function setReading(on) {
  clearTimeout(slow);
  reading.hidden = true;
  if (on) slow = setTimeout(() => reveal(reading), SLOW);
}
// onWatch(): its picture was pressed, to watch it here (desktop).
const watch = $('thumb-play');
export function init({ onWatch }) {
  watch.addEventListener('click', onWatch);
}

export function showSkeleton() {
  root.classList.add('is-loading');
  root.classList.remove('is-account');
  root.setAttribute('aria-busy', 'true');
  title.textContent = 'Fetching video info';
  channel.textContent = '';
  duration.textContent = '';
  thumb.removeAttribute('src');
  watch.hidden = true;
  setSaved(null);
  setReading(true);
  reveal(root);
}

// A list's length: its real total while more pages remain ("132 videos", or "100+" when unknown), else
// the videos actually listed (TikTok counts private ones it does not list). A music site's list counts
// tracks, an Instagram profile its latest posts (`latest`: it has more).
function listLength(info) {
  const n = info.hasMore ? info.total ?? `${info.entries.length}+` : info.entries.length;
  const text = `${n} ${info.noun || (info.audioOnly ? 'track' : 'video')}${n === 1 ? '' : 's'}`;
  return info.latest ? `Latest ${text}` : text;
}

// TikTok's slides; an Instagram or Facebook post's photos (Facebook lists the first 5 of a bigger set),
// or its items when some are videos.
function slideCount(info) {
  if (info.platform === 'tiktok') return `${info.slides} slides`;
  if (info.more) return `${info.slides} of ${info.slides + info.more} photos`;
  return `${info.slides} ${info.videos?.length ? 'items' : 'photos'}`;
}

// "10:35" for a video, what a list or photo post holds otherwise.
export function lengthOf(info) {
  if (info.kind === 'playlist') return listLength(info);
  if (info.kind === 'slideshow') return info.story ? 'Story' : info.slides === 1 ? 'Photo' : slideCount(info);
  return info.duration ? formatDuration(info.duration) : '';
}

// "Saved today at 11:42 AM in 1080p" under a video, post or sound that is in the history already, with Show in folder and
// Open. copy: { file, date, format, quality } (history-store.js: savedCopy) or null.
function savedText({ date, format, quality }) {
  const d = new Date(date);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 864e5);
  const year = d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' };
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const when = !date ? '' : days < 1 ? ` today at ${time}` : days === 1 ? ` yesterday at ${time}` : ` on ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...year })}`;
  const how = format === 'mp3' ? 'as MP3' : format === 'subs' ? 'as subtitles' : format === 'image' ? 'as a picture' : format === 'slideshow' ? `as ${quality}` : !quality || /^(Sharpened )?(slideshow|story|photo|post)$/i.test(quality) ? 'as a video' : `in ${quality}`;
  return `Saved${when} ${how}`;
}
const saved = $('preview-saved');
const savedActions = $('preview-actions');
export function setSaved(copy) {
  saved.hidden = savedActions.hidden = !copy;
  if (!copy) return;
  saved.innerHTML = icons.check;
  saved.append(h('span', { textContent: savedText(copy) }));
  const button = (icon, label, onclick) => h('button', { className: `btn btn-ghost btn-icon is-${icon}`, type: 'button', innerHTML: icons[icon], ariaLabel: `${label} (saved before)`, title: label, onclick });
  savedActions.replaceChildren(button('folder', 'Show in folder', () => showFile(copy.file)), button('open', 'Open', () => openFile(copy.file)));
}

// Channels and profiles show their round profile picture (`avatar`) instead of a video thumbnail.
export function show(info) {
  setReading(false);
  root.classList.remove('is-loading');
  root.removeAttribute('aria-busy');
  const src = info.avatar || info.thumbnail;
  root.classList.toggle('is-account', !!info.avatar);
  thumb.hidden = !src;
  watch.hidden = document.documentElement.dataset.platform === 'android' || !(info.watch || (info.kind === 'file' && info.media !== 'image'));
  if (src) thumb.src = src;
  title.textContent = info.title;
  channel.textContent = info.channel;
  duration.textContent = info.live ? 'LIVE' : lengthOf(info);
  duration.classList.toggle('is-live', !!info.live);
  reveal(root);
}

// A list made here gets its picture once its first row was read (own-list.js).
export function setThumb(src) {
  if (!thumb.hidden || !src) return;
  thumb.src = src;
  thumb.hidden = false;
}

export function hide() {
  setReading(false);
  setSaved(null);
  root.hidden = true;
}
