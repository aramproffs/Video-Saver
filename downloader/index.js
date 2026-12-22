const fs = require('fs');
const path = require('path');
const { run } = require('./runner');
const platforms = require('./platforms');
const { sanitize, unique, literal } = require('./filename');
const { extraArgs } = require('./options');
const { listSubtitles, ownSubtitles, removeEmbeddedLeftovers } = require('./subtitles');
const { pageArgs, nextTab, playlistInfo, fetchMore } = require('./playlist');
const { applySpeed } = require('./speed');
const { muteArgs, sharpenArgs, toMp4Args, clipArgs, clipProgress, SHARPEN } = require('./speed-args');
const { listVersions, selectorOf, resultOf } = require('./tiktok-versions');
const { runFfmpeg, probe } = require('./ffmpeg');
const { estimateSizes } = require('./sizes');
const { normalizeUrl, kindOf } = require('./url-normalize');
const { readSlideshow, downloadSlideshow } = require('./tiktok-slideshow');
const { readSound } = require('./tiktok-sound');
const { readMix, backoff } = require('./tiktok-playlist');
const { youtubeImages, tiktokImages, downloadChannelImage } = require('./channel-images');
const { kindOf: errorKind } = require('./errors');
const { tiktokTitle, namesOf, dayOf } = require('./title');
const cookies = require('./cookies');
const instagram = require('./instagram');
const facebook = require('./facebook');
const { readLocal, saveLocal, mp4Args, frameAt } = require('./local-file');
const { storyboard } = require('./storyboard');
const { removeMusic } = require('./music-remover');
const { tagsOf, chosenTags, addTags } = require('./mp3-tags');
const { splitChapters } = require('./chapters');

// Photo posts yt-dlp does not save (it reads only their videos), by link kind.
const PHOTOS = { 'ig-post': instagram.readPost, 'fb-photo': facebook.readPhoto, 'fb-post': facebook.readPost };

const H265 = /^(hevc|h265|hvc1|hev1|bytevc1)/i;
const PROGRESS = 'download:P|%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(progress.fragment_index)s|%(progress.fragment_count)s|%(info.format_id)s';
const AUDIO_FILE = /^(mp3|m4a|aac|ogg|oga|opus|wav|flac|wma)$/i;
// A video yt-dlp may save in another container before it is an MP4 (download()).
const VIDEO_FILE = /^(webm|mkv|mov|m4v|flv|f4v|avi|ts|3gp|ogv|mpg|mpeg|wmv)$/;
const canceled = () => Object.assign(new Error('Download canceled.'), { cancelled: true });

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

// `hold.cancel` is set so a caller can stop the fetch midway; `hold.stopped` stops it before yt-dlp starts.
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
  const names = namesOf(s.title, s.channel, s.day);
  cache.set(url, { kind: 'slideshow', id: s.id, key: platform, title: s.title, thumbnail, slides: s, names });
  const sound = s.sound ? [s.sound.title, s.sound.artist].filter(Boolean).join(' - ') : '';
  const images = s.images.map((mirrors) => mirrors[0]); // for picking slides
  const videos = (s.videos || []).flatMap((v, i) => (v ? [i] : [])); // the slides that are videos (Instagram carousels)
  return { kind: 'slideshow', url, id: s.id, platform, title: s.title, names, channel: s.channel, duration: s.sound?.duration || 0, thumbnail, slides: s.images.length, images, story: s.story, sound, videos, more: s.more || 0, tags: s.sound && { title: s.sound.title, artist: s.sound.artist } };
}

