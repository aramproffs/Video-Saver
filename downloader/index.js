const fs = require('fs');
const path = require('path');
const { run } = require('./runner');
const platforms = require('./platforms');
const { sanitize, unique } = require('./filename');
const { extraArgs } = require('./options');
const { listSubtitles, removeEmbeddedLeftovers } = require('./subtitles');
const { pageArgs, playlistInfo, fetchMore } = require('./playlist');
const { applySpeed } = require('./speed');
const { muteArgs, sharpenArgs, toMp4Args, clipArgs, SHARPEN } = require('./speed-args');
const { listVersions, selectorOf, resultOf } = require('./tiktok-versions');
const { runFfmpeg } = require('./ffmpeg');
const { estimateSizes } = require('./sizes');
const { normalizeUrl, kindOf } = require('./url-normalize');
const { readSlideshow, downloadSlideshow } = require('./tiktok-slideshow');
const { readSound } = require('./tiktok-sound');
const { readMix, backoff } = require('./tiktok-playlist');
const { youtubeImages, tiktokImages, downloadChannelImage } = require('./channel-images');
const { kindOf: errorKind } = require('./errors');
const { tiktokTitle } = require('./title');
const cookies = require('./cookies');
const instagram = require('./instagram');
const facebook = require('./facebook');
const { readLocal, saveLocal } = require('./local-file');
const { removeMusic } = require('./music-remover');

// Photo posts yt-dlp does not save (it reads only their videos), by link kind.
const PHOTOS = { 'ig-post': instagram.readPost, 'fb-photo': facebook.readPhoto, 'fb-post': facebook.readPost };

const H265 = /^(hevc|h265|hvc1|hev1|bytevc1)/i;
const PROGRESS = 'download:P|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s';

// Per-URL facts from the last info fetch, needed to build the download command.
const cache = new Map();

// Fetched info per URL for this session: pasting the same link again shows it at once.
const infos = new Map();
// Photo posts, sound pages and channel pictures are saved from the file links read with them, which expire (a
// TikTok sound's after about 6 hours): read more than an hour ago, they are read again (here and by jobs.js).
const readAt = new Map();
const stale = (url) => ['slideshow', 'sound', 'channel'].includes(cache.get(url)?.kind) && Date.now() - (readAt.get(url) || 0) > 3600000;

