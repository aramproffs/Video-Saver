const { run } = require('./runner');
const { kindOf } = require('./url-normalize');
const { moreMix, backoff } = require('./tiktok-playlist');
const { tiktokTitle } = require('./title');
const { withArtwork } = require('./soundcloud');

const PAGE = 100;
// A channel: its bare link (also the old youtube.com/Name, and YouTube Music's), or its Home (featured) or Videos tab
// (the link copied while on that tab).
const PAGES = 'watch|playlist|shorts|live|embed|clip|v|e|w|results|search|feed|feeds|hashtag|browse|channel|c|user|movies|gaming|premium|music|kids|trending|explore|shared|source|post|redirect|attribution_link|watch_popup|oembed|account|about|upload|signin|logout|t|s';
const CHANNEL = new RegExp(`^https?://(?:www\\.|m\\.|music\\.)?youtube\\.com/(@[^/?#]+|channel/[^/?#]+|c/[^/?#]+|user/[^/?#]+|(?!(?:${PAGES})(?:[/?#]|$))[^/?#@.]+)(?:/(?:featured|videos))?/?(\\?.*)?$`, 'i');
const MUSIC = /^(soundcloud|audiomack|bandcamp|mixcloud)/i; // lists of these sites hold audio only (saved as MP3)
const SOUNDCLOUD = /^soundcloud/i; // lists whose tracks come without names or artwork (soundcloud.js)

// An untitled item (SoundCloud sets list none) is named after its link: ".../world-on-fire-1" is "world on fire 1".
function slugOf(url) {
  try {
    const u = new URL(url);
    const s = /(^|\.)(youtube\.com|tiktok\.com)$/.test(u.hostname) ? '' : decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
    return /[a-z]/i.test(s) ? s.replace(/[-_]+/g, ' ').trim() : '';
  } catch {
    return '';
  }
}

// A channel lists its tabs (Videos, Shorts, Live), or its Home shelves; point it at the Videos tab instead, or at the
// next one when it has no videos (nextTab: a channel with only Shorts or live streams).
const TABS = ['videos', 'shorts', 'streams'];
const tabs = new Map(); // channel link -> the tab it is listed from, when that is not Videos
const normalize = (url) => url.replace(CHANNEL, (_all, channel, query = '') => `https://www.youtube.com/${channel}/${tabs.get(url) || TABS[0]}${query}`);
const NO_TAB = 'This channel does not have that tab. Paste the channel link itself, or a link to one of its playlists.'; // errors.js

// The tab of the link was not there: whether another one can be tried.
function nextTab(url, error) {
  if (error.message !== NO_TAB || !CHANNEL.test(url)) return false;
  const tab = TABS[TABS.indexOf(tabs.get(url) || TABS[0]) + 1];
  if (tab) tabs.set(url, tab);
  else {
    tabs.delete(url);
    error.message = 'This channel has no videos.';
  }
  return !!tab;
}

// One page of a playlist or channel, without opening each video (fast).
const pageArgs = (url, offset) => ['-J', '--flat-playlist', '--playlist-items', `${offset + 1}:${offset + PAGE}`, '--', normalize(url)];

function thumbOf(e) {
  const list = e.thumbnails || [];
  return (list.find((t) => t.width >= 160 && t.width <= 400) || list[0] || {}).url || e.thumbnail || '';
}

// Nested playlists (a channel's "Playlists" tab) are left out: only videos can be downloaded.
const nested = (e) => /tab$/i.test(e.ie_key || '') || e._type === 'playlist';
const GONE = /^\[(Private|Deleted) video\]$/; // what YouTube still lists of a video nobody can watch

// TikTok titles lose their trailing hashtags (title.js). A post with several videos (Instagram, X,
// Facebook) lists the videos themselves, whose own links are the post's or the files': each becomes
// the post's link plus "#item-<n>" (index.js reads and downloads that item of the post).
function entriesOf(raw, tiktok, url, offset = 0) {
  return (raw.entries || [])
    .map((e, i) => [e, i]) // its place in the post, also after an item that is left out
    .filter(([e]) => e && !nested(e) && !GONE.test(e.title || ''))
    .map(([e, i]) => ({
      id: e.id,
      url: /^url/.test(e._type || '') ? e.url || e.webpage_url : `${url}#item-${e.playlist_index || offset + i + 1}`,
      title: (tiktok ? tiktokTitle(e.title) : e.title) || (e.uploader ? `Video by @${e.uploader}` : slugOf(e.url) || e.id),
      duration: e.duration || 0,
      thumbnail: thumbOf(e),
      views: e.view_count || 0, // for the list's order
    }));
}

