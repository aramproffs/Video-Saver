import { $ } from '../lib/dom.js';

const root = $('channel-images');
const avatar = $('channel-avatar');
const banner = $('channel-banner');
const hint = $('channel-images-hint');

// YouTube channels: download the profile picture or banner. TikTok profiles have no banner, so they
// get only the picture. A YouTube channel listing a single video gets no row. null hides the row.
export function show(info) {
  const images = info?.images;
  const single = info?.platform === 'youtube' && info.entries?.length === 1 && !info.hasMore;
  root.hidden = !images || single;
  if (root.hidden) return;
  const tiktok = info.platform === 'tiktok';
  avatar.disabled = !images.avatar;
  banner.hidden = tiktok;
  banner.disabled = !images.banner && !images.bannerVideo;
  hint.textContent = images.bannerVideo ? 'This banner is a video, saved as MP4.' : images.banner || tiktok ? '' : 'This channel has no banner.';
}

// onDownload('avatar' | 'banner')
export function init(onDownload) {
  avatar.addEventListener('click', () => onDownload('avatar'));
  banner.addEventListener('click', () => onDownload('banner'));
}

export function setDisabled(disabled) {
  root.disabled = disabled;
}
