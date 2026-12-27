// "Join into one video" (several rows of Recent downloads): videos on this device one after another in one MP4. Each is
// fitted into the first one's size (with black at the sides it does not fill), pictures a second and stereo sound, and
// encoded as Sharpened is (nearly lossless): copied, videos of different apps and phones often stop or lose their sound
// where they meet. One without sound is silent for its part.
const fs = require('fs');
const path = require('path');
const { runFfmpeg, probe } = require('./ffmpeg');
const { sanitize, unique, keepsName } = require('./filename');
const { SHARPENED, SQUARE } = require('./speed-args');

const GONE = 'A file to join was moved or deleted.';
const FAILED = 'These files could not be joined.';

// files: their paths, in their order; written to target (base: its name, for the temp file). The promise resolves with
// { seconds, short: the shorter side }.
function joinPaths(files, { dir, base, target, onProgress }) {
  const { parse } = require('./local-file');
  let step = null, stopped = false;
  const canceled = () => Object.assign(new Error('Download canceled.'), { cancelled: true });
  const promise = (async () => {
    const read = await Promise.all(files.map(async (f) => parse(await probe(f))));
    if (stopped) throw canceled();
    if (read.some((p) => !p.vcodec)) throw new Error(GONE);
    const even = (n) => Math.max(2, Math.floor(n / 2) * 2);
    const [w, h] = [even(read[0].width * read[0].sar), even(read[0].height)];
    const fps = Math.min(60, read[0].fps || 30);
    const graph = read.flatMap((p, i) => [
      `[${i}:V:0]${SQUARE},scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[v${i}]`,
      p.acodec ? `[${i}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=duration=${p.duration || 1}[a${i}]`,
    ]);
    graph.push(`${read.map((_p, i) => `[v${i}][a${i}]`).join('')}concat=n=${read.length}:v=1:a=1[v][a]`);
    const seconds = read.reduce((n, p) => n + p.duration, 0);
    step = runFfmpeg([...files.flatMap((f) => ['-i', f]), '-filter_complex', graph.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', ...SHARPENED.sharpen, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'], {
      tmp: path.join(dir, `${base}.file-tmp.mp4`), file: target, seconds, onProgress, error: FAILED,
    });
    await step.promise;
    return { seconds, short: Math.min(w, h) };
  })().catch((e) => {
    throw stopped ? canceled() : e;
  });
  return { promise, cancel: () => ((stopped = true), step?.cancel()) };
}

// v: the first file (local-file.js); opts.join: the file: links of all of them, in their order.
function joinFiles(v, opts, dir, onProgress) {
  const { pathOf } = require('./local-file');
  const base = keepsName(dir, opts, 'mp4') ? opts.base : unique(dir, sanitize(opts.name || '') || sanitize(v.title) || 'Joined', 'mp4');
  const target = path.join(dir, `${base}.mp4`);
  let pausing = false;
  onProgress({ percent: 0, stage: 'Joining' });
  const { promise, cancel } = joinPaths(opts.join.map(pathOf), { dir, base, target, onProgress: (percent) => onProgress({ percent, stage: 'Joining' }) });
  return {
    promise: promise.then(({ seconds, short }) => {
      onProgress({ percent: 1, stage: 'Finishing' });
      return { file: target, title: base, platform: v.site, format: 'mp4', quality: `${short}p`, note: '', clip: false, length: seconds };
    }, (e) => {
      throw pausing ? Object.assign(new Error('Paused'), { paused: true }) : e;
    }),
    cancel, pause: () => ((pausing = true), cancel()), marker: base,
  };
}

module.exports = { joinFiles, joinPaths };
