// TikTok playlists ("mixes": /@user/playlist/<name>-<id>). yt-dlp has no extractor for them, but
// TikTok's mix API answers without a request signature. Pages of 30 with "Load more".
// Also the retry with backoff for TikTok lists, which TikTok answers with empty pages when it is
// limiting requests.
const http = require('./http');
const { kindOf: errorKind } = require('./errors');
const { tiktokTitle } = require('./title');

const QUERY = { aid: '1988', app_language: 'en', app_name: 'tiktok_web', browser_language: 'en-US', browser_name: 'Mozilla', browser_platform: 'Win32', channel: 'tiktok_web', device_platform: 'web_pc', os: 'windows', region: 'US', language: 'en' };
const LIMITED = 'Too many requests. Wait a minute and try again.';
const cursors = new Map(); // "<mix link> <videos listed so far>" -> where the next page starts

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs read() until it gives a non-empty result: again after 1, 2 and 4 seconds.
// Errors that will not change (private, removed) end it at once.
async function backoff(read, empty) {
  let last = null;
  for (let i = 0; i < 4; i++) {
    if (i) await sleep(1000 * 2 ** (i - 1));
    try {
      last = await read();
      if (!empty(last)) return last;
    } catch (e) {
      if (e.cancelled || errorKind(e.message) === 'permanent') throw e; // canceled: another link was pasted
      last = e;
    }
  }
  if (last instanceof Error) throw last;
  return last;
}

const mixId = (url) => new URL(url).pathname.match(/(\d+)\/?$/)[1];
const call = (path, q) => http.json(`https://www.tiktok.com/api/mix/${path}/?${new URLSearchParams({ ...QUERY, ...q })}`);

function entryOf(it) {
  const user = it.author?.uniqueId || '';
  return {
    id: it.id,
    url: `https://www.tiktok.com/@${user}/${it.imagePost ? 'photo' : 'video'}/${it.id}`,
    title: tiktokTitle(it.desc) || `Video by @${user}`,
    duration: it.video?.duration || 0,
    thumbnail: it.video?.cover || it.imagePost?.cover?.imageURL?.urlList?.[0] || '',
    views: Number(it.stats?.playCount) || 0,
  };
}

// `listed`: how many videos the list showed before this page. The next cursor is kept by the count after
// it, so a list shown again from its first page (the link pasted again) still loads its pages in order.
async function page(url, cursor, listed = 0) {
  const r = await backoff(() => call('item_list', { mixId: mixId(url), count: '30', cursor: String(cursor) }), (x) => !x?.itemList);
  if (!r?.itemList) throw new Error(LIMITED);
  const entries = r.itemList.filter((it) => !it.privateItem).map(entryOf);
  cursors.set(`${url} ${listed + entries.length}`, r.cursor);
  return { entries, hasMore: !!r.hasMore };
}

async function readMix(url) {
  let [detail, first] = await Promise.all([call('detail', { mixId: mixId(url) }).catch(() => null), page(url, 0)]);
  for (let i = 0; i < 5 && !first.entries.length && first.hasMore; i++) first = await moreMix(url, 0); // only private videos so far
  const m = detail?.mixInfo || {};
  if (!first.entries.length) throw new Error('This playlist is empty or private.');
  return { kind: 'playlist', platform: 'tiktok', url, title: m.name || 'TikTok playlist', channel: m.creator?.nickname || '', thumbnail: m.cover || first.entries[0].thumbnail, entries: first.entries, total: m.videoCount || null, hasMore: first.hasMore, isChannel: false };
}

const moreMix = (url, offset) => page(url, cursors.get(`${url} ${offset}`) ?? 0, offset);

module.exports = { readMix, moreMix, backoff };
