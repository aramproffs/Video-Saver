// Names and pictures for a pasted list of links (renderer/components/own-list.js), quickly and without yt-dlp: YouTube and
// TikTok describe a video on their public oEmbed pages. Any other link keeps its address until it is downloaded.
const http = require('./http');
const { normalizeUrl } = require('./url-normalize');
const { tiktokTitle } = require('./title');

const SITES = [
  [/(^|\.)youtube\.com$|^youtu\.be$/i, 'https://www.youtube.com/oembed?format=json&url=', /(?:[?&]v=|youtu\.be\/|\/(?:shorts|live|embed)\/)([\w-]{11})/],
  [/(^|\.)tiktok\.com$/i, 'https://www.tiktok.com/oembed?url=', /\/(?:video|photo)\/(\d+)/],
];

// { id: the video's (history-store.js finds earlier downloads by it), title, thumbnail }, each '' when not known.
async function describe(url) {
  const link = await normalizeUrl(url).catch(() => url);
  const site = SITES.find(([host]) => host.test(new URL(link).hostname));
  if (!site) return { id: '', title: '', thumbnail: '' };
  const r = await http.json(site[1] + encodeURIComponent(link), {}).catch(() => null);
  const own = site === SITES[1] ? tiktokTitle(r?.title) || (r?.author_unique_id ? `Video by @${r.author_unique_id}` : '') : ''; // as index.js names it
  return { id: link.match(site[2])?.[1] || '', title: own || r?.title || '', thumbnail: /^https:/.test(r?.thumbnail_url || '') ? r.thumbnail_url : '' };
}

module.exports = { describe };
