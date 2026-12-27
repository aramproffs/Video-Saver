// TikTok photo posts (slideshows, photo stories). yt-dlp only gets their sound, so the slides come from
// the post's page data. Saved as numbered images in a folder named after the post (JPG or PNG; HD as
// TikTok sends them, Normal within 720x1280), as an MP4 with the post's sound (1080x1920 HD, 720x1280
// Normal; ffmpeg), or as the sound alone (MP3 with title and artist). Only the picked slides are used.
// Instagram and Facebook photo posts (instagram.js, facebook.js) are saved the same way; a carousel's
// videos are saved as they are, next to its images.
const fs = require('fs');
const path = require('path');
const http = require('./http');
const { readPost } = require('./tiktok-page');
const { runFfmpeg } = require('./ffmpeg');
const { sanitize, unique } = require('./filename');
const { levelFilter } = require('./loudness');
const { tiktokTitle, dayOf } = require('./title');
const { SHARPEN, asNamed } = require('./speed-args');
const { chosenTags, metaArgs, coverArgs } = require('./mp3-tags');

const SIZE = { hd: [1080, 1920], normal: [720, 1280] };

// Images that are no JPEG (Instagram sends some as WebP) are converted, even when saved "as sent".
// Meta's links name the format they send in stp ("dst-jpg", "dst-webp"), others in the file name.
function notJpeg(url) {
  const u = new URL(url);
  return /^(webp|png|heic|heif|avif|gif)$/i.test(u.searchParams.get('stp')?.match(/dst-([a-z]+)/)?.[1] || path.extname(u.pathname).slice(1));
}

// The slides (each a list of mirror URLs of the original image) and the sound of a post.
async function readSlideshow(url) {
  const item = await readPost(url);
  const images = (item.imagePost?.images || []).map((i) => i.imageURL?.urlList || []).filter((l) => l.length);
  if (!images.length) throw new Error('This post has no video.');
  const m = item.music;
  return {
    id: item.id,
    title: tiktokTitle(item.imagePost?.title) || tiktokTitle(item.desc),
    channel: item.author?.nickname || item.author?.uniqueId || '',
    user: item.author?.uniqueId || '',
    day: dayOf(item.createTime),
    images,
    sound: m?.playUrl ? { url: m.playUrl, title: m.title || '', artist: m.authorName || '', duration: m.duration || 0 } : null,
  };
}

async function saveImage(urls, file, signal) {
  for (const [i, url] of urls.entries()) {
    try {
      return await http.save(url, file, undefined, signal);
    } catch (e) {
      if (signal.aborted || i === urls.length - 1) throw e; // otherwise try the next mirror
    }
  }
}