// TikTok sound pages (tiktok-sound.js): the sound as MP3, or its most popular videos as a playlist.
async function soundInfo(url) {
  const s = await readSound(url);
  cache.set(url, { kind: 'sound', id: s.id, key: 'tiktok', title: s.title, thumbnail: s.cover, slides: { id: s.id, title: s.title, images: [], sound: s.sound, cover: s.cover } });
  const videos = { kind: 'playlist', platform: 'tiktok', url, title: s.title, channel: s.artist, thumbnail: s.cover, entries: s.entries, total: s.entries.length, hasMore: false, isChannel: false };
  return { kind: 'sound', url, id: s.id, platform: 'tiktok', title: s.title, channel: s.artist, duration: s.sound?.duration || 0, thumbnail: s.cover, hasSound: !!s.sound, total: s.total, videos, tags: s.sound && { title: s.sound.title, artist: s.sound.artist } };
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
    for (;;) {
      if (hold.stopped) throw canceled();
      const job = run(item ? ['-J', ...linkArgs(url)] : pageArgs(url, 0));
      hold.cancel = job.cancel;
      try {
        return JSON.parse(await job.promise);
      } catch (e) {
        if (item || !nextTab(url, e)) throw e; // a channel without a Videos tab: its Shorts, then its live streams
      }
    }
  };
  const tiktokPicture = kind === 'profile' ? tiktokImages(url).catch(() => null) : null; // read meanwhile
  // TikTok answers profile and collection lists it is limiting with an empty page.
  let raw = await (kind === 'profile' || kind === 'collection' ? backoff(readPage, (r) => !r.entries?.length) : readPage()).catch((e) => {
    throw hidden && !e.cancelled && errorKind(e.message) !== 'network' ? hidden : e;
  });
  const isList = (r) => ['playlist', 'multi_video'].includes(r._type); // multi_video: one in several parts
  if (item && isList(raw)) raw = raw.entries?.find(Boolean);
  if (!raw) throw new Error('This video was removed or is unavailable.');
  const key = platforms.keyOf(raw);
  if (isList(raw)) return withChannelImages(await playlistInfo(raw, key, url), key === 'youtube' ? youtubeImages(raw) : await tiktokPicture);
  if (raw._type && raw._type !== 'video') throw new Error('This link does not point to a video.');
  if (raw.is_live) throw new Error('Live streams cannot be downloaded.');
  // A site that gives one file names it by its link alone, without a list of formats.
  raw.formats ??= raw.url ? [{ ...raw, ...(AUDIO_FILE.test(raw.ext) && !raw.vcodec && { vcodec: 'none' }) }] : [];
  // No video: a TikTok photo post, or an audio-only link (a podcast, SoundCloud...), which is saved as MP3.
  const audioOnly = !raw.formats.some((f) => f.vcodec !== 'none');
  if (audioOnly && key === 'tiktok') return slideshowInfo(url, kind); // a photo post or photo story: yt-dlp only got its sound
  if (audioOnly && !raw.formats.some((f) => f.acodec !== 'none')) throw new Error('This post has no video.');

  const p = platforms[key];
  // Portrait or landscape: from the video's size, else its largest format's (Facebook gives none of its own).
  const big = raw.formats.filter((f) => f.width && f.height).sort((a, b) => b.width * b.height - a.width * a.height)[0] || {};
  const vertical = (raw.height || big.height || 0) > (raw.width || big.width || 0);
  const qualities = audioOnly ? [] : p.qualities(raw, vertical);
  // A WebM may be the one file picked: with its own sound, or no separate sound to merge it with into an MP4.
  const sound = raw.formats.some((f) => f.vcodec === 'none' && f.acodec !== 'none');
  const webm = key === 'other' && raw.formats.some((f) => f.vcodec !== 'none' && f.ext === 'webm' && (!sound || f.acodec !== 'none'));
  const title = titleOf(raw, key, kind);
  const site = p.name || raw.webpage_url_domain || raw.extractor_key || ''; // kept in history (platform)
  const versions = key === 'tiktok' ? listVersions(raw, vertical) : null; // More options > Version
  // normal: the version TikTok's Normal downloads (platforms.js); rates: each version's kbps, for its saved name
  const rates = Object.fromEntries((versions?.versions || []).map((x) => [x.id, x.kbps]));
  const subtitles = listSubtitles(raw);
  const channel = raw.channel || raw.uploader || raw.creator || '';
  const names = namesOf(title || '', channel, dayOf(raw.upload_date || raw.release_date || raw.timestamp));
  const chapters = chaptersOf(raw); // for a clip of one of them, or a file of each
  const tags = tagsOf(raw, key, title, channel);
  cache.set(url, { id: raw.id, names, tags, chapters, subtitles, key, vertical, title, thumbnail: raw.thumbnail, duration: raw.duration || 0, qualities, audioOnly, webm, site, normal: versions?.normal || '', rates });
  return {
    kind: 'video',
    url,
    id: raw.id,
    platform: key,
    title,
    names,
    channel,
    duration: raw.duration || 0,
    thumbnail: raw.thumbnail || '',
    qualities,
    audioOnly,
    sizes: estimateSizes(raw, key, qualities, vertical),
    subtitles,
    versions,
    frames: storyboard(raw), // for the clip bar
    chapters,
    tags, // an MP3's title and artist
  };
}

