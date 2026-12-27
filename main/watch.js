// "Watch it before you download" (renderer/components/player.js): the loaded video's own small file on its site
// (downloader/watch.js), or a picked file of this device, for the page as vs-watch://v/<link>/video (or /sound), then /<language> for one other than the original. The site's
// headers and cookies, which a page cannot send, are added here. Nothing is kept.
const { protocol } = require('electron');
const path = require('path');
const downloader = require('../downloader');
const { serve } = require('./media');

const TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/webm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac' };

async function answer(req) {
  const [, link, part, lang] = new URL(req.url).pathname.split('/');
  const v = await downloader.fresh(decodeURIComponent(link)).catch(() => null);
  if (v?.kind === 'file') return part === 'video' ? serve(v.file, TYPES[path.extname(v.file).toLowerCase()] || 'video/mp4', req) : new Response(null, { status: 404 });
  const dubbed = v?.watch?.spoken?.[lang];
  const own = dubbed?.video ? dubbed : v?.watch;
  const source = part === 'sound' ? own?.sound : own?.video;
  if (!source) return new Response(null, { status: 404 });
  try {
    const got = await fetch(source.url, { headers: { ...source.headers, range: req.headers.get('range') || 'bytes=0-' }, signal: req.signal });
    const headers = { 'content-type': source.type || got.headers.get('content-type') || 'video/mp4', 'accept-ranges': 'bytes' };
    for (const k of ['content-length', 'content-range']) if (got.headers.get(k)) headers[k] = got.headers.get(k);
    return new Response(got.body, { status: got.status, headers });
  } catch {
    return new Response(null, { status: 502 });
  }
}

const register = () => protocol.handle('vs-watch', answer);

module.exports = { register };
