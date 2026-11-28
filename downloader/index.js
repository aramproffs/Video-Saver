const fs = require('fs');
const path = require('path');
const { run } = require('./runner');
const platforms = require('./platforms');
const { sanitize, unique } = require('./filename');
const { extraArgs } = require('./options');
const { listSubtitles, removeEmbeddedLeftovers } = require('./subtitles');
const { pageArgs, playlistInfo, fetchMore } = require('./playlist');
const { applySpeed } = require('./speed');
const { estimateSizes } = require('./sizes');

// The quality tag keeps HD and Normal (or 1080p and 720p) copies from overwriting each other.
const output = (tag) => `%(title).150B [%(id)s] ${tag}.%(ext)s`;
const H265 = /^(hevc|h265|hvc1|hev1|bytevc1)/i;
const PROGRESS = 'download:P|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s';

// Per-URL facts from the last info fetch, needed to build the download command.
const cache = new Map();

// `hold.cancel` is set so a caller can stop the fetch midway.
// One call tells a single video from a playlist or channel (whose first page comes back flat).
async function fetchInfo(url, hold = {}) {
  const job = run(pageArgs(url, 0));
  hold.cancel = job.cancel;
  const raw = JSON.parse(await job.promise);
  const key = platforms.keyOf(raw);
  if (!key) throw new Error('Only YouTube and TikTok links are supported.');
  if (raw._type === 'playlist') return playlistInfo(raw, key, url);
  if (raw._type && raw._type !== 'video') throw new Error('This link does not point to a video.');
  if (raw.is_live) throw new Error('Live streams cannot be downloaded.');
  raw.formats ??= [];
  if (!raw.formats.some((f) => f.vcodec !== 'none')) throw new Error('This post has no video.');

  const p = platforms[key];
  const vertical = (raw.height || 0) > (raw.width || 0);
  const qualities = p.qualities(raw, vertical);
  cache.set(url, { id: raw.id, key, vertical, title: raw.title, thumbnail: raw.thumbnail, duration: raw.duration || 0, qualities });
  return {
    kind: 'video',
    id: raw.id,
    platform: key,
    title: raw.title,
    channel: raw.channel || raw.uploader || raw.creator || '',
    duration: raw.duration || 0,
    thumbnail: raw.thumbnail || '',
    qualities,
    sizes: estimateSizes(raw, key, qualities, vertical),
    subtitles: listSubtitles(raw),
  };
}

function stageOf(part, parts, percent) {
  if (percent >= 1 && part >= parts - 1) return 'Finishing';
  if (parts < 2) return 'Downloading';
  return part === 0 ? 'Downloading video' : 'Downloading audio';
}

// Removes partial files left by a canceled download. `marker` is part of the file name.
function cleanup(dir, marker) {
  try {
    for (const name of fs.readdirSync(dir)) {
      if (name.includes(marker) && /\.(part|ytdl)$|\.part-Frag\d+|\.f\d+\.\w+$|\.temp\.\w+$/.test(name)) fs.rmSync(path.join(dir, name), { force: true });
    }
  } catch {}
}

// Skip MP3 sources (TikTok's sound track): yt-dlp would keep them as is instead of encoding at 192 kbps.
const MP3_ARGS = ['-f', 'ba[acodec!=mp3]/b', '-x', '--audio-format', 'mp3', '--audio-quality', '192K'];

