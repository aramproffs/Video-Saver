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
const { normalizeUrl, kindOf } = require('./url-normalize');
const { readSlideshow, downloadSlideshow } = require('./tiktok-slideshow');
const { readSound } = require('./tiktok-sound');
const { readMix, backoff } = require('./tiktok-playlist');
const { youtubeImages, tiktokImages, downloadChannelImage } = require('./channel-images');
const { kindOf: errorKind } = require('./errors');
const { tiktokTitle } = require('./title');
const cookies = require('./cookies');

const H265 = /^(hevc|h265|hvc1|hev1|bytevc1)/i;
const PROGRESS = 'download:P|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s';

// Per-URL facts from the last info fetch, needed to build the download command.
const cache = new Map();

// Fetched info per URL for this session: pasting the same link again shows it at once.
const infos = new Map();

// `hold.cancel` is set so a caller can stop the fetch midway.
// One call tells a single video from a playlist or channel (whose first page comes back flat).
// The info carries the cleaned link (`url`), which downloads and history then use.
async function fetchInfo(url, hold = {}) {
  if (!infos.has(url)) {
    const target = await normalizeUrl(url);
    infos.set(url, await readInfo(target, hold));
    if (cache.has(target)) cache.set(url, cache.get(target)); // history entries saved before keep their link
  }
  return structuredClone(infos.get(url)); // a copy: the page may change what it gets (Android shares objects)
}

// TikTok photo posts and photo stories (tiktok-slideshow.js): slide count and first slide for the preview.
async function slideshowInfo(url, kind) {
  const s = await readSlideshow(url);
  s.story = kind === 'story';
  s.title ||= s.story ? `Story by ${s.channel}` : s.user ? `Photos by @${s.user}` : `TikTok post ${s.id}`;
  const thumbnail = s.images[0][0];
  cache.set(url, { kind: 'slideshow', id: s.id, key: 'tiktok', title: s.title, thumbnail, slides: s });
  const sound = s.sound ? [s.sound.title, s.sound.artist].filter(Boolean).join(' - ') : '';
  const images = s.images.map((mirrors) => mirrors[0]); // for picking slides
  return { kind: 'slideshow', url, id: s.id, platform: 'tiktok', title: s.title, channel: s.channel, duration: s.sound?.duration || 0, thumbnail, slides: s.images.length, images, story: s.story, sound };
}

// TikTok sound pages (tiktok-sound.js): the sound as MP3, or its most popular videos as a playlist.
async function soundInfo(url) {
  const s = await readSound(url);
  cache.set(url, { kind: 'sound', id: s.id, key: 'tiktok', title: s.title, thumbnail: s.cover, slides: { id: s.id, title: s.title, images: [], sound: s.sound } });
  const videos = { kind: 'playlist', platform: 'tiktok', url, title: s.title, channel: s.artist, thumbnail: s.cover, entries: s.entries, total: s.entries.length, hasMore: false, isChannel: false };
  return { kind: 'sound', url, id: s.id, platform: 'tiktok', title: s.title, channel: s.artist, duration: s.sound?.duration || 0, thumbnail: s.cover, hasSound: !!s.sound, total: s.total, videos };
}

// YouTube channels and TikTok profiles: their profile picture and banner can be downloaded from the list,
// and the preview shows the account's name and picture (`avatar`).
function withChannelImages(info, images) {
  if (!images) return info;
  images.platform = platforms[info.platform].name;
  cache.set(info.url, { kind: 'channel', id: images.id, key: info.platform, title: images.name, thumbnail: images.avatar, images });
  const account = info.isChannel || info.platform === 'tiktok'; // TikTok reads images for profiles only
  return { ...info, ...(account && { title: images.name || info.title, avatar: images.avatar || '' }), images: { avatar: images.avatar, banner: images.banner } };
}