// One video of a post with several (Instagram, X, Facebook): the post's link plus "#item-<n>" (playlist.js),
// read and downloaded as that item of the post.
const itemOf = (url) => url.match(/#item-(\d+)$/)?.[1] || '';
const pageOf = (url) => url.replace(/#item-\d+$/, '');
const linkArgs = (url) => [...(itemOf(url) ? ['--playlist-items', itemOf(url)] : []), '--', pageOf(url)];

// `hold.cancel` is set so a caller can stop the fetch midway.
// One call tells a single video from a playlist or channel (whose first page comes back flat).
// The info carries the cleaned link (`url`), which downloads and history then use.
async function fetchInfo(url, hold = {}) {
  const oldList = infos.get(url)?.kind === 'playlist' && Date.now() - (readAt.get(url) || 0) > 600000; // new videos may be in it
  if (!infos.has(url) || url.startsWith('file:') || stale(url) || oldList) { // a file on this device is read again: it may have changed
    const target = (await normalizeUrl(url)) + (itemOf(url) ? `#item-${itemOf(url)}` : '');
    infos.set(url, await readInfo(target, hold));
    if (cache.has(target)) cache.set(url, cache.get(target)); // history entries saved before keep their link
    readAt.set(url, Date.now()).set(target, Date.now());
  }
  return structuredClone(infos.get(url)); // a copy: the page may change what it gets (Android shares objects)
}

// TikTok photo posts and photo stories (tiktok-slideshow.js), and Instagram and Facebook photo posts
// (`s` from their readers): slide count and first slide for the preview.
async function slideshowInfo(url, kind, s) {
  s ||= await readSlideshow(url);
  s.story = kind === 'story';
  s.title ||= s.story ? `Story by ${s.channel}` : s.user ? `Photos by @${s.user}` : `TikTok post ${s.id}`;
  const thumbnail = s.images[0][0];
  const platform = s.site ? 'other' : 'tiktok';
  cache.set(url, { kind: 'slideshow', id: s.id, key: platform, title: s.title, thumbnail, slides: s });
  const sound = s.sound ? [s.sound.title, s.sound.artist].filter(Boolean).join(' - ') : '';
  const images = s.images.map((mirrors) => mirrors[0]); // for picking slides
  const videos = (s.videos || []).flatMap((v, i) => (v ? [i] : [])); // the slides that are videos (Instagram carousels)
  return { kind: 'slideshow', url, id: s.id, platform, title: s.title, channel: s.channel, duration: s.sound?.duration || 0, thumbnail, slides: s.images.length, images, story: s.story, sound, videos, more: s.more || 0 };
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
  if (url.startsWith('file:')) { // a video, picture or sound on this device (the Files button)
    const { v, info } = await readLocal(url);
    cache.set(url, v);
    return info;
  }
  const kind = kindOf(url);
  if (kind === 'unsupported') throw new Error('This link is not supported. Paste a link to a video, sound, post, playlist or profile.');
  if (kind === 'slideshow') return slideshowInfo(url, kind); // yt-dlp does not know /photo/ links
  if (kind === 'sound') return soundInfo(url); // nor TikTok sounds any more
  if (kind === 'mix') return readMix(url); // nor TikTok playlists
  if (kind === 'ig-profile') return instagram.readProfile(url); // nor Instagram profiles
  const item = itemOf(url);
  // Instagram and Facebook photo posts; a video post goes on to yt-dlp (a Facebook one with its video's own
  // link). So does a post the page did not show (yt-dlp may be signed in) or showed without a photo or video,
  // which then fails with the page's reason.
  let hidden = null;
  if (PHOTOS[kind] && !item) {
    try {
      const s = await PHOTOS[kind](url);
      if (s?.link && kindOf(s.link) === 'other') return readLink(s.link, hold);
      if (s?.images?.length) return slideshowInfo(url, kind, s); // none usable: yt-dlp tries the post
    } catch (e) {
      if (!e.hidden) throw e;
      hidden = e;
    }
  }
  const readPage = async () => {
    const job = run(item ? ['-J', ...linkArgs(url)] : pageArgs(url, 0));
    hold.cancel = job.cancel;
    return JSON.parse(await job.promise);
  };
  const tiktokPicture = kind === 'profile' ? tiktokImages(url).catch(() => null) : null; // read meanwhile
  // TikTok answers profile and collection lists it is limiting with an empty page.
  let raw = await (kind === 'profile' || kind === 'collection' ? backoff(readPage, (r) => !r.entries?.length) : readPage()).catch((e) => {
    throw hidden && !e.cancelled && errorKind(e.message) !== 'network' ? hidden : e;
  });
  if (item && raw._type === 'playlist') raw = raw.entries?.find(Boolean);
  if (!raw) throw new Error('This video was removed or is unavailable.');
  const key = platforms.keyOf(raw);
  if (raw._type === 'playlist') return withChannelImages(await playlistInfo(raw, key, url), key === 'youtube' ? youtubeImages(raw) : await tiktokPicture);
  if (raw._type && raw._type !== 'video') throw new Error('This link does not point to a video.');
  if (raw.is_live) throw new Error('Live streams cannot be downloaded.');
  raw.formats ??= [];
  // No video: a TikTok photo post, or an audio-only link (a podcast, SoundCloud...), which is saved as MP3.
  const audioOnly = !raw.formats.some((f) => f.vcodec !== 'none');
  if (audioOnly && key === 'tiktok') return slideshowInfo(url, kind); // a photo post or photo story: yt-dlp only got its sound
  if (audioOnly && !raw.formats.some((f) => f.acodec !== 'none')) throw new Error('This post has no video.');

  const p = platforms[key];
  // Portrait or landscape: from the video's size, else its largest format's (Facebook gives none of its own).
  const big = raw.formats.filter((f) => f.width && f.height).sort((a, b) => b.width * b.height - a.width * a.height)[0] || {};
  const vertical = (raw.height || big.height || 0) > (raw.width || big.width || 0);
  const qualities = audioOnly ? [] : p.qualities(raw, vertical);
  const webm = key === 'other' && !audioOnly && raw.formats.filter((f) => f.vcodec !== 'none').every((f) => f.ext === 'webm'); // only WebM files to pick from
  const title = titleOf(raw, key, kind);
  const site = p.name || raw.webpage_url_domain || raw.extractor_key || ''; // kept in history (platform)
  const versions = key === 'tiktok' ? listVersions(raw, vertical) : null; // More options > Version
  // normal: the version TikTok's Normal downloads (platforms.js); rates: each version's kbps, for its saved name
  const rates = Object.fromEntries((versions?.versions || []).map((x) => [x.id, x.kbps]));
  cache.set(url, { id: raw.id, key, vertical, title, thumbnail: raw.thumbnail, duration: raw.duration || 0, qualities, audioOnly, webm, site, normal: versions?.normal || '', rates });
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
    audioOnly,
    sizes: estimateSizes(raw, key, qualities, vertical),
    subtitles: listSubtitles(raw),
    versions,
  };
}

function stageOf(part, parts, percent) {
  if (percent >= 1 && part >= parts - 1) return 'Finishing';
  if (parts < 2) return 'Downloading';
  return part === 0 ? 'Downloading video' : 'Downloading audio';
}

// Removes partial files left by a canceled download: those named `marker` (its name) and a dot, so another
// download whose name only contains it ("Clip (1)" for "Clip") keeps its own. Older versions marked "[id]".
// Also the temp files of the steps after it (speed, Sharpened, Remove sound or music, a file's save, a
// slideshow's work folder), left when the app stopped during one.
// ".f137.mp4", ".fdash-123v.mp4", ".fhls-audio.mp4": a video's parts before they are merged, by yt-dlp's format id.
const PARTIAL = /\.(part|ytdl|download)$|\.tmp\.png$|\.part-Frag\d+|\.f(\d+(-\w+)*|(hls|dash|http|audio|bytevc1|h264)[\w-]*)\.\w+$|\.temp\.\w+$|\.(speed|sharpen|mute|file|music)-tmp\.\w+$|\.music-(in|out)\.raw$|\.slides-tmp$/;
function cleanup(dir, marker) {
  const own = /^\[.*\]$/.test(marker) ? (name) => name.includes(marker) : (name) => name.startsWith(`${marker}.`);
  try {
    for (const name of fs.readdirSync(dir)) {
      if (own(name) && PARTIAL.test(name)) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    }
  } catch {}
}

// MP3 at 192 kbps. Skip MP3 sources: yt-dlp would keep them as is instead of encoding at 192 kbps. TikTok's audio-only
// file is the post's music, which may not be the video's sound (another length, no voice-over): there the sound
// comes from HD's video file.
const MP3_ARGS = ['-x', '--audio-format', 'mp3', '--audio-quality', '192K'];
const mp3Args = (key) => (key === 'tiktok' ? [...platforms.tiktok.args, '-f', 'b', ...MP3_ARGS] : ['-f', 'ba[acodec!=mp3]/b/ba', ...MP3_ARGS]);

// "Download thumbnail only": just the image, saved as <name or title>.jpg (or .png); no video or audio.
// The name is fixed up front, so the path is known without reading the folder (Android cannot).
// quality 'sharpen': fetched as a PNG next to it (no second lossy encode), then sharpened into the file by ffmpeg.
function downloadImage(url, v, opts, dir, onProgress) {
  const ext = opts.imageFormat === 'png' ? 'png' : 'jpg';
  const base = unique(dir, sanitize(opts.name || '') || sanitize(v.title || '') || v.id, ext);
  const file = path.join(dir, `${base}.${ext}`);
  const sharpen = opts.quality === 'sharpen';
  const got = sharpen ? `${base}.sharpen-tmp` : base; // what yt-dlp writes
  let wrote = false, pausing = false, step = null;
  onProgress({ percent: 0, stage: 'Downloading thumbnail' });
  const job = run(['--skip-download', '--write-thumbnail', '--convert-thumbnails', sharpen ? 'png' : ext, '-P', dir, '-o', `thumbnail:${got.replace(/%/g, '%%')}.%(ext)s`, ...linkArgs(url)], (line) => {
    if (line.includes('Writing video thumbnail')) wrote = true;
  });
  const promise = job.promise
    .then(async () => {
      if (!wrote) throw new Error('This video has no thumbnail to download.');
      if (sharpen) {
        const raw = path.join(dir, `${got}.png`);
        step = runFfmpeg(['-i', raw, '-frames:v', '1', '-vf', SHARPEN, ...(ext === 'png' ? [] : ['-q:v', '2'])], { tmp: path.join(dir, `${base}.file-tmp.${ext}`), file, seconds: 0, error: 'Could not sharpen this thumbnail.' });
        await step.promise.finally(() => fs.rmSync(raw, { force: true }));
      }
      onProgress({ percent: 1, stage: 'Finishing' });
      return { file, title: v.title, platform: v.site, format: 'image', quality: sharpen ? 'Sharpened thumbnail' : 'Image', note: '', clip: false };
    })
    .catch((e) => {
      if (pausing) throw Object.assign(new Error('Paused'), { paused: true });
      throw e;
    });
  const cancel = () => (job.cancel(), step?.cancel());
  return { promise, cancel, pause: () => ((pausing = true), cancel()), marker: base };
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
// .part files are continued; mute (Remove sound) leaves an MP4 without its audio; music (Remove music, not with
// mute; also an MP3's) keeps its voices alone, musicReset choosing the model's low-memory mode (music-remover.js); version
// (TikTok, More options > Version) is a version's id, 'sharpen' or 'sharpen20' (tiktok-versions.js), which other sites
// take as quality, or as version in a list.
// Slideshows also take slideshow, seconds, times and pick (tiktok-slideshow.js).
function download(url, opts, dir, send) {
  const onProgress = throttled(send);
  const v = cache.get(url);
  if (!v) throw new Error('Video info is missing. Paste the link again.');
  // A slideshow in a playlist follows the playlist's format: MP4 renders a video, MP3 saves the sound; a TikTok
  // list's Sharpened or Sharpened CRF 20 sharpens its pictures (they have no CRF).
  if (v.kind === 'slideshow') return downloadSlideshow(v.slides, { ...opts, quality: opts.version ? 'sharpen' : opts.quality, slideshow: opts.slideshow || { mp3: 'mp3', image: 'images' }[opts.format] || 'video' }, dir, onProgress);
  if (v.kind === 'sound') return downloadSlideshow(v.slides, { ...opts, slideshow: 'mp3' }, dir, onProgress);
  if (v.kind === 'channel') return downloadChannelImage(v.images, opts, dir, onProgress);
  if (v.kind === 'file') return saveLocal(v, opts, dir, onProgress);
  if (opts.format === 'image') return downloadImage(url, v, opts, dir, onProgress);
  const p = platforms[v.key];
  // A playlist item may lack the chosen resolution; the capped selector then takes the next best below.
  // Sharpened or Sharpened CRF 20: a single video's quality (on TikTok its version), a list's version.
  const sharpen = opts.format === 'mp3' || v.audioOnly ? '' : [opts.version, opts.quality].find((id) => id === 'sharpen' || id === 'sharpen20') || '';
  const q = (sharpen && v.qualities.find((x) => x.id === sharpen)) || v.qualities.find((x) => x.id === opts.quality) || (/^\d+$/.test(opts.quality) ? { id: opts.quality, label: `${opts.quality}p` } : v.qualities[0]);
  const mp3 = opts.format === 'mp3' || v.audioOnly; // an audio-only item in a list downloaded as MP4 is still an MP3
  const version = !mp3 && v.key === 'tiktok' ? opts.version || '' : '';
  const custom = sanitize(opts.name || '');
  // The custom name or the title alone; another copy (other quality, a clip) gets " (1)" instead of replacing it.
  const clipTag = opts.clip && !custom ? ` clip ${opts.clip.start}-${opts.clip.end}s` : '';
  const base = opts.base || unique(dir, (custom || sanitize(v.title || '') || v.id) + clipTag, mp3 ? 'mp3' : 'mp4', mp3);
  const outTemplate = `${base.replace(/%/g, '%%')}.%(ext)s`;
  const formatArgs = mp3 ? mp3Args(v.key) : [...p.args, '-f', version ? selectorOf(version) : p.selector(q, v)];
  const marker = base; // part of every file this download writes, for cleanup
  const speed = Number(opts.speed) || 1;
  // A clip is cut and encoded by yt-dlp's ffmpeg (speed-args.js): at normal speed a Sharpened clip is sharpened
  // there in the same encode.
  // Not in a WebM, which cannot hold that encode: cut after the download (toMp4Args).
  const cutLater = !!opts.clip && v.webm;
  const clipEncode = opts.clip ? clipArgs(mp3, speed === 1 ? sharpen : '') : null;
  let parts = 1, part = 0, last = 0, size = null, file = null, pausing = false;

  const job = run(
    [
      ...formatArgs,
      ...extraArgs({ ...opts, ...(mp3 && { format: 'mp3' }), ...(cutLater && { clip: null }) }, clipEncode),
      '-P', dir,
      '-o', outTemplate,
      '--no-mtime', '--newline', '--progress',
      '--progress-template', PROGRESS,
      '--print', 'before_dl:F|%(format_id)s|%(width)s|%(height)s|%(vcodec)s|%(tbr)s',
      '--print', 'after_move:D|%(filepath)s',
      ...linkArgs(url),
    ],
    (line) => {
      const [tag, ...f] = line.split('|');
      if (tag === 'F') {
        parts = f[0].split('+').length;
        size = { width: +f[1] || 0, height: +f[2] || 0, vcodec: f[3] || '', id: f[0], kbps: +f[4] || 0 };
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

  const mute = !mp3 && !!opts.mute; // Remove sound
  const music = !mute && !!opts.music; // Remove music
  let speedJob = null; // the ffmpeg step after the download: speed change and/or Remove sound

  const promise = job.promise
    .then(async () => {
      if (!file) throw new Error('The download finished but the file was not found.');
      if (opts.subs?.mode === 'embed') removeEmbeddedLeftovers(file, opts.subs.code);
      const seconds = opts.clip ? opts.clip.end - opts.clip.start : v.duration;
      const replace = (out) => {
        try {
          if (out !== file) fs.rmSync(file, { force: true });
        } catch {} // locked: the source stays next to the saved file
        file = out;
      };
      let converted = false;
      if (mp3 && cutLater) {
        speedJob = runFfmpeg(['-ss', String(opts.clip.start), '-to', String(opts.clip.end), '-i', file, '-c', 'copy'], { tmp: file.replace(/\.mp3$/i, '.file-tmp.mp3'), file, seconds, error: 'Could not save this file.' });
        await speedJob.promise;
      }
      if (!mp3 && /\.webm$/i.test(file) && (cutLater || speed !== 1 || music)) {
        const { tmp, args, out } = toMp4Args(file, cutLater ? opts.clip : null, speed === 1 ? sharpen : '');
        speedJob = runFfmpeg(args, { tmp, file: out, seconds, onProgress: (percent) => onProgress({ percent, stage: 'Converting' }), error: 'Could not save this file.' });
        await speedJob.promise;
        replace(out);
        converted = true;
      }
      if (speed !== 1) {
        const onSpeed = (percent) => onProgress({ percent, stage: sharpen ? 'Sharpening' : 'Changing speed' }); // Sharpened: this run sharpens too, its slow part
        speedJob = applySpeed(file, speed, seconds, onSpeed, false, mute, sharpen);
        // Failed: once more with the audio as plain stereo (audio that switches to an odd channel layout), or
        // with the video alone when the file has no sound at all.
        await speedJob.promise.catch((e) => {
          if (e.cancelled || mute) throw e;
          speedJob = applySpeed(file, speed, seconds, onSpeed, !e.noAudio, !!e.noAudio, sharpen);
          return speedJob.promise;
        });
      } else if (sharpen && !opts.clip && !converted) {
        // Always saved as MP4 (some sites send WebM, which cannot hold H.264).
        const { tmp, args, out } = sharpenArgs(file, mute, sharpen);
        speedJob = runFfmpeg(args, { tmp, file: out, seconds, onProgress: (percent) => onProgress({ percent, stage: 'Sharpening' }), error: 'Could not sharpen this file.' });
        await speedJob.promise;
        replace(out);
      } else if (mute) {
        const { tmp, args } = muteArgs(file);
        speedJob = runFfmpeg(args, { tmp, file, seconds, onProgress: (percent) => onProgress({ percent, stage: 'Removing sound' }), error: 'Could not remove the sound from this file.' });
        await speedJob.promise;
      }
      let silent = false; // Remove music on a video without sound: nothing to remove
      if (music) {
        speedJob = removeMusic(file, { seconds: seconds / speed, reset: !!opts.musicReset, onProgress });
        silent = !(await speedJob.promise);
      }
      const actual = size ? (v.vertical ? size.width : size.height) : 0;
      const clip = !!opts.clip;
      const tag = speed !== 1 ? ` ${speed}x` : '';
      if (mp3) return { file, title: v.title, platform: v.site, format: 'mp3', quality: `MP3${tag}`, note: '', clip, music: music && !silent };
      // Clips (yt-dlp re-encodes at the cuts), re-timed and sharpened files are re-encoded as H.264.
      const reencoded = clip || speed !== 1 || !!sharpen;
      const got = size && { ...size, kbps: size.kbps || v.rates?.[size.id.replace(/-\d+$/, '')] || 0 }; // "play" has no bitrate of its own
      const r = { ...(version || sharpen ? resultOf(version || sharpen, got, actual, reencoded, mute) : p.result(q, actual)), clip };
      r.quality += tag;
      if (!reencoded && H265.test(size?.vcodec)) r.note = [r.note, 'This file uses H.265, which some players cannot open. VLC plays it.'].filter(Boolean).join(' ');
      if (silent) r.note = [r.note, 'This video has no sound, so there was no music to remove.'].filter(Boolean).join(' ');
      return { file, title: v.title, platform: v.site, format: 'mp4', ...r, muted: mute, music: music && !silent };
    })
    .catch((e) => {
      // The ffmpeg step (speed, Remove sound, Sharpened, Remove music) was canceled, paused or failed: the
      // unprocessed file is not kept (Retry or Resume downloads it again).
      try {
        if (speedJob && file) fs.rmSync(file, { force: true });
        if (speedJob && opts.subs?.mode === 'srt') fs.rmSync(path.join(dir, `${base}.${opts.subs.code}.srt`), { force: true }); // and its subtitles
      } catch {} // locked: it stays, and the error still says what went wrong
      if (pausing) throw Object.assign(new Error('Paused'), { paused: true });
      if (e.cancelled) cleanup(dir, marker);
      throw e;
    });
  // Pause stops yt-dlp but keeps the .part files, so running the same download again continues them. The app
  // offers no Pause during the ffmpeg step after the download, but quitting pauses: that step (and Remove music's
  // model process) is stopped too, so nothing keeps running after the app closes.
  const pause = () => {
    pausing = true;
    job.cancel();
    speedJob?.cancel();
  };
  const cancel = () => {
    job.cancel();
    speedJob?.cancel();
  };
  return { promise, cancel, pause, marker };
}

const infoOf = (url) => cache.get(url);

module.exports = { fetchInfo, fetchMore, download, cleanup, infoOf, stale };
