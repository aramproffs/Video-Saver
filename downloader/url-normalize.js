// Cleans a pasted link before its type is detected: follows TikTok short links (vm./vt.tiktok.com,
// tiktok.com/t/...) to the post, moves mobile hosts to www, turns youtu.be into a watch link and drops
// share and tracking parameters (TikTok's carry the sharer's account IDs).
const { finalUrl } = require('./http');

// The only parameters that change what a link points to.
const KEEP = { youtube: ['v', 'list'], tiktok: ['story_type'] };

// vm.tiktok.com/@user is no short code (TikTok sends it to the home page): it is read as a www link.
const isShort = (u) => (/^(vm|vt)\.tiktok\.com$/.test(u.hostname) && !u.pathname.startsWith('/@')) || (/(^|\.)tiktok\.com$/.test(u.hostname) && /^\/t\//.test(u.pathname));

async function normalizeUrl(link) {
  let u = new URL(link);
  if (isShort(u)) u = new URL(await finalUrl(u.href));
  u.protocol = 'https:';
  u.hash = '';
  const host = u.hostname.toLowerCase();
  let site = null;
  if (host === 'youtu.be') {
    u = new URL(`https://www.youtube.com/watch?v=${u.pathname.split('/')[1] || ''}${u.search.replace(/^\?/, '&')}`);
    site = 'youtube';
  } else if (/(^|\.)youtube\.com$/.test(host)) {
    if (/^(m\.)?youtube\.com$/.test(host)) u.hostname = 'www.youtube.com';
    site = 'youtube';
  } else if (/(^|\.)tiktok\.com$/.test(host)) {
    u.hostname = 'www.tiktok.com'; // yt-dlp only knows www links
    const old = u.pathname.match(/^\/v\/(\d+)\.html$/); // old mobile share page
    if (old) u.pathname = `/@/video/${old[1]}`;
    site = 'tiktok';
  }
  if (site) u.search = new URLSearchParams([...u.searchParams].filter(([k]) => KEEP[site].includes(k))).toString();
  return u.href;
}

// What a normalized link points to, from its address alone. The post itself can still change this:
// a /video/ link may turn out to be a photo post.
function kindOf(url) {
  const u = new URL(url);
  const p = u.pathname;
  if (u.hostname.endsWith('youtube.com')) return /^\/shorts\/[\w-]+/.test(p) ? 'short' : 'other';
  if (!u.hostname.endsWith('tiktok.com')) return 'other';
  if (/^\/(tag|discover|effect|explore|search|foryou|following|friends)(\/|$)/.test(p)) return 'unsupported'; // feeds, not posts
  if (u.searchParams.get('story_type') === '1') return 'story';
  if (/^\/@[^/]*\/photo\/\d+/.test(p)) return 'slideshow';
  if (/^\/music\/[^/]*?\d+\/?$/.test(p)) return 'sound';
  if (/^\/@[^/]+\/playlist\/[^/]*?\d+\/?$/.test(p)) return 'mix';
  if (/^\/@[^/]+\/collection\/[^/]*?\d+\/?$/.test(p)) return 'collection';
  if (/^\/@[^/]+\/?$/.test(p)) return 'profile';
  return 'other';
}

module.exports = { normalizeUrl, kindOf };