// TikTok: hashtags dropped from the end; a post without words ("TikTok video #<id>" from yt-dlp) is
// named after its account, like the untitled videos in lists.
function titleOf(raw, key, kind) {
  if (key !== 'tiktok') return raw.title;
  const own = /^TikTok video #\d+$/.test(raw.title || '') ? '' : tiktokTitle(raw.title);
  if (own) return own;
  if (kind === 'story') return `Story by ${raw.channel || raw.uploader || 'TikTok'}`;
  return raw.uploader ? `Video by @${raw.uploader}` : raw.title || `TikTok video ${raw.id}`;
}

const STORY_SIGN_IN = 'This story could not be loaded. If it is private, add cookies in Settings. It may also have expired (stories last 24 hours).';
const STORY_GONE = 'This story could not be loaded with your cookies. It may have expired (stories last 24 hours), or the sign-in is out of date: import cookies again in Settings.';

// TikTok may show a story only to a signed-in account, so a story that fails points to the cookies.
async function readInfo(url, hold) {
  try {
    return await readLink(url, hold);
  } catch (e) {
    if (kindOf(url) !== 'story' || e.cancelled || errorKind(e.message) === 'network') throw e;
    throw new Error(cookies.exists() ? STORY_GONE : STORY_SIGN_IN);
  }
}