// A full page, also when some of its items are not listed (entriesOf leaves them out): there may be more.
const full = (raw) => (raw.entries || []).length >= PAGE;

const isTiktok = (url) => /(^|\.)tiktok\.com$/.test(new URL(url).hostname);

// yt-dlp names a TikTok collection "<user>-<name as in the link>": take the readable name from the link.
const collectionTitle = (url) => {
  const name = kindOf(url) === 'collection' && new URL(url).pathname.match(/\/collection\/(.*)-\d+\/?$/)?.[1]; // none in ".../collection/<id>"
  try {
    return name && decodeURIComponent(name);
  } catch {
    return name; // a "%" of its own
  }
};

// A YouTube channel or TikTok profile is named after the account, with its @handle under it
// (yt-dlp calls them "MrBeast - Videos" and "kurozame_").
function accountNames(raw, platform, url) {
  if (platform === 'youtube') return { title: raw.channel || raw.uploader || raw.title, channel: /^@/.test(raw.uploader_id || '') ? raw.uploader_id : '' };
  const handle = new URL(url).pathname.match(/^\/@([^/]+)/)?.[1] || raw.title || '';
  const nickname = (raw.entries || []).find((e) => e?.channel)?.channel;
  return { title: nickname || handle || raw.title, channel: handle ? `@${handle}` : '' };
}

// The picture is the first item's, else the list's own (a SoundCloud set's artwork).
async function playlistInfo(raw, platform, url) {
  const entries = entriesOf(raw, platform === 'tiktok', url);
  const total = raw.playlist_count || null;
  if (!entries.length && platform === 'tiktok') throw new Error('TikTok listed no videos here. The account may be private or empty, or TikTok is limiting requests. Try again in a minute.');
  if (!entries.length && raw.entries?.some((e) => e && nested(e))) throw new Error('This page lists playlists, not videos. Open one of them and paste its link.');
  if (!entries.length) throw new Error('This playlist is empty or private.'); // not an empty list with nothing to pick
  const isChannel = CHANNEL.test(url);
  const account = isChannel || (platform === 'tiktok' && kindOf(url) === 'profile');
  const names = account ? accountNames(raw, platform, url) : { title: collectionTitle(url) || raw.title || 'Playlist', channel: raw.channel || raw.uploader || '' };
  const thumbnail = entries[0]?.thumbnail || thumbOf(raw);
  if (SOUNDCLOUD.test(raw.extractor_key || '')) await withArtwork(entries, thumbOf(raw));
  return {
    kind: 'playlist',
    platform,
    url,
    title: names.title || 'Playlist',
    channel: names.channel,
    thumbnail,
    entries,
    total,
    hasMore: full(raw) && (!total || total > PAGE),
    next: PAGE, // where the next page starts: not the rows listed, when some items were left out
    isChannel,
    audioOnly: MUSIC.test(raw.extractor_key || ''),
  };
}

async function fetchMore(url, offset) {
  const kind = kindOf(url);
  if (kind === 'mix') return moreMix(url, offset);
  const read = async () => JSON.parse(await run(pageArgs(url, offset)).promise);
  // TikTok answers profile and collection lists it is limiting with an empty page, as on the first page.
  const tiktok = kind === 'profile' || kind === 'collection';
  const raw = tiktok ? await backoff(read, (r) => !r.entries?.length) : await read();
  const entries = entriesOf(raw, isTiktok(url), url, offset);
  if (tiktok && !entries.length) throw new Error('TikTok listed no more videos. If there are more, TikTok may be limiting requests: try again in a minute.');
  if (SOUNDCLOUD.test(raw.extractor_key || '')) await withArtwork(entries, thumbOf(raw), offset);
  const total = raw.playlist_count || null;
  return { entries, hasMore: full(raw) && (!total || total > offset + PAGE), next: offset + PAGE };
}

module.exports = { pageArgs, nextTab, playlistInfo, fetchMore };
