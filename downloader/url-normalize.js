// Cleans a pasted link before its type is detected: follows TikTok short links (vm./vt.tiktok.com,
// tiktok.com/t/...) to the post, moves mobile hosts to www, turns youtu.be into a watch link and drops
// share and tracking parameters (TikTok's carry the sharer's account IDs). Instagram's and Facebook's /share/ links
// are followed to the post. Other sites' links only lose their #fragment; yt-dlp reads them as they are.
const { finalUrl } = require('./http');

// The only parameters that change what a link points to.
const KEEP = { youtube: ['v', 'list', 'search_query', 'sp', 'query'], tiktok: ['story_type'] };
// These two only on the page that needs them: YouTube Music's search words, and whose stream an embedded live player shows.
const KEEP_AT = { '/search': 'q', '/embed/live_stream': 'channel' };

// vm.tiktok.com/@user is no short code (TikTok sends it to the home page): it is read as a www link.
const isShort = (u) => (/^(vm|vt)\.tiktok\.com$/.test(u.hostname) && !u.pathname.startsWith('/@')) || (/(^|\.)tiktok\.com$/.test(u.hostname) && /^\/t\//.test(u.pathname));

// facebook.com/share/p/<code>, instagram.com/share/reel/<code>: codes of their own, which lead to the post. A sign-in
// page in between names it (?next=); without one the link stays as it is.
const isShare = (u) => /(^|\.)(facebook|instagram)\.com$/.test(u.hostname) && u.pathname.startsWith('/share/');
async function sharedPost(u) {
  let to = new URL(await finalUrl(u.href).catch(() => u.href));
  const next = /^\/(accounts\/)?login/.test(to.pathname) && to.searchParams.get('next');
  if (next) to = new URL(next, to);
  return /(^|\.)(facebook|instagram)\.com$/.test(to.hostname) && to.pathname.length > 1 && !/^\/(accounts\/)?login/.test(to.pathname) ? to : u;
}

// A link copied from a page may go through that page's own site first: the address it leads to, else ''.
function inside({ hostname, pathname, searchParams: q }) {
  const to = /(^|\.)youtube\.com$/.test(hostname) && pathname === '/redirect' ? q.get('q')
    : /^lm?\.(facebook|instagram|messenger)\.com$/.test(hostname) ? q.get('u')
    : /^(www\.)?google\.[a-z.]+$/.test(hostname) && pathname === '/url' ? q.get('url') || q.get('q')
    : '';
  return /^https?:\/\/[^/]/i.test(to || '') ? to : '';
}

async function normalizeUrl(link) {
  let u = new URL(link);
  if (inside(u)) return normalizeUrl(inside(u));
  if (isShort(u)) u = new URL(await finalUrl(u.href));
  else if (isShare(u)) u = await sharedPost(u);
  u.hash = '';
  const host = u.hostname.toLowerCase();
  let site = null;
  if (host === 'youtu.be' && /^\/playlist\/?$/.test(u.pathname)) {
    u = new URL(`https://www.youtube.com/playlist${u.search}`);
    site = 'youtube';
  } else if (host === 'youtu.be') {
    u = new URL(`https://www.youtube.com/watch?v=${u.pathname.split('/')[1] || ''}${u.search.replace(/^\?/, '&')}`);
    site = 'youtube';
  } else if (/(^|\.)youtube\.com$/.test(host)) {
    if (/^(m\.)?youtube\.com$/.test(host)) u.hostname = 'www.youtube.com';
    site = 'youtube';
  } else if (/(^|\.)tiktok\.com$/.test(host)) {
    u.hostname = 'www.tiktok.com'; // yt-dlp only knows www links
    const old = u.pathname.match(/^\/(?:v|embed(?:\/v\d+)?|player\/v\d+)\/(\d+)(?:\.html)?\/?$/); // old mobile share page, or a player on another site
    if (old) u.pathname = `/@/video/${old[1]}`;
    site = 'tiktok';
  }
  if (site) {
    u.protocol = 'https:';
    u.search = new URLSearchParams([...u.searchParams].filter(([k]) => KEEP[site].includes(k) || (site === 'youtube' && KEEP_AT[u.pathname.replace(/\/$/, '')] === k))).toString();
  }
  return u.href;
}

const on = (u, site) => u.hostname === site || u.hostname.endsWith(`.${site}`); // not "mytiktok.com"

// Instagram paths that are no profile.
const IG_PAGES = /^(p|tv|reel|reels|share|stories|explore|accounts|direct|about|legal|developer|web|api|challenge|emails|session|privacy|terms|press|lite|directory|topics|locations)$/i;

// Instagram posts (/p/, /tv/; reels go to yt-dlp) and profiles (also their Reels and Tagged tabs); Facebook photos and posts.
function metaKind(u) {
  const p = u.pathname;
  if (on(u, 'instagram.com')) {
    if (/^\/(?!share\/)(?:[\w.]+\/)?(?:p|tv)\/[\w-]+/.test(p)) return 'ig-post';
    return /^\/[\w.]+(\/(reels|tagged))?\/?$/.test(p) && !IG_PAGES.test(p.split('/')[1]) ? 'ig-profile' : 'other';
  }
  if ((/^\/photo(\.php|\/)?$/.test(p) && u.searchParams.has('fbid')) || /^\/[^/]+\/photos\/(?:[^/]+\/)?\d+\/?$/.test(p)) return 'fb-photo';
  if (/^\/[^/]+\/posts\/(?:[^/]+\/)?[^/]+\/?$/.test(p) || /^\/groups\/[^/]+\/(posts|permalink)\/\d+\/?$/.test(p) || (/^\/(permalink|story)\.php$/.test(p) && u.searchParams.has('story_fbid'))) return 'fb-post';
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
