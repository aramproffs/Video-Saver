const { run } = require('./runner');
const { kindOf } = require('./url-normalize');
const { moreMix, backoff } = require('./tiktok-playlist');
const { tiktokTitle } = require('./title');

const PAGE = 100;
const CHANNEL = /^https?:\/\/(www\.|m\.)?youtube\.com\/(@[^/?#]+|channel\/[^/?#]+|c\/[^/?#]+|user\/[^/?#]+)\/?(\?.*)?$/i;

// A bare channel link lists its tabs (Videos, Shorts, Live); point it at the Videos tab instead.
const normalize = (url) => (CHANNEL.test(url) ? url.replace(/\/?(\?.*)?$/, '/videos$1') : url);

// One page of a playlist or channel, without opening each video (fast).
const pageArgs = (url, offset) => ['-J', '--flat-playlist', '--playlist-items', `${offset + 1}:${offset + PAGE}`, '--', normalize(url)];

function thumbOf(e) {
  const list = e.thumbnails || [];
  return (list.find((t) => t.width >= 160 && t.width <= 400) || list[0] || {}).url || e.thumbnail || '';
}

// Nested playlists (a channel's "Playlists" tab) are left out: only videos can be downloaded.
// TikTok titles lose their trailing hashtags (title.js).
function entriesOf(raw, tiktok) {
  return (raw.entries || [])
    .filter((e) => e && !/tab$/i.test(e.ie_key || ''))
    .map((e) => ({ id: e.id, url: e.url || e.webpage_url, title: (tiktok ? tiktokTitle(e.title) : e.title) || (e.uploader ? `Video by @${e.uploader}` : e.id), duration: e.duration || 0, thumbnail: thumbOf(e) }));
}

const isTiktok = (url) => /(^|\.)tiktok\.com$/.test(new URL(url).hostname);

// yt-dlp names a TikTok collection "<user>-<name as in the link>": take the readable name from the link.
const collectionTitle = (url) => kindOf(url) === 'collection' && decodeURIComponent(new URL(url).pathname.match(/\/collection\/(.*)-\d+\/?$/)[1]);

// A YouTube channel or TikTok profile is named after the account, with its @handle under it
// (yt-dlp calls them "MrBeast - Videos" and "kurozame_").
function accountNames(raw, platform, url) {
  if (platform === 'youtube') return { title: raw.channel || raw.uploader || raw.title, channel: /^@/.test(raw.uploader_id || '') ? raw.uploader_id : '' };
  const handle = new URL(url).pathname.match(/^\/@([^/]+)/)?.[1] || raw.title || '';
  const nickname = (raw.entries || []).find((e) => e?.channel)?.channel;
  return { title: nickname || handle || raw.title, channel: handle ? `@${handle}` : '' };
}

function playlistInfo(raw, platform, url) {
  const entries = entriesOf(raw, platform === 'tiktok');
  const total = raw.playlist_count || null;
  if (!entries.length && platform === 'tiktok') throw new Error('TikTok listed no videos here. The account may be private or empty, or TikTok is limiting requests. Try again in a minute.');
  const isChannel = CHANNEL.test(url);
  const account = isChannel || (platform === 'tiktok' && kindOf(url) === 'profile');
  const names = account ? accountNames(raw, platform, url) : { title: collectionTitle(url) || raw.title || 'Playlist', channel: raw.channel || raw.uploader || '' };
  return {
    kind: 'playlist',
    platform,
    url,
    title: names.title || 'Playlist',
    channel: names.channel,
    thumbnail: entries[0]?.thumbnail || '',
    entries,
    total,
    hasMore: entries.length === PAGE && (!total || total > PAGE),
    isChannel,
  };
}

async function fetchMore(url, offset) {
  const kind = kindOf(url);
  if (kind === 'mix') return moreMix(url);
  const read = async () => JSON.parse(await run(pageArgs(url, offset)).promise);
  // TikTok answers profile and collection lists it is limiting with an empty page, as on the first page.
  const tiktok = kind === 'profile' || kind === 'collection';
  const raw = tiktok ? await backoff(read, (r) => !r.entries?.length) : await read();
  const entries = entriesOf(raw, isTiktok(url));
  if (tiktok && !entries.length) throw new Error('TikTok listed no more videos. If there are more, TikTok may be limiting requests: try again in a minute.');
  const total = raw.playlist_count || null;
  return { entries, hasMore: entries.length === PAGE && (!total || total > offset + PAGE) };
}

module.exports = { pageArgs, playlistInfo, fetchMore };