// A video's chapters in whole seconds, [{ title, start, end }]; [] when it has none to choose from.
function chaptersOf(raw) {
  const list = (raw.chapters || [])
    .map((c, i) => ({ title: /^<Untitled Chapter/.test(c?.title || '<Untitled Chapter') ? `Chapter ${i + 1}` : c.title, start: Math.round(c?.start_time ?? -1), end: Math.round(c?.end_time ?? -1) }))
    .filter((c) => c.start >= 0 && c.end > c.start);
  return list.length > 1 ? list : [];
}

// finished: yt-dlp says this part is complete (its bytes can reach the estimate long before that).
function stageOf(part, parts, finished) {
  if (finished && part >= parts - 1) return 'Finishing';
  if (parts < 2) return 'Downloading';
  return part === 0 ? 'Downloading video' : 'Downloading audio';
}

// Removes partial files left by a canceled download: those named `marker` (its name), a dot and one of PARTIAL's
// endings and nothing more, so another download whose name only starts with it ("Mr. Fox" for "Mr") keeps its own.
// Also the temp files of the steps after it (speed, Sharpened, Remove sound or music, a file's save, a
// slideshow's work folder), left when the app stopped during one.
// "f137.mp4", "f123v.mp4", "fhls-audio.mp4": a video's parts before they are merged, by yt-dlp's format id.
const ID = String.raw`f(?:\d+[av]?(?:-\w+)*|(?:hls|dash|http|audio|bytevc1|h264)[\w-]*)\.`;
const PARTIAL = new RegExp(
  String.raw`^(?:(?:${ID})?\w+\.(?:part|ytdl|part-Frag\d+(?:\.part)?)|[\w-]+\.(?:vtt|srt|ttml|srv\d|json3|ass)\.part|download|tmp\.png|${ID}\w+|(?:${ID})?temp\.\w+|(?:step-tmp\.)?(?:step|speed|sharpen|mute|file|music)-tmp\.\w+|(?:step-tmp\.)?music-(?:in|out)\.raw|slides-tmp)$`
);
// Older versions marked "[id]", anywhere in the name.
const OLD_PARTIAL = /\.(part|ytdl)$|\.part-Frag\d+|\.f\d+(-\w+)*\.\w+$|\.temp\.\w+$/;
// own: the files the download is known to have made (siblings' names, or "<name>.f<format>." for its parts), deleted
// whatever their ending.
function cleanup(dir, marker, own = []) {
  const partial = (name) => (/^\[[\w-]+\]$/.test(marker) && name.includes(marker) && OLD_PARTIAL.test(name)) || (name.startsWith(`${marker}.`) && PARTIAL.test(name.slice(marker.length + 1)));
  try {
    for (const name of fs.readdirSync(dir)) {
      if (partial(name) || own.some((o) => name === o || (o.endsWith('.') && name.startsWith(o)))) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    }
  } catch {}
}
// The files next to a download that carry its name: "<name>.mp4", "<name>.en.srt", not "<name>. Part two.mp4".
function siblings(dir, base) {
  try {
    return fs.readdirSync(dir).filter((n) => n.startsWith(`${base}.`) && /^\S+$/.test(n.slice(base.length + 1)));
  } catch {
    return [];
  }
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
  const base = unique(dir, sanitize(opts.name || '') || sanitize(v.names?.[opts.names] || v.title || '') || v.id, ext);
  const file = path.join(dir, `${base}.${ext}`);
  const sharpen = opts.quality === 'sharpen';
  const got = sharpen ? `${base}.sharpen-tmp` : base; // what yt-dlp writes
  const before = new Set(siblings(dir, base));
  let wrote = false, ending = '', pausing = false, stopped = false, step = null;
  onProgress({ percent: 0, stage: 'Downloading thumbnail' });
  const job = run(['--skip-download', '--write-thumbnail', '--convert-thumbnails', sharpen ? 'png' : ext, '-P', dir, '-o', `thumbnail:${literal(got)}.%(ext)s`, ...linkArgs(url)], (line) => {
    if (!line.includes('Writing video thumbnail')) return;
    wrote = true;
    ending = path.extname(line.trim());
  });
  const promise = job.promise
    .then(async () => {
      if (!wrote) throw new Error('This video has no thumbnail to download.');
      if (stopped) throw canceled();
      if (!sharpen && ext === 'jpg' && /^\.jpeg$/i.test(ending)) {
        // yt-dlp takes a .jpeg for a .jpg and leaves its name.
        const raw = path.join(dir, `${base}${ending}`);
        step = runFfmpeg(['-i', raw, '-frames:v', '1', '-c', 'copy'], { tmp: path.join(dir, `${base}.file-tmp.${ext}`), file, seconds: 0, error: 'Could not save this file.' });
        await step.promise.finally(() => fs.rmSync(raw, { force: true }));
      }
      if (sharpen) {
        const raw = path.join(dir, `${got}.png`);
        step = runFfmpeg(['-i', raw, '-frames:v', '1', '-vf', SHARPEN, ...(ext === 'png' ? [] : ['-q:v', '2'])], { tmp: path.join(dir, `${base}.file-tmp.${ext}`), file, seconds: 0, error: 'Could not sharpen this thumbnail.' });
        await step.promise.finally(() => fs.rmSync(raw, { force: true }));
      }
      onProgress({ percent: 1, stage: 'Finishing' });
      return { file, title: v.title, platform: v.site, format: 'image', quality: sharpen ? 'Sharpened thumbnail' : 'Image', note: '', clip: false };
    })
    .catch((e) => {
      cleanup(dir, base, siblings(dir, base).filter((n) => !before.has(n))); // it is small: Resume and Retry start over
      if (pausing) throw Object.assign(new Error('Paused'), { paused: true });
      throw e;
    });
  const cancel = () => ((stopped = true), job.cancel(), step?.cancel());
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

// opts: { quality, name, format: 'mp4' | 'mp3' | 'image', imageFormat: 'jpg' | 'png', base, own } where an empty
// name keeps the original title and base (set on resume) is the file name the first run picked, so its
// .part files are continued, and own the files that run made (onOwn gets them, for cleanup); mute (Remove sound)
// leaves an MP4 without its audio; names (the pref nameStyle): what an empty name stands for (title.js: namesOf); music (Remove music, not with mute; also an MP3's) keeps its voices alone, musicReset choosing the model's low-memory mode (music-remover.js); version
// (TikTok, More options > Version) is a version's id, 'sharpen' or 'sharpen20' (tiktok-versions.js), which other sites
// take as quality, or as version in a list.
// chapters: the finished file cut into the video's chapters (chapters.js), not with a clip; the result then has `parts`.
// tags: an MP3's title and artist when typed, and more: false for its title alone (mp3-tags.js).
// Slideshows also take slideshow, seconds, times and pick (tiktok-slideshow.js).
function download(url, opts, dir, send, onOwn = () => {}) {
  const onProgress = throttled(send);
  const v = cache.get(url);
  if (!v) throw new Error('Video info is missing. Paste the link again.');
  // A slideshow in a playlist follows the playlist's format: MP4 renders a video, MP3 saves the sound; a TikTok
  // list's Sharpened or Sharpened CRF 20 sharpens its pictures (they have no CRF).
  if (v.kind === 'slideshow') return downloadSlideshow(v.slides, { ...opts, name: opts.name || v.names?.[opts.names] || '', quality: opts.version ? 'sharpen' : opts.quality, slideshow: opts.slideshow || { mp3: 'mp3', image: 'images' }[opts.format] || 'video' }, dir, onProgress);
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
  // A resumed download keeps its name, unless another file got it meanwhile.
  const end = mp3 ? 'mp3' : 'mp4';
  const kept = opts.own || [];
  const free = opts.base && (kept.includes(`${opts.base}.${end}`) || !fs.existsSync(path.join(dir, `${opts.base}.${end}`)));
  const name = (custom || sanitize(v.names?.[opts.names] || v.title || '') || v.id) + clipTag;
  const base = free ? opts.base : unique(dir, name, end, mp3 || VIDEO_FILE);
  const before = new Set(siblings(dir, base).filter((n) => !kept.includes(n)));
  const made = () => siblings(dir, base).filter((n) => !before.has(n));
  const own = new Set(kept);
  const note = (names) => (names.forEach((n) => own.add(n)), onOwn([...own]));
  const outTemplate = `${literal(base)}.%(ext)s`;
  const subs = ownSubtitles(opts.subs, v.subtitles);
  const formatArgs = mp3 ? mp3Args(v.key) : [...p.args, '-f', version ? selectorOf(version) : p.selector(q, v)];
  const marker = base; // every file this download writes starts with it, for cleanup
  const speed = Number(opts.speed) || 1;
  // A clip is cut and encoded by yt-dlp's ffmpeg (speed-args.js): at normal speed a Sharpened clip is sharpened
  // there in the same encode.
  // Not in a WebM, which cannot hold that encode: cut after the download (toMp4Args) when one may be picked.
  const cutLater = !!opts.clip && v.webm;
  const clipEncode = opts.clip ? clipArgs(mp3, speed === 1 ? sharpen : '') : null;
  const seconds = opts.clip ? opts.clip.end - opts.clip.start : v.duration;
  const chapters = opts.chapters && !opts.clip ? v.chapters || [] : [];
  const tags = mp3 ? chosenTags(v.tags, opts.tags) : null;
  let covered = true; // whether an MP3 got the cover it was to get
  let ids = [], ended = 0, size = null, file = null, pausing = false, stopped = false;

  const job = run(
    [
      ...formatArgs,
      ...extraArgs({ ...opts, subs, ...(mp3 && { format: 'mp3' }), ...(cutLater && { clip: null }) }, clipEncode),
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
      // A clip is cut by ffmpeg while it downloads: only ffmpeg's own lines tell how far it is.
      const cut = opts.clip && !cutLater ? clipProgress(line, seconds) : null;
      if (cut != null) return onProgress({ percent: Math.min(0.99, cut), stage: 'Downloading clip' });
      if (tag === 'F') {
        ids = f[0].split('+');
        note([...made(), ...(ids.length > 1 ? ids.map((id) => `${base}.f${id}.`) : [])]); // subtitles are there already
        size = { width: +f[1] || 0, height: +f[2] || 0, vcodec: f[3] || '', id: f[0], kbps: +f[4] || 0 };
      } else if (tag === 'D') {
        file = f.join('|');
        note([...made(), path.basename(file)]);
      } else if (tag === 'P' && size) { // before: a subtitle file
        const finished = f[0] === 'finished';
        const [done, total, estimate, speed, eta, index, count] = f.slice(1).map(Number);
        const part = Math.max(ids.indexOf(f[8]), 0) || Math.min(ended, ids.length - 1);
        if (finished) ended++;
        // A stream in pieces: by those, since its size is only guessed from them.
        const percent = finished ? 1 : Math.min(0.99, (count > 1 ? index / count : done / (total || estimate)) || 0);
        // Bytes so far of this part (its picture, then its sound); about: the total is a guess.
        const bytes = finished ? null : { done: done || 0, total: total || estimate || 0, about: !total };
        onProgress({ percent, bytes, speed: speed || 0, eta: Number.isFinite(eta) ? eta : null, stage: opts.clip && !cutLater ? (finished ? 'Finishing' : 'Downloading clip') : stageOf(part, ids.length, finished) });
      }
    }
  );

  const mute = !mp3 && !!opts.mute; // Remove sound
  const music = !mute && !!opts.music; // Remove music
  let speedJob = null; // the ffmpeg step running after the download (speed change, Remove sound...)
  let work = null; // its result, while another step follows
  const parts = []; // the chapters' files written so far

  const promise = job.promise
    .then(async () => {
      if (!file) throw new Error('The download finished but the file was not found.');
      if (subs?.mode === 'embed') removeEmbeddedLeftovers(file, subs.code);
      const silent = music && !/ Audio: /.test(await probe(file)); // Remove music on a video without sound: nothing to remove
      // The steps the download still needs, each from one file into another.
      const steps = [];
      const ffmpeg = async (args, tmp, to, stage, error) => {
        speedJob = runFfmpeg(args, { tmp, file: to, seconds, onProgress: (percent) => onProgress({ percent, stage }), error });
        await speedJob.promise;
      };
      const tmpOf = (from) => from.replace(/\.\w+$/, `.file-tmp.${end}`);
      const FAILED = 'Could not save this file.';
      if (mp3 && cutLater) steps.push((from, to) => ffmpeg(['-ss', String(opts.clip.start), '-to', String(opts.clip.end), '-i', from, '-c', 'copy'], tmpOf(from), to, 'Converting', FAILED));
      else if (cutLater)
        steps.push((from, to) => {
          const { tmp, args } = toMp4Args(from, opts.clip, speed === 1 ? sharpen : '');
          return ffmpeg(args, tmp, to, 'Converting', FAILED);
        });
      // Always an MP4: some sites send WebM or another container. (Sharpened makes one itself.)
      else if (!mp3 && !/\.mp4$/i.test(file) && !(sharpen && speed === 1)) steps.push(async (from, to) => ffmpeg(await mp4Args(from), tmpOf(from), to, 'Converting', FAILED));
      if (speed !== 1)
        steps.push(async (from, to) => {
          const onSpeed = (percent) => onProgress({ percent, stage: sharpen ? 'Sharpening' : 'Changing speed' }); // Sharpened: this run sharpens too, its slow part
          speedJob = applySpeed(from, speed, seconds, onSpeed, false, mute, sharpen, to);
          // Failed: once more with the audio as plain stereo (audio that switches to an odd channel layout), or
          // with the video alone when the file has no sound at all.
          await speedJob.promise.catch((e) => {
            if (e.cancelled || mute) throw e;
            speedJob = applySpeed(from, speed, seconds, onSpeed, !e.noAudio, !!e.noAudio, sharpen, to);
            return speedJob.promise;
          });
        });
      else if (sharpen && !opts.clip)
        steps.push((from, to) => {
          const { tmp, args } = sharpenArgs(from, mute, sharpen);
          return ffmpeg(args, tmp, to, 'Sharpening', 'Could not sharpen this file.');
        });
      else if (mute)
        steps.push((from, to) => {
          const { tmp, args } = muteArgs(from);
          return ffmpeg(args, tmp, to, 'Removing sound', 'Could not remove the sound from this file.');
        });
      if (music && !silent)
        steps.push(async (from, to) => {
          speedJob = removeMusic(from, { seconds: seconds / speed, reset: !!opts.musicReset, onProgress, out: to });
          await speedJob.promise;
        });
      // An MP3's title, artist and cover. One that they cannot be written into stays as it is.
      if (mp3)
        steps.push(async (from, to) => {
          onProgress({ percent: 0, stage: 'Adding details' });
          speedJob = addTags(from, { ...tags, title: tags.title || v.title || '' }, { cover: tags.more ? v.thumbnail : '', out: to });
          covered = await speedJob.promise.catch((e) => {
            if (e.cancelled || from !== to) throw e;
            return !tags.more;
          });
        });
      // Only the last step writes the saved file, over the download: when the app is closed during one, Resume finds
      // the download as it came and starts the steps again, instead of changing its speed twice.
      const stem = file.slice(0, file.length - path.extname(file).length);
      let from = file;
      for (const [i, step] of steps.entries()) {
        if (stopped) throw canceled();
        const to = i === steps.length - 1 ? `${stem}.${end}` : (work = `${stem}.step-tmp.${end}`);
        await step(from, to);
        from = to;
      }
      for (const f of [file, work])
        try {
          if (f && f !== from) fs.rmSync(f, { force: true });
        } catch {} // locked: it stays next to the saved file
      file = from;
      let cut = null;
      if (chapters.length > 1) {
        if (stopped) throw canceled();
        onProgress({ percent: 0, stage: 'Splitting into chapters' });
        speedJob = splitChapters(file, chapters, {
          dir, name, tmp: `${stem}.file-tmp.${end}`, speed, mp3: mp3 && { ...tags, title: tags.title || v.title || '' }, kept,
          onFile: (f) => (parts.push(path.join(dir, f)), note([f])),
          onProgress: (percent) => onProgress({ percent, stage: 'Splitting into chapters' }),
        });
        cut = await speedJob.promise;
        try {
          fs.rmSync(file, { force: true });
        } catch {} // locked: it stays next to them
        file = cut[0].file;
        onProgress({ percent: 1, stage: 'Finishing' });
      }
      const split = cut && { parts: cut };
      const actual = size ? (v.vertical ? size.width : size.height) : 0;
      const clip = !!opts.clip;
      const tag = speed !== 1 ? ` ${speed}x` : '';
      if (mp3) return { file, title: v.title, platform: v.site, format: 'mp3', quality: `MP3${tag}`, note: covered ? '' : 'The cover picture could not be loaded, so this MP3 has none.', clip, music: music && !silent, ...split };
      const srt = subs?.mode === 'srt'; // its subtitles are saved next to it (Android moves them too)
      // Clips (yt-dlp re-encodes at the cuts), re-timed and sharpened files are re-encoded as H.264.
      const reencoded = clip || speed !== 1 || !!sharpen;
      const got = size && { ...size, kbps: size.kbps || v.rates?.[size.id.replace(/-\d+$/, '')] || 0 }; // "play" has no bitrate of its own
      const r = { ...(version || sharpen ? resultOf(version || sharpen, got, actual, reencoded, mute) : p.result(q, actual)), clip };
      r.quality += tag;
      if (!reencoded && H265.test(size?.vcodec)) r.note = [r.note, 'This file uses H.265, which some players cannot open. VLC plays it.'].filter(Boolean).join(' ');
      if (silent) r.note = [r.note, 'This video has no sound, so there was no music to remove.'].filter(Boolean).join(' ');
      return { file, title: v.title, platform: v.site, format: 'mp4', ...r, muted: mute, music: music && !silent, srt, ...split };
    })
    .catch((e) => {
      // The ffmpeg step (speed, Remove sound, Sharpened, Remove music) was canceled, paused or failed: the
      // unprocessed file is not kept (Retry or Resume downloads it again).
      try {
        if (speedJob) for (const f of [file, work, ...parts]) if (f) fs.rmSync(f, { force: true });
        if (speedJob && subs?.mode === 'srt' && !before.has(`${base}.${subs.code}.srt`)) fs.rmSync(path.join(dir, `${base}.${subs.code}.srt`), { force: true }); // and its subtitles
      } catch {} // locked: it stays, and the error still says what went wrong
      if (pausing) throw Object.assign(new Error('Paused'), { paused: true });
      if (e.cancelled) cleanup(dir, marker, [...own, ...made()]);
      throw e;
    });
  // Pause stops yt-dlp but keeps the .part files, so running the same download again continues them. The app
  // offers no Pause during the ffmpeg step after the download, but quitting pauses: that step (and Remove music's
  // model process) is stopped too, so nothing keeps running after the app closes.
  const pause = () => {
    pausing = stopped = true;
    job.cancel();
    speedJob?.cancel();
  };
  const cancel = () => {
    stopped = true;
    job.cancel();
    speedJob?.cancel();
  };
  return { promise, cancel, pause, marker };
}

const infoOf = (url) => cache.get(url);

module.exports = { fetchInfo, fetchMore, download, cleanup, infoOf, stale, frameAt };