// opts: { quality, name, format: 'mp4' | 'mp3' } where an empty name keeps the original title.
function download(url, opts, dir, onProgress) {
  const v = cache.get(url);
  if (!v) throw new Error('Video info is missing. Paste the link again.');
  const p = platforms[v.key];
  // A playlist item may lack the chosen resolution; the capped selector then takes the next best below.
  const q = v.qualities.find((x) => x.id === opts.quality) || (/^\d+$/.test(opts.quality) ? { id: opts.quality, label: `${opts.quality}p` } : v.qualities[0]);
  const mp3 = opts.format === 'mp3';
  const custom = sanitize(opts.name || '');
  const base = custom && unique(dir, custom, mp3 ? 'mp3' : 'mp4');
  // A clip gets its range in the original name so it never collides with the full video.
  const clipTag = opts.clip ? ` clip ${opts.clip.start}-${opts.clip.end}s` : '';
  const outTemplate = base ? `${base.replace(/%/g, '%%')}.%(ext)s` : output((mp3 ? 'MP3' : p.fileTag(q, v)) + clipTag);
  const formatArgs = mp3 ? MP3_ARGS : [...p.args, '-f', p.selector(q, v)];
  // Optional own name for the saved thumbnail (same rules as file names: sanitized, " (1)" if taken).
  const thumbBase = opts.thumbnail && sanitize(opts.thumbName || '');
  const thumbArgs = thumbBase ? ['-o', `thumbnail:${unique(dir, thumbBase, 'jpg').replace(/%/g, '%%')}.%(ext)s`] : [];
  const marker = base || `[${v.id}]`; // part of every file this download writes, for cleanup
  let parts = 1, part = 0, last = 0, size = null, file = null, pausing = false;

  const job = run(
    [
      ...formatArgs,
      ...extraArgs(opts),
      '-P', dir,
      '-o', outTemplate,
      ...thumbArgs,
      '--no-mtime', '--newline', '--progress',
      '--progress-template', PROGRESS,
      '--print', 'before_dl:F|%(format_id)s|%(width)s|%(height)s|%(vcodec)s',
      '--print', 'after_move:D|%(filepath)s',
      '--', url,
    ],
    (line) => {
      const [tag, ...f] = line.split('|');
      if (tag === 'F') {
        parts = f[0].split('+').length;
        size = { width: +f[1] || 0, height: +f[2] || 0, vcodec: f[3] || '' };
      } else if (tag === 'D') {
        file = f.join('|');
      } else if (tag === 'P') {
        const [done, total, estimate, speed, eta] = f.map(Number);
        if (done < last) part++; // byte count restarts when the audio stream begins
        last = done;
        const percent = Math.min(1, done / (total || estimate) || 0);
        onProgress({ percent, speed: speed || 0, eta: Number.isFinite(eta) ? eta : null, stage: stageOf(part, parts, percent) });
      }
    }
  );

  const speed = Number(opts.speed) || 1;
  let speedJob = null;

  const promise = job.promise
    .then(async () => {
      if (!file) throw new Error('The download finished but the file was not found.');
      if (opts.subs?.mode === 'embed') removeEmbeddedLeftovers(file);
      if (speed !== 1) {
        const seconds = opts.clip ? opts.clip.end - opts.clip.start : v.duration;
        speedJob = applySpeed(file, speed, seconds, (percent) => onProgress({ percent, stage: 'Changing speed' }));
        await speedJob.promise;
      }
      const actual = size ? (v.vertical ? size.width : size.height) : 0;
      const clip = !!opts.clip;
      const tag = speed !== 1 ? ` ${speed}x` : '';
      if (mp3) return { file, title: v.title, platform: p.name, format: 'mp3', quality: `MP3${tag}`, note: '', clip };
      const r = { ...p.result(q, actual), clip };
      r.quality += tag;
      // Re-timed files are re-encoded as H.264, so the warning only applies at normal speed.
      if (speed === 1 && H265.test(size?.vcodec)) r.note = [r.note, 'This file uses H.265, which some players cannot open. VLC plays it.'].filter(Boolean).join(' ');
      return { file, title: v.title, platform: p.name, format: 'mp4', ...r };
    })
    .catch((e) => {
      if (pausing) throw Object.assign(new Error('Paused'), { paused: true });
      if (e.cancelled) {
        cleanup(dir, marker);
        if (speedJob && file) fs.rmSync(file, { force: true }); // canceled while changing speed: nothing is kept
      }
      throw e;
    });
  // Pause stops yt-dlp but keeps the .part files, so running the same download again continues them.
  const pause = () => {
    pausing = true;
    job.cancel();
  };
  const cancel = () => {
    job.cancel();
    speedJob?.cancel();
  };
  return { promise, cancel, pause, marker };
}

const infoOf = (url) => cache.get(url);

module.exports = { fetchInfo, fetchMore, download, cleanup, infoOf };
