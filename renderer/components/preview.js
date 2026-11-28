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
  root.setAttribute('aria-busy', 'true');
  title.textContent = 'Fetching video info';
  channel.textContent = '';
  duration.textContent = '';
  thumb.removeAttribute('src');
  reveal(root);
}

export function show(info) {
  root.classList.remove('is-loading');
  root.removeAttribute('aria-busy');
  thumb.hidden = !info.thumbnail;
  if (info.thumbnail) thumb.src = info.thumbnail;
  title.textContent = info.title;
  channel.textContent = info.channel;
  if (info.kind === 'playlist') duration.textContent = `${info.total ?? info.entries.length}${info.total || !info.hasMore ? '' : '+'} videos`;
  else duration.textContent = info.duration ? formatDuration(info.duration) : '';
  reveal(root);
}

export function hide() {
  root.hidden = true;
}
