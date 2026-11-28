const { run } = require('./runner');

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
function entriesOf(raw) {
  return (raw.entries || [])
    .filter((e) => e && !/tab$/i.test(e.ie_key || ''))
    .map((e) => ({ id: e.id, url: e.url || e.webpage_url, title: e.title || e.id, duration: e.duration || 0, thumbnail: thumbOf(e) }));
}

function playlistInfo(raw, platform, url) {
  const entries = entriesOf(raw);
  const total = raw.playlist_count || null;
  return {
    kind: 'playlist',
    platform,
    url,
    title: raw.title || 'Playlist',
    channel: raw.channel || raw.uploader || '',
    thumbnail: entries[0]?.thumbnail || '',
    entries,
    total,
    hasMore: entries.length === PAGE && (!total || total > PAGE),
    isChannel: CHANNEL.test(url),
  };
}

async function fetchMore(url, offset) {
  const raw = JSON.parse(await run(pageArgs(url, offset)).promise);
  const entries = entriesOf(raw);
  const total = raw.playlist_count || null;
  return { entries, hasMore: entries.length === PAGE && (!total || total > offset + PAGE) };
}

module.exports = { pageArgs, playlistInfo, fetchMore };
