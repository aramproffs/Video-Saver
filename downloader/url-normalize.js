// Cleans a pasted link before its type is detected: follows TikTok short links (vm./vt.tiktok.com,
// tiktok.com/t/...) to the post, moves mobile hosts to www, turns youtu.be into a watch link and drops
// share and tracking parameters (TikTok's carry the sharer's account IDs). Other sites' links only lose
// their #fragment; yt-dlp reads them as they are.
const { finalUrl } = require('./http');

// The only parameters that change what a link points to.
const KEEP = { youtube: ['v', 'list'], tiktok: ['story_type'] };

// vm.tiktok.com/@user is no short code (TikTok sends it to the home page): it is read as a www link.
const isShort = (u) => (/^(vm|vt)\.tiktok\.com$/.test(u.hostname) && !u.pathname.startsWith('/@')) || (/(^|\.)tiktok\.com$/.test(u.hostname) && /^\/t\//.test(u.pathname));

async function normalizeUrl(link) {
  let u = new URL(link);
  if (isShort(u)) u = new URL(await finalUrl(u.href));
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
  if (site) {
    u.protocol = 'https:';
    u.search = new URLSearchParams([...u.searchParams].filter(([k]) => KEEP[site].includes(k))).toString();
  }
  return u.href;
}

const on = (u, site) => u.hostname === site || u.hostname.endsWith(`.${site}`); // not "mytiktok.com"

// Instagram paths that are no profile.
const IG_PAGES = /^(p|tv|reel|reels|stories|explore|accounts|direct|about|legal|developer|web|api|challenge|emails|session|privacy|terms|press|lite|directory|topics|locations)$/i;

// Instagram posts (/p/, /tv/; reels go to yt-dlp) and profiles; Facebook photos and posts.
function metaKind(u) {
  const p = u.pathname;
  if (on(u, 'instagram.com')) {
    if (/^\/(?:[\w.]+\/)?(?:p|tv)\/[\w-]+/.test(p)) return 'ig-post';
    return /^\/[\w.]+\/?$/.test(p) && !IG_PAGES.test(p.split('/')[1]) ? 'ig-profile' : 'other';
  }
  if ((/^\/photo(\.php|\/)?$/.test(p) && u.searchParams.has('fbid')) || /^\/[^/]+\/photos\/(?:[^/]+\/)?\d+\/?$/.test(p)) return 'fb-photo';
  if (/^\/[^/]+\/posts\/[^/]+\/?$/.test(p) || /^\/groups\/[^/]+\/(posts|permalink)\/\d+\/?$/.test(p) || (/^\/(permalink|story)\.php$/.test(p) && u.searchParams.has('story_fbid'))) return 'fb-post';
  return 'other';
}

// What a normalized link points to, from its address alone. The post itself can still change this:
// a /video/ link may turn out to be a photo post, an Instagram or Facebook post a video.
function kindOf(url) {
  const u = new URL(url);
  const p = u.pathname;
  if (on(u, 'youtube.com')) return /^\/shorts\/[\w-]+/.test(p) ? 'short' : 'other';
  if (on(u, 'instagram.com') || on(u, 'facebook.com')) return metaKind(u);
  if (!on(u, 'tiktok.com')) return 'other';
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
