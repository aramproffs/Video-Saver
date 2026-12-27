import * as playlist from './playlist-list.js';

// A list made here, in the form like a playlist: more links than there are link bars, or several files of this device. The
// rows show at once by their link or file name; names, pictures and lengths follow, a few at a time.
const PICTURE = /\.(jpe?g|png|webp|bmp|tiff?|avif)$/i;
const SOUND = /\.(mp3|m4a|m4b|aac|wav|aiff?|ogg|opus|flac|wma|mka)$/i;
const TIKTOK = /^https?:\/\/([\w-]+\.)*tiktok\.com\//i;
const MAY_BE_PHOTOS = /^https?:\/\/([\w-]+\.)*(tiktok|instagram|facebook)\.com\//i;
export const isTiktok = (url) => TIKTOK.test(url);
const short = (url) => url.replace(/^https?:\/\/(www\.)?/i, '');

export function linksInfo(urls, siteOf) {
  const sites = [...new Set(urls.map(siteOf))];
  const tiktoks = urls.filter(isTiktok).length;
  return {
    kind: 'playlist', own: 'links', title: `${urls.length} links`, channel: sites.length > 3 ? `${sites.slice(0, 3).join(', ')} and others` : sites.join(', '), thumbnail: '',
    platform: tiktoks === urls.length ? 'tiktok' : 'other', qualitySet: tiktoks === urls.length ? 'tiktokList' : 'other', mixed: tiktoks > 0 && tiktoks < urls.length,
    photos: false, mayHavePhotos: urls.some((u) => MAY_BE_PHOTOS.test(u)),
    entries: urls.map((url) => ({ id: url, url, title: short(url), duration: 0, thumbnail: '' })), total: urls.length, hasMore: false,
  };
}

// files: [{ url, name }].
export function filesInfo(files) {
  const kinds = new Set(files.map((f) => (PICTURE.test(f.name) ? 'image' : SOUND.test(f.name) ? 'audio' : 'video')));
  const media = kinds.size === 1 ? [...kinds][0] : 'video';
  return {
    kind: 'playlist', own: 'files', title: `${files.length} files`, channel: 'On this device', thumbnail: '', platform: 'file', qualitySet: 'file', noun: 'file',
    media, audioOnly: media === 'audio',
    entries: files.map((f) => ({ id: f.url, url: f.url, title: f.name.replace(/\.[^.]+$/, ''), duration: 0, thumbnail: '' })), total: files.length, hasMore: false,
  };
}

// Reads the rows, three at a time, while the list is shown (alive()). onRow(info, i): each as it comes in.
export async function fill(info, { alive, onRow }) {
  const todo = info.entries.map((e, i) => [e, i]);
  const next = async () => {
    for (let job; alive() && (job = todo.shift()); ) {
      const [entry, i] = job;
      const r = await window.api.rowInfo(entry.url).catch(() => null);
      if (!alive()) return;
      if (r?.ok) playlist.setRow(i, r), onRow(r, i);
    }
  };
  await Promise.all([next(), next(), next()]);
}
