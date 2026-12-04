// Reads a TikTok post from its web page, where TikTok puts the post as JSON
// (__UNIVERSAL_DATA_FOR_REHYDRATION__). Only /video/ pages carry it, also for photo posts and stories.
const http = require('./http');

const DATA = /<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/;

// TikTok's status codes for a post it does not show.
function statusError(code) {
  if (code === 10216 || code === 10222) return 'This video is private. If you can watch it while signed in, add cookies in Settings.';
  if (code) return 'This video was removed or is unavailable.';
  return 'TikTok did not send this post. Try again in a minute.';
}

// The page's data by section ('webapp.video-detail', 'webapp.user-detail', ...); {} when missing.
function scopeOf(html) {
  try {
    return JSON.parse(html.match(DATA)?.[1] || '{}').__DEFAULT_SCOPE__ || {};
  } catch {
    return {};
  }
}

// The post (TikTok's itemStruct) behind a /video/, /photo/ or story link.
async function readPost(url) {
  const m = new URL(url).pathname.match(/^\/@([^/]*)\/(?:video|photo)\/(\d+)/);
  if (!m) throw new Error('This link is not a supported video. Paste a link to a video, Short, post, sound, playlist or profile.');
  const detail = scopeOf(await http.text(`https://www.tiktok.com/@${m[1]}/video/${m[2]}`))['webapp.video-detail'];
  const item = detail?.itemInfo?.itemStruct;
  if (!item?.id) throw new Error(statusError(detail?.statusCode));
  return item;
}

module.exports = { readPost, scopeOf };