// Each slide shown its own seconds (secs[i]), fitted into W x H on black (sharpened after the scale); the sound
// loops to the end.
function videoArgs(files, sound, secs, length, [W, H], sharpen) {
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease,${sharpen ? `${SHARPEN},` : ''}pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p`;
  const graph = `${files.map((_, i) => `[${i}:v]${fit}[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}concat=n=${files.length}:v=1:a=0[v]`;
  return [
    ...files.flatMap((f, i) => ['-loop', '1', '-framerate', '30', '-t', String(secs[i]), ...asNamed(f), '-i', f]),
    ...(sound ? ['-stream_loop', '-1', '-i', sound] : []),
    '-filter_complex', graph, '-map', '[v]',
    ...(sound ? ['-map', `${files.length}:a`, '-c:a', 'aac', '-b:a', '192k'] : []),
    '-t', String(length), '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart',
  ];
}

// One slide as PNG and/or smaller (Normal: within 720x1280, never enlarged) or sharpened; JPG at high quality.
const [NW, NH] = SIZE.normal;
const imageArgs = (raw, normal, png, sharpen) => {
  const vf = [normal && `scale=w='min(${NW},iw)':h='min(${NH},ih)':force_original_aspect_ratio=decrease`, sharpen && SHARPEN].filter(Boolean);
  return ['-i', raw, '-frames:v', '1', ...(vf.length ? ['-vf', vf.join(',')] : []), ...(png ? [] : ['-q:v', '2'])];
};

// level: the filter that brings it to the usual volume (loudness.js), '' for none.
const mp3Args = (sound, tags, cover, level = '') => ['-i', sound, ...(cover ? ['-i', cover, '-map', '0:a:0', ...coverArgs(1)] : ['-vn']), ...(level ? ['-filter:a', level] : []), '-c:a', 'libmp3lame', '-b:a', '192k', ...metaArgs(tags)];

const stopError = (paused) => Object.assign(new Error(paused ? 'Paused' : 'Download canceled.'), paused ? { paused: true } : { cancelled: true });

// opts: { base (a resumed job's name), slideshow: 'images' | 'video' | 'mp3', seconds, times, mute, name, quality: 'hd' | 'normal' | 'sharpen' (HD's, sharpened),
// imageFormat: 'jpg' | 'png', pick: slide indexes (all when missing), ranges: for a list's photo posts instead,
// [[from, to], ...] by slide number }. Same shape as a video download.
// A video shows each slide for seconds (1 to 10), or for its own seconds from times: [[from, to, seconds], ...]
// by the post's slide numbers, a later entry winning; mute leaves the sound out.
// TikTok sound pages use the MP3 path with no images.
function downloadSlideshow(s, opts, dir, onProgress) {
  const mode = ['video', 'mp3'].includes(opts.slideshow) ? opts.slideshow : 'images';
  const normal = opts.quality === 'normal' || Number(opts.quality) < 1080; // a list of links may bring a resolution
  const sharpen = opts.quality === 'sharpen';
  const img = opts.imageFormat === 'png' ? 'png' : 'jpg';
  // Each picked slide keeps its number in the post as its file name; `video`: a carousel's video file.
  const slides = s.images.map((urls, i) => ({ urls, n: i + 1, video: s.videos?.[i] || '' })).filter(({ n }) => (Array.isArray(opts.pick) ? opts.pick.includes(n - 1) : !opts.ranges || opts.ranges.some(([from, to]) => n >= from && n <= to)));
  if (mode !== 'mp3' && !slides.length) throw new Error(opts.ranges ? 'This photo post has none of the slides you chose.' : 'Select at least one image to download.');
  // A story, one-photo post or one picked slide is one item: one image (not a folder), a video as long as its sound.
  const single = slides.length === 1;
  const what = s.story ? 'Story' : single ? 'Photo' : 'Slideshow';
  const videos = mode === 'images' && slides.some((x) => x.video); // saved as MP4 files with the images
  const perSlide = Math.min(10, Math.max(1, Number(opts.seconds) || 3));
  const secsOf = (n) => (opts.times || []).reduce((own, [from, to, t]) => (n >= from && n <= to && t >= 0.5 && t <= 60 ? t : own), perSlide);
  // One image lasts as long as its sound; without it (none, or Remove sound), Seconds per slide.
  const secs = single && s.sound?.duration && !opts.mute ? [s.sound.duration] : slides.map(({ n }) => secsOf(n));
  const total = Math.round(secs.reduce((sum, t) => sum + t, 0) * 10) / 10;
  const ext = { images: single ? (videos ? 'mp4' : img) : '', video: 'mp4', mp3: 'mp3' }[mode];
  const convert = mode === 'images' && (normal || sharpen || img === 'png'); // else JPEGs are saved as sent
  if (mode === 'mp3' && !s.sound) throw new Error('This slideshow has no sound.');
  const targetOf = (name) => path.join(dir, ext ? `${name}.${ext}` : name);
  const workOf = (name) => path.join(dir, `${name}.slides-tmp`); // downloads and sound for ffmpeg, removed at the end
  // A resumed one keeps its name and starts over, unless something else has that name. The images the app left in its
  // folder when it stopped (the work folder is still there) go first.
  if (!ext && opts.base && fs.existsSync(workOf(opts.base)) && fs.existsSync(targetOf(opts.base))) {
    try {
      for (const f of fs.readdirSync(targetOf(opts.base))) if (/^\d{2,}\.(jpg|png|mp4)$/.test(f)) fs.rmSync(path.join(targetOf(opts.base), f), { force: true });
      fs.rmdirSync(targetOf(opts.base)); // only an empty one
    } catch {}
  }
  // The custom name or the title alone, with (1), (2) when it is taken.
  const base = opts.base && !fs.existsSync(targetOf(opts.base)) ? opts.base : unique(dir, sanitize(opts.name || '') || sanitize(s.title, 100) || s.id, ext);
  const target = targetOf(base);
  const work = workOf(base);
  const fresh = !fs.existsSync(target); // a stopped download removes only a folder it made itself
  let stop = null;
  const halted = new AbortController(); // a cancel also stops the file being downloaded
  let ff = null;

  // A slide as TikTok sends it, or through ffmpeg (from the work folder) for PNG, Normal or Sharpened, or when it is
  // no JPEG; a carousel's video (in images mode) as it is.
  async function saveSlide({ urls, video }, file) {
    if (videos && video) return http.save(video, file, undefined, halted.signal);
    const sent = convert || notJpeg(urls[0]) ? [] : urls.filter((u) => !notJpeg(u));
    if (sent.length) {
      try {
        return await saveImage(sent, file, halted.signal);
      } catch (e) {
        if (stop || sent.length === urls.length) throw stop || e; // else the mirrors in another format, converted
      }
    }
    const name = path.basename(file);
    const raw = path.join(work, `${name}.download`);
    await saveImage(urls, raw, halted.signal);
    if (stop) throw stop;
    ff = runFfmpeg(imageArgs(raw, convert && normal, convert && img === 'png', convert && sharpen), { tmp: path.join(work, `tmp-${name}`), file, seconds: 0, error: 'Could not save the images.' });
    await ff.promise.catch((e) => Promise.reject(stop || e));
    fs.rmSync(raw, { force: true });
  }

  async function saveSlides(folder, share, ext) {
    fs.mkdirSync(folder, { recursive: true });
    const files = [];
    for (const [i, slide] of slides.entries()) {
      if (stop) throw stop;
      const file = path.join(folder, `${String(slide.n).padStart(2, '0')}.${videos && slide.video ? 'mp4' : ext}`);
      if (!fs.existsSync(file)) await saveSlide(slide, file);
      files.push(file);
      onProgress({ percent: ((i + 1) / slides.length) * share, stage: 'Downloading slides' });
    }
    return files;
  }

  async function render(args, seconds, from, stage) {
    if (stop) throw stop;
    ff = runFfmpeg(args, { tmp: path.join(work, `out.${ext}`), file: target, seconds, onProgress: (p) => onProgress({ percent: from + p * (1 - from), stage }), error: 'Could not make the slideshow file.' });
    await ff.promise.catch((e) => Promise.reject(stop || e));
  }

  const promise = (async () => {
    let size = 0;
    fs.mkdirSync(work, { recursive: true });
    if (mode === 'images' && single) {
      onProgress({ percent: 0, stage: videos ? 'Downloading video' : 'Downloading image' });
      await saveSlide(slides[0], target);
    } else if (mode === 'images') {
      const files = await saveSlides(target, 1, img);
      size = files.reduce((n, f) => n + fs.statSync(f).size, 0);
    } else {
      const sound = s.sound && path.join(work, 'sound');
      if (mode === 'video') {
        const files = await saveSlides(work, 0.4, 'jpg');
        const audio = opts.mute ? null : sound; // Remove sound: a silent video
        if (audio) await http.save(s.sound.url, audio, undefined, halted.signal);
        await render(videoArgs(files, audio, secs, total, SIZE[normal ? 'normal' : 'hd'], sharpen), total, 0.5, 'Making video');
      } else {
        onProgress({ percent: 0, stage: 'Downloading sound' });
        await http.save(s.sound.url, sound, undefined, halted.signal);
        // Its cover: the first slide, or the sound's own picture; without one when that cannot be loaded or read.
        const tags = chosenTags(s.sound, opts.tags, !s.images.length);
        const links = !tags.more ? [] : s.images[0] || [s.cover].filter(Boolean);
        const cover = links.length ? await saveImage(links, path.join(work, 'cover'), halted.signal).then(() => path.join(work, 'cover'), () => '') : '';
        if (opts.loud) ff = levelFilter(sound);
        const level = opts.loud ? await ff.promise : '';
        const make = (picture) => render(mp3Args(sound, { ...tags, title: tags.title || s.title }, picture, level), s.sound.duration, 0.5, 'Converting to MP3');
        await (cover ? make(cover).catch((e) => (stop ? Promise.reject(e) : make(''))) : make(''));
      }
    }
    if (stop) throw stop; // canceled or paused during the last file: nothing is kept
    fs.rmSync(work, { recursive: true, force: true });
    onProgress({ percent: 1, stage: 'Finishing' });
    // One video of a carousel is a "post video"; several items with videos are "files". Sharpened says so
    // ("Sharpened photo", "9 sharpened images").
    const named = (w) => (sharpen ? `Sharpened ${w.toLowerCase()}` : w);
    const quality = { images: single ? (videos ? 'Post' : named(what)) : `${slides.length} ${sharpen ? 'sharpened ' : ''}${videos ? 'files' : 'images'}`, video: named(what), mp3: s.images.length ? `MP3 ${what}` : 'MP3' }[mode];
    const note = mode === 'video' && !s.sound ? `This ${what.toLowerCase()} has no sound, so the video is silent.` : '';
    return { file: target, title: s.title, platform: s.site || 'TikTok', format: { images: single ? (videos ? 'mp4' : 'image') : 'slideshow', video: 'mp4', mp3: 'mp3' }[mode], quality, note, clip: false, size, muted: mode === 'video' && !!opts.mute };
  })().catch((e) => {
    // Pause too starts over on Resume (a few MB), and so does a failed try (a retry would otherwise save a
    // second copy next to it), so nothing half-done stays behind.
    try {
      fs.rmSync(work, { recursive: true, force: true });
      if (fresh) fs.rmSync(target, { recursive: true, force: true });
    } catch {} // locked: it stays, and the error still says what went wrong
    throw stop || e;
  });

  const halt = (paused) => {
    stop = stopError(paused);
    halted.abort();
    ff?.cancel();
  };
  return { promise, cancel: () => halt(false), pause: () => halt(true), marker: base };
}

module.exports = { readSlideshow, downloadSlideshow };
