const { app, protocol } = require('electron');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const store = require('./history-store');
const lock = require('./history-lock');
const { subtitlesOf } = require('./rename-file');
const { probe, runFfmpeg } = require('../downloader/ffmpeg');
const { cuesOf } = require('../downloader/cues');

// "Play here" (renderer/components/player.js): the page gets the files of a download in the history, and only those, as
// vs-media://h/<its id>/<number>: one file, or a slideshow folder's images and videos in their order. Nothing while the
// history is locked. (The scheme is made known in sound.js: Electron takes them in one call.)
const TYPES = { '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif' };
const typeOf = (file) => TYPES[path.extname(file).toLowerCase()];

function filesOf(id) {
  const h = lock.isLocked() ? null : store.find(id);
  if (h?.status !== 'done' || !h.file) return [];
  try {
    if (!fs.statSync(h.file).isDirectory()) return typeOf(h.file) ? [h.file] : [];
    return fs.readdirSync(h.file).filter(typeOf).sort().map((n) => path.join(h.file, n));
  } catch {
    return [];
  }
}

async function answer(req) {
  const [, id, n] = new URL(req.url).pathname.split('/');
  const file = filesOf(id)[Number(n) || 0];
  return serve(file, file && typeOf(file), req);
}

// The whole file, or the part a player asks for when it jumps in it.
async function serve(file, type, req) {
  const size = file ? await fs.promises.stat(file).then((s) => s.size, () => 0) : 0;
  if (!size) return new Response(null, { status: 404 });
  const headers = { 'content-type': type, 'accept-ranges': 'bytes' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  let start = 0;
  let end = size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) [start, end] = [Number(range[1]), Math.min(end, range[2] ? Number(range[2]) : end)];
    else start = Math.max(0, size - Number(range[2])); // "-500": its last 500 bytes
    if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    headers['content-range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['content-length'] = String(end - start + 1);
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => {}); // gone meanwhile, or the player stopped reading
  return new Response(Readable.toWeb(stream), { status: headers['content-range'] ? 206 : 200, headers });
}

// The subtitles saved with a video, for the player: [{ code, cues: [{ start, end, text }] }]. Those next to it, and those
// embedded in it, which ffmpeg writes out for a moment.
let count = 0;
async function subtitles(id) {
  const [file] = filesOf(id);
  if (!file || !/\.mp4$/i.test(file)) return [];
  const base = path.basename(file, path.extname(file));
  const found = [];
  for (const srt of subtitlesOf(file)) found.push({ code: path.basename(srt).slice(base.length + 1, -4), cues: cuesOf(await fs.promises.readFile(srt, 'utf8').catch(() => '')) });
  const embedded = [...(await probe(file)).matchAll(/^\s*Stream #0:\d+(?:\[\w+\])?(?:\((\w+)\))?: Subtitle: (?:mov_text|subrip)/gm)].slice(0, 8);
  for (const [i, [, code = '']] of embedded.entries()) {
    const out = path.join(app.getPath('temp'), `media-saver-subs-${process.pid}-${++count}.srt`);
    await runFfmpeg(['-i', file, '-map', `0:s:${i}`], { tmp: `${out}.tmp.srt`, file: out, seconds: 0, error: '' }).promise.catch(() => {});
    found.push({ code: code === 'und' ? '' : code, cues: cuesOf(await fs.promises.readFile(out, 'utf8').catch(() => '')) });
    await fs.promises.rm(out, { force: true }).catch(() => {});
  }
  return found.filter((s) => s.cues.length);
}

// Call after app ready.
const register = () => protocol.handle('vs-media', answer);

module.exports = { register, serve, subtitles, names: (id) => filesOf(id).map((f) => path.basename(f)) };
