import { $, reveal } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';

const root = $('preview');
const thumb = $('thumb');
const title = $('preview-title');
const channel = $('preview-channel');
const duration = $('preview-duration');

thumb.addEventListener('error', () => (thumb.hidden = true));

export function showSkeleton() {
  root.classList.add('is-loading');
  root.classList.remove('is-account');
  root.setAttribute('aria-busy', 'true');
  title.textContent = 'Fetching video info';
  channel.textContent = '';
  duration.textContent = '';
  thumb.removeAttribute('src');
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

// Channels and profiles show their round profile picture (`avatar`) instead of a video thumbnail.
export function show(info) {
  root.classList.remove('is-loading');
  root.removeAttribute('aria-busy');
  const src = info.avatar || info.thumbnail;
  root.classList.toggle('is-account', !!info.avatar);
  thumb.hidden = !src;
  if (src) thumb.src = src;
  title.textContent = info.title;
  channel.textContent = info.channel;
  duration.textContent = lengthOf(info);
  reveal(root);
}

export function hide() {
  root.hidden = true;
}
