// TikTok photo posts (slideshows, photo stories). yt-dlp only gets their sound, so the slides come from
// the post's page data. Saved as numbered images in a folder named after the post (JPG or PNG; HD as
// TikTok sends them, Normal within 720x1280), as an MP4 with the post's sound (1080x1920 HD, 720x1280
// Normal; ffmpeg), or as the sound alone (MP3 with title and artist). Only the picked slides are used.
const fs = require('fs');
const path = require('path');
const http = require('./http');
const { readPost } = require('./tiktok-page');
const { runFfmpeg } = require('./ffmpeg');
const { sanitize, unique } = require('./filename');
const { tiktokTitle } = require('./title');

const SIZE = { hd: [1080, 1920], normal: [720, 1280] };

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
    images,
    sound: m?.playUrl ? { url: m.playUrl, title: m.title || '', artist: m.authorName || '', duration: m.duration || 0 } : null,
  };
}

async function saveImage(urls, file) {
  for (const [i, url] of urls.entries()) {
    try {
      return await http.save(url, file);
    } catch (e) {
      if (i === urls.length - 1) throw e; // otherwise try the next mirror
    }
  }
}

// Each slide shown `secs` seconds, fitted into W x H on black; the sound loops to the end.
function videoArgs(files, sound, secs, [W, H]) {
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p`;
  const graph = `${files.map((_, i) => `[${i}:v]${fit}[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}concat=n=${files.length}:v=1:a=0[v]`;
  return [
    ...files.flatMap((f) => ['-loop', '1', '-framerate', '30', '-t', String(secs), '-i', f]),
    ...(sound ? ['-stream_loop', '-1', '-i', sound] : []),
    '-filter_complex', graph, '-map', '[v]',
    ...(sound ? ['-map', `${files.length}:a`, '-c:a', 'aac', '-b:a', '192k'] : []),
    '-t', String(files.length * secs), '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart',
  ];
}

// One slide as PNG and/or smaller (Normal: within 720x1280, never enlarged); JPG at high quality.
const [NW, NH] = SIZE.normal;
const imageArgs = (raw, normal, png) => ['-i', raw, '-frames:v', '1', ...(normal ? ['-vf', `scale=w='min(${NW},iw)':h='min(${NH},ih)':force_original_aspect_ratio=decrease`] : []), ...(png ? [] : ['-q:v', '2'])];

const mp3Args = (sound, s) => ['-i', sound, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-id3v2_version', '3', '-metadata', `title=${s.sound.title}`, '-metadata', `artist=${s.sound.artist}`];

const stopError = (paused) => Object.assign(new Error(paused ? 'Paused' : 'Download canceled.'), paused ? { paused: true } : { cancelled: true });

// opts: { slideshow: 'images' | 'video' | 'mp3', seconds, name, quality: 'hd' | 'normal', imageFormat:
// 'jpg' | 'png', pick: slide indexes (all when missing) }. Same shape as a video download.
// TikTok sound pages use the MP3 path with no images.
function downloadSlideshow(s, opts, dir, onProgress) {
  const mode = ['video', 'mp3'].includes(opts.slideshow) ? opts.slideshow : 'images';
  const normal = opts.quality === 'normal';
  const img = opts.imageFormat === 'png' ? 'png' : 'jpg';
  // Each picked slide keeps its number in the post as its file name.
  const slides = s.images.map((urls, i) => ({ urls, n: i + 1 })).filter(({ n }) => !Array.isArray(opts.pick) || opts.pick.includes(n - 1));
  if (mode !== 'mp3' && !slides.length) throw new Error('Select at least one image to download.');
  // A story, one-photo post or one picked slide is one item: one image (not a folder), a video as long as its sound.
  const single = slides.length === 1;
  const what = s.story ? 'Story' : single ? 'Photo' : 'Slideshow';
  const secs = single && s.sound?.duration ? s.sound.duration : Math.min(10, Math.max(1, Number(opts.seconds) || 3));
  const ext = { images: single ? img : '', video: 'mp4', mp3: 'mp3' }[mode];
  const convert = mode === 'images' && (normal || img === 'png'); // else the images are saved as TikTok sends them
  if (mode === 'mp3' && !s.sound) throw new Error('This slideshow has no sound.');
  // The custom name or the title alone, with (1), (2) when it is taken.
  const base = unique(dir, sanitize(opts.name || '') || sanitize(s.title).slice(0, 100) || s.id, ext);
  const target = path.join(dir, ext ? `${base}.${ext}` : base);
  const work = path.join(dir, `${base}.slides-tmp`); // downloads and sound for ffmpeg, removed at the end
  const fresh = !fs.existsSync(target); // a stopped download removes only a folder it made itself
  let stop = null;
  let ff = null;

  // A slide as TikTok sends it, or through ffmpeg (from the work folder) for PNG or Normal.
  async function saveSlide(urls, file) {
    if (!convert) return saveImage(urls, file);
    const name = path.basename(file);
    const raw = path.join(work, `${name}.download`);
    await saveImage(urls, raw);
    if (stop) throw stop;
    ff = runFfmpeg(imageArgs(raw, normal, img === 'png'), { tmp: path.join(work, `tmp-${name}`), file, seconds: 0, error: 'Could not save the images.' });
    await ff.promise.catch((e) => Promise.reject(stop || e));
    fs.rmSync(raw, { force: true });
  }

  async function saveSlides(folder, share, ext) {
    fs.mkdirSync(folder, { recursive: true });
    const files = [];
    for (const [i, { urls, n }] of slides.entries()) {
      if (stop) throw stop;
      const file = path.join(folder, `${String(n).padStart(2, '0')}.${ext}`);
      if (!fs.existsSync(file)) await saveSlide(urls, file);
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
      onProgress({ percent: 0, stage: 'Downloading image' });
      await saveSlide(slides[0].urls, target);
    } else if (mode === 'images') {
      const files = await saveSlides(target, 1, img);
      size = files.reduce((n, f) => n + fs.statSync(f).size, 0);
    } else {
      const sound = s.sound && path.join(work, 'sound');
      if (mode === 'video') {
        const files = await saveSlides(work, 0.4, 'jpg');
        if (sound) await http.save(s.sound.url, sound);
        await render(videoArgs(files, sound, secs, SIZE[normal ? 'normal' : 'hd']), files.length * secs, 0.5, 'Making video');
      } else {
        onProgress({ percent: 0, stage: 'Downloading sound' });
        await http.save(s.sound.url, sound);
        await render(mp3Args(sound, s), s.sound.duration, 0.5, 'Converting to MP3');
      }
    }
    fs.rmSync(work, { recursive: true, force: true });
    onProgress({ percent: 1, stage: 'Finishing' });
    const quality = { images: single ? what : `${slides.length} images`, video: what, mp3: s.images.length ? `MP3 ${what}` : 'MP3' }[mode];
    const note = mode === 'video' && !s.sound ? `This ${what.toLowerCase()} has no sound, so the video is silent.` : '';
    return { file: target, title: s.title, platform: 'TikTok', format: { images: single ? 'image' : 'slideshow', video: 'mp4', mp3: 'mp3' }[mode], quality, note, clip: false, size };
  })().catch((e) => {
    // Pause too starts over on Resume (a few MB), so nothing half-done stays behind.
    if (e.cancelled || e.paused) {
      fs.rmSync(work, { recursive: true, force: true });
      if (mode === 'images' && fresh) fs.rmSync(target, { recursive: true, force: true });
    }
    throw e;
  });

  const halt = (paused) => {
    stop = stopError(paused);
    ff?.cancel();
  };
  return { promise, cancel: () => halt(false), pause: () => halt(true), marker: base };
}

module.exports = { readSlideshow, downloadSlideshow };
