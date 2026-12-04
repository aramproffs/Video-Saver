// TikTok sound pages (/music/...). yt-dlp's sound extractor is broken ("No working app info is
// available") and TikTok's sound API needs a request signature, so: the sound's embed page lists its 10
// most popular videos (and the total count), and the page data of one of those videos has the sound's
// file, title and artist. The download itself is the slideshow MP3 path (tiktok-slideshow.js).
const http = require('./http');
const { readPost } = require('./tiktok-page');
const { tiktokTitle } = require('./title');

const STATE = /<script[^>]+id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/;

async function readSound(url) {
  const id = new URL(url).pathname.match(/(\d+)\/?$/)[1];
  const html = await http.text(`https://www.tiktok.com/embed/music/${id}`);
  let data = null;
  try {
    data = Object.values(JSON.parse(html.match(STATE)[1]).source.data).find((d) => d.videoList);
  } catch {}
  const videos = (data?.videoList || []).filter((v) => v.id && !v.privateItem);
  if (!data?.embedInfo) throw new Error('TikTok did not send this sound. Try again in a minute.');
  let music = null;
  for (const v of videos.slice(0, 3)) {
    const item = await readPost(`https://www.tiktok.com/@${v.authorUniqueId}/video/${v.id}`).catch(() => null);
    if (String(item?.music?.id) === id && item.music.playUrl) {
      music = item.music;
      break;
    }
  }
  if (!music && !videos.length) throw new Error('TikTok lists no videos using this sound, so it cannot be downloaded.');
  const artist = music?.authorName || data.embedInfo.artist || '';
  // Countless sounds are just "original sound": named "original sound - <artist>" as TikTok shows them,
  // so the file (and its MP3 title tag) says whose it is.
  const plain = music?.title || `TikTok sound ${id}`;
  const title = /^original sound$/i.test(plain.trim()) && artist ? `${plain.trim()} - ${artist}` : plain;
  return {
    id,
    title,
    artist,
    cover: music?.coverLarge || data.embedInfo.coverUrl || '',
    sound: music && { url: music.playUrl, title, artist: music.authorName || '', duration: music.duration || 0 },
    total: data.embedInfo.videoCount || videos.length,
    entries: videos.map((v) => ({ id: v.id, url: `https://www.tiktok.com/@${v.authorUniqueId}/video/${v.id}`, title: tiktokTitle(v.desc) || `Video by @${v.authorUniqueId}`, duration: 0, thumbnail: v.coverUrl || '' })),
  };
}

module.exports = { readSound };