async function readLink(url, hold) {
  const kind = kindOf(url);
  if (kind === 'unsupported') throw new Error('This link is not a supported video. Paste a link to a video, Short, post, sound, playlist or profile.');
  if (kind === 'slideshow') return slideshowInfo(url, kind); // yt-dlp does not know /photo/ links
  if (kind === 'sound') return soundInfo(url); // nor TikTok sounds any more
  if (kind === 'mix') return readMix(url); // nor TikTok playlists
  const readPage = async () => {
    const job = run(pageArgs(url, 0));
    hold.cancel = job.cancel;
    return JSON.parse(await job.promise);
  };
  const tiktokPicture = kind === 'profile' ? tiktokImages(url).catch(() => null) : null; // read meanwhile
  // TikTok answers profile and collection lists it is limiting with an empty page.
  const raw = kind === 'profile' || kind === 'collection' ? await backoff(readPage, (r) => !r.entries?.length) : await readPage();
  const key = platforms.keyOf(raw);
  if (!key) throw new Error('Only YouTube and TikTok links are supported.');
  if (raw._type === 'playlist') return withChannelImages(playlistInfo(raw, key, url), key === 'youtube' ? youtubeImages(raw) : await tiktokPicture);
  if (raw._type && raw._type !== 'video') throw new Error('This link does not point to a video.');
  if (raw.is_live) throw new Error('Live streams cannot be downloaded.');
  raw.formats ??= [];
  if (!raw.formats.some((f) => f.vcodec !== 'none')) {
    if (key === 'tiktok') return slideshowInfo(url, kind); // a photo post or photo story: yt-dlp only got its sound
    throw new Error('This post has no video.');
  }

  const p = platforms[key];
  const vertical = (raw.height || 0) > (raw.width || 0);
  const qualities = p.qualities(raw, vertical);
  const title = titleOf(raw, key, kind);
  cache.set(url, { id: raw.id, key, vertical, title, thumbnail: raw.thumbnail, duration: raw.duration || 0, qualities });
  return {
    kind: 'video',
    url,
    id: raw.id,
    platform: key,
    title,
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

// "Download thumbnail only": just the image, saved as <name or title>.jpg (or .png); no video or audio.
// The name is fixed up front, so the path is known without reading the folder (Android cannot).
function downloadImage(url, v, opts, dir, onProgress) {
  const ext = opts.imageFormat === 'png' ? 'png' : 'jpg';
  const base = unique(dir, sanitize(opts.name || '') || sanitize(v.title || '') || v.id, ext);
  let wrote = false, pausing = false;
  onProgress({ percent: 0, stage: 'Downloading thumbnail' });
  const job = run(['--skip-download', '--write-thumbnail', '--convert-thumbnails', ext, '-P', dir, '-o', `thumbnail:${base.replace(/%/g, '%%')}.%(ext)s`, '--', url], (line) => {
    if (line.includes('Writing video thumbnail')) wrote = true;
  });
  const promise = job.promise
    .then(() => {
      if (!wrote) throw new Error('This video has no thumbnail to download.');
      onProgress({ percent: 1, stage: 'Finishing' });
      return { file: path.join(dir, `${base}.${ext}`), title: v.title, platform: platforms[v.key].name, format: 'image', quality: 'Image', note: '', clip: false };
    })
    .catch((e) => {
      if (pausing) throw Object.assign(new Error('Paused'), { paused: true });
      throw e;
    });
  return { promise, cancel: job.cancel, pause: () => ((pausing = true), job.cancel()), marker: base };
}

// About 5 progress events a second reach the page; a new stage and the end always do.
function throttled(onProgress) {
  let last = 0, stage = '';
  return (p) => {
    const now = Date.now();
    if (p.stage === stage && p.percent < 1 && now - last < 200) return;
    last = now;
    stage = p.stage;
    onProgress(p);
  };
}

// opts: { quality, name, format: 'mp4' | 'mp3' | 'image', imageFormat: 'jpg' | 'png', base } where an empty
// name keeps the original title and base (set on resume) is the file name the first run picked, so its
// .part files are continued. Slideshows also take slideshow, seconds and pick (tiktok-slideshow.js).
function download(url, opts, dir, send) {
  const onProgress = throttled(send);
  const v = cache.get(url);
  if (!v) throw new Error('Video info is missing. Paste the link again.');
  // A slideshow in a playlist follows the playlist's format: MP4 renders a video, MP3 saves the sound.
  if (v.kind === 'slideshow') return downloadSlideshow(v.slides, { ...opts, slideshow: opts.slideshow || { mp3: 'mp3', image: 'images' }[opts.format] || 'video' }, dir, onProgress);
  if (v.kind === 'sound') return downloadSlideshow(v.slides, { ...opts, slideshow: 'mp3' }, dir, onProgress);
  if (v.kind === 'channel') return downloadChannelImage(v.images, opts, dir, onProgress);
  if (opts.format === 'image') return downloadImage(url, v, opts, dir, onProgress);
  const p = platforms[v.key];
  // A playlist item may lack the chosen resolution; the capped selector then takes the next best below.
  const q = v.qualities.find((x) => x.id === opts.quality) || (/^\d+$/.test(opts.quality) ? { id: opts.quality, label: `${opts.quality}p` } : v.qualities[0]);
  const mp3 = opts.format === 'mp3';
  const custom = sanitize(opts.name || '');
  // The custom name or the title alone; another copy (other quality, a clip) gets " (1)" instead of replacing it.
  const clipTag = opts.clip && !custom ? ` clip ${opts.clip.start}-${opts.clip.end}s` : '';
  const base = opts.base || unique(dir, (custom || sanitize(v.title || '') || v.id) + clipTag, mp3 ? 'mp3' : 'mp4');
  const outTemplate = `${base.replace(/%/g, '%%')}.%(ext)s`;
  const formatArgs = mp3 ? MP3_ARGS : [...p.args, '-f', p.selector(q, v)];
  const marker = base; // part of every file this download writes, for cleanup
  let parts = 1, part = 0, last = 0, size = null, file = null, pausing = false;

  const job = run(
    [
      ...formatArgs,
      ...extraArgs(opts),
      '-P', dir,
      '-o', outTemplate,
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
        const onSpeed = (percent) => onProgress({ percent, stage: 'Changing speed' });
        speedJob = applySpeed(file, speed, seconds, onSpeed);
        // Failed: once more with the audio as plain stereo (audio that switches to an odd channel layout).
        await speedJob.promise.catch((e) => {
          if (e.cancelled) throw e;
          speedJob = applySpeed(file, speed, seconds, onSpeed, true);
          return speedJob.promise;
        });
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
