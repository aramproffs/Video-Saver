// Files on this device (Settings > Accessibility: the Files button in place of Paste): a video, picture or sound, read with
// ffmpeg (`probe`) and saved again into the save folder by one ffmpeg run; the file itself is never changed. A video:
// MP4 as it is (Original: its picture copied when MP4 can hold it) or sharpened like TikTok's Sharpened and Sharpened
// CRF 20 (speed-args.js), at another speed, as a clip, without sound or without music (music-remover.js); MP3; or its middle frame as JPG or PNG
// (Thumbnail). A sound: MP3 (speed, clip) or its cover picture. A picture: JPG or PNG, as it is or sharpened.
// Info, results and errors have the shape of a download's (index.js).
const fs = require('fs');
const path = require('path');
const { runFfmpeg, probe, frame } = require('./ffmpeg');
const { removeMusic } = require('./music-remover');
const { sanitize, unique } = require('./filename');
const { SHARPEN, SHARPENED, EVEN, tempo } = require('./speed-args');
const { encodedBytes } = require('./sizes');

const MISSING = 'This file was moved or deleted. Choose it again with Files.';
const UNREADABLE = 'This file is not a video, picture or sound Media Saver can read.';
const NO_SOUND = 'This video has no sound to save as MP3.';
const NO_PICTURE = 'This file has no picture to save.';
const NO_MUSIC = 'This video has no sound to remove the music from.';
const FAILED = 'Could not save this file.';
const NAMES = { sharpen: 'Sharpened', sharpen20: 'Sharpened CRF 20' };
const THUMB = "scale=w='min(480,iw)':h='min(480,ih)':force_original_aspect_ratio=decrease"; // the preview's picture, small
// A JPG has no transparency: a see-through picture gets a white background.
const ALPHA = /^(rgba|bgra|argb|abgr|pal8|ya\d|yuva|gbrap|rgba64|bgra64)/;
const ON_WHITE = 'format=rgba,split[a][b];[a]drawbox=color=white:thickness=fill:replace=1[w];[w][b]overlay=format=auto';

// The path behind a file: link ("file:///C:/..." is C:\... on Windows; a network share keeps its server).
function pathOf(url) {
  const u = new URL(url);
  const p = decodeURIComponent(u.pathname);
  if (u.host) return `\\\\${u.host}${p.replace(/\//g, '\\')}`;
  return /^\/[a-z]:/i.test(p) ? p.slice(1).replace(/\//g, '\\') : p;
}

// What ffmpeg says about the file: container, length, overall bitrate, its first picture (a cover picture apart),
// its first sound, and the codec of each sound and subtitle track.
function parse(text) {
  const time = text.match(/Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/);
  const lines = text.split(/\r?\n/);
  const streams = lines.filter((l) => /^\s*Stream #0:/.test(l));
  const video = streams.find((l) => / Video: /.test(l) && !/\(attached pic\)/.test(l));
  const audio = streams.find((l) => / Audio: /.test(l));
  const coverLine = streams.find((l) => /\(attached pic\)/.test(l));
  // A phone's portrait video is stored on its side with a rotation (in the lines under its stream): its size is
  // given as it is shown.
  const after = video ? lines.slice(lines.indexOf(video) + 1) : [];
  const end = after.findIndex((l) => /^\s*Stream #/.test(l));
  const rotation = Number((end < 0 ? after : after.slice(0, end)).join('\n').match(/rotation of (-?[\d.]+) degrees/)?.[1]) || 0;
  const turned = Math.abs(Math.round(rotation)) % 180 === 90;
  const size = video?.match(/, (\d+)x(\d+)/);
  return {
    container: text.match(/Input #0, (.+?), from /)?.[1] || '',
    duration: time ? time[1] * 3600 + time[2] * 60 + Number(time[3]) : 0,
    bitrate: Number(text.match(/Duration: .*?bitrate: (\d+) kb\/s/)?.[1]) || 0,
    vcodec: video?.match(/ Video: (\w+)/)?.[1] || '',
    pix: video?.match(/ Video: [^,]*, (\w+)/)?.[1] || '',
    width: Number(size?.[turned ? 2 : 1]) || 0,
    height: Number(size?.[turned ? 1 : 2]) || 0,
    acodec: audio?.match(/ Audio: (\w+)/)?.[1] || '',
    audios: streams.flatMap((l) => l.match(/ Audio: (\w+)/)?.[1] || []),
    subs: streams.flatMap((l) => l.match(/ Subtitle: (\w+)/)?.[1] || []),
    abr: Number(audio?.match(/ (\d+) kb\/s/)?.[1]) || 0,
    titled: /^ {4}title\s*:\s*\S/m.test(text.slice(0, text.search(/^\s*Stream #/m) >>> 0)), // the file's own title tag
    cover: !!coverLine,
    coverCodec: coverLine?.match(/ Video: (\w+)/)?.[1] || '',
  };
}

// Whether MP4 can hold the picture as it is. An H.264 one that is not 8-bit 4:2:0 (High 4:2:2, 4:4:4, 10) it can, but
// most players cannot open it.
const fitsMp4 = ({ vcodec, pix }) => /^(h264|hevc|av1|vp9|mpeg4)$/.test(vcodec) && (vcodec !== 'h264' || /^yuvj?420p$/.test(pix));

// The sound tracks (copied when MP4 can hold them) and text subtitles of the first input, for an MP4 of it.
function tracksArgs({ audios, subs }) {
  const sounds = audios.map((codec, i) => [codec, i]).filter(([codec]) => codec !== 'none');
  const texts = subs.map((codec, i) => [codec, i]).filter(([codec]) => /^(subrip|srt|ass|ssa|webvtt|mov_text|text)$/.test(codec));
  return [
    ...sounds.flatMap(([, i]) => ['-map', `0:a:${i}`]),
    ...sounds.flatMap(([codec], n) => (/^(aac|mp3|alac)$/.test(codec) ? [`-c:a:${n}`, 'copy'] : [`-c:a:${n}`, 'aac', `-b:a:${n}`, '192k'])),
    ...texts.flatMap(([, i]) => ['-map', `0:s:${i}`]),
    ...(texts.length ? ['-c:s', 'mov_text'] : []),
  ];
}

// The ffmpeg options that make a downloaded file (a WebM, MKV...) an MP4: its picture copied when MP4 can hold it.
async function mp4Args(file) {
  const p = parse(await probe(file));
  const picture = fitsMp4(p) ? ['-c:v', 'copy', ...(p.vcodec === 'hevc' ? ['-tag:v', 'hvc1'] : [])] : ['-filter:v', EVEN, '-c:v', 'libx264', ...SHARPENED.sharpen];
  return ['-i', file, '-map', '0:V:0', ...picture, ...tracksArgs(p), '-movflags', '+faststart'];
}

// A picture is an image file, or a single frame with no length; a sound has no picture but its cover.
// A browser's recording (WebM, MKV) or a live stream's file may not say its length: still a video.
const mediaOf = (p) => (p.vcodec ? (/_pipe$|^image2$/.test(p.container) || (!p.duration && !/matroska|webm|flv|mpegts|h264|hevc/.test(p.container)) ? 'image' : 'video') : p.acodec ? 'audio' : '');

// Bytes of a Sharpened encode ('sharpen' or 'sharpen20') of the whole video, from a test encode of 8 seconds from
// its middle (about one x264 keyframe interval, so its keyframe weighs as in the whole; 4 above 1080p, which take
// longer); 0 when ffmpeg gives no figure.
async function measure(file, p, seconds, sharpen) {
  const span = Math.min(seconds, p.width * p.height > 1920 * 1080 ? 4 : 8);
  const text = await probe(file, ['-ss', String(Math.max(0, seconds / 2 - span / 2)), '-t', String(span)], ['-map', '0:V:0', '-an', '-vf', `${SHARPEN},${EVEN}`, '-c:v', 'libx264', ...SHARPENED[sharpen], '-f', 'null', '-']);
  const kb = Number(text.match(/video:(\d+)(?:kB|KiB)/)?.[1]);
  return kb > 0 && span > 0 ? (kb * 1024 * seconds) / span : 0;
}

// One picture of a video on this device at a time in seconds, small, for the clip bar; '' when there is none.
const frameAt = (url, seconds) => frame(pathOf(url), ['-ss', String(Math.max(0, seconds)), '-i', pathOf(url), '-map', '0:V:0', '-frames:v', '1', '-vf', "scale=w='min(320,iw)':h='min(180,ih)':force_original_aspect_ratio=decrease", '-q:v', '5']);

// { v: what download needs (the cache entry), info: what the page shows } for a file: link.
async function readLocal(url) {
  const file = pathOf(url);
  const text = await probe(file);
  if (/No such file or directory/i.test(text)) throw new Error(MISSING);
  const p = parse(text);
  const media = mediaOf(p);
  if (!media) throw new Error(UNREADABLE);
  const title = path.basename(file).replace(/\.[^.]+$/, '') || 'File';
  const seconds = media === 'image' ? 0 : p.duration;
  const option = (id, label, video) => ({ id, label, available: !video || media === 'video', reason: 'for videos only' });
  const qualities = media === 'audio' ? [] : [option('original', 'Original'), option('sharpen', 'Sharpened'), option('sharpen20', 'Sharpened CRF 20', true)];
  // Sizes for the quality and Download buttons (size-estimate.js), from ffmpeg's bitrates and sizes.js's encode model.
  const f = { vcodec: p.vcodec, acodec: p.acodec || 'none', width: p.width, height: p.height, filesize: p.bitrate * 125 * seconds, abr: p.abr };
  const audio = p.abr * 125 * seconds;
  // A video's encodes are measured on a few seconds from its middle: the model misses how much a video moves (a
  // still one came out at 40% of it). The clip (p12) and speed change (p20) estimates follow by the same factor.
  const model = { s12: encodedBytes(f, seconds, 's12'), s20: encodedBytes(f, seconds, 's20') };
  const [s12, s20] = media === 'video' ? await Promise.all([measure(file, p, seconds, 'sharpen'), measure(file, p, seconds, 'sharpen20')]) : [0, 0];
  const sizes = {
    mp3: seconds * 24000,
    mp3copy: p.acodec === 'mp3' ? audio : 0, // an MP3 at normal speed is copied as it is
    original: { size: f.filesize, audio, p12: encodedBytes(f, seconds, 'p12') * (s12 && model.s12 ? s12 / model.s12 : 1), p20: encodedBytes(f, seconds, 'p20') * (s20 && model.s20 ? s20 / model.s20 : 1) },
    sharpen: { s: s12 || model.s12, audio },
    sharpen20: { s: s20 || model.s20, audio },
  };
  const short = Math.min(p.width, p.height); // the resolution, as the app names it (1080p)
  const channel = { video: `Video file, ${p.width}×${p.height}`, image: `Picture, ${p.width}×${p.height}`, audio: 'Sound file' }[media];
  // The preview and history thumbnail: the middle frame (as Thumbnail saves it), the picture or a sound's cover.
  const thumbnail = media === 'audio' && !p.cover ? '' : await frame(file, [...(media === 'video' ? ['-ss', String(seconds / 2)] : []), '-i', file, '-map', media === 'audio' ? '0:v:0' : '0:V:0', '-frames:v', '1', '-vf', media === 'image' && ALPHA.test(p.pix) ? `${THUMB},${ON_WHITE}` : THUMB, '-q:v', '4']);
  const v = { kind: 'file', id: file, key: 'file', file, media, title, duration: seconds, short, vcodec: p.vcodec, pix: p.pix, acodec: p.acodec, audios: p.audios, subs: p.subs, cover: p.cover, coverCodec: p.coverCodec, titled: p.titled, site: 'File', thumbnail };
  const info = { kind: 'file', url, id: file, platform: 'file', media, title, channel, duration: seconds, thumbnail, ratio: p.height ? p.width / p.height : 0, qualities, audioOnly: media === 'audio', noPicture: media === 'audio' && !p.cover, sizes }; // no subtitles: their box stays hidden
  return { v, info };
}

// opts as for a download: format ('mp4', 'mp3' or 'image': a picture file, a video's frame or a sound's cover),
// quality ('original', 'sharpen', 'sharpen20'), imageFormat, name, base (a resumed job's name), clip, speed, mute,
// music and musicReset (Remove music, after the save; a failure removes the saved file).
// Pause stops ffmpeg; Resume starts over.
function saveLocal(v, opts, dir, onProgress) {
  const picture = v.media === 'image' || opts.format === 'image';
  const mp3 = !picture && (v.media === 'audio' || opts.format === 'mp3');
  const png = opts.imageFormat === 'png';
  const ext = picture ? (png ? 'png' : 'jpg') : mp3 ? 'mp3' : 'mp4';
  // Sharpened: a video's MP4 (both settings), a picture file or a thumbnail (no CRF for a picture).
  const sharpen = (picture ? opts.quality === 'sharpen' : !mp3 && SHARPENED[opts.quality]) ? opts.quality : '';
  const speed = picture ? 1 : Number(opts.speed) || 1;
  const clip = picture ? null : opts.clip || null;
  const mute = !picture && !mp3 && !!opts.mute;
  const music = !picture && !mute && !!opts.music;
  if (mp3 && !v.acodec) throw new Error(NO_SOUND);
  if (music && !v.acodec) throw new Error(NO_MUSIC);
  if (picture && v.media === 'audio' && !v.cover) throw new Error(NO_PICTURE);
  const base = opts.base || unique(dir, sanitize(opts.name || '') || sanitize(v.title) || 'File', ext);
  const target = path.join(dir, `${base}.${ext}`);
  const seconds = ((clip ? clip.end - clip.start : v.duration) || 0) / speed;
  const seek = clip ? ['-ss', String(clip.start), '-to', String(clip.end)] : picture && v.media === 'video' ? ['-ss', String(v.duration / 2)] : [];

  let output;
  if (picture) {
    // One picture, copied as it is when nothing changes it (a JPG kept as JPG, a PNG as PNG); JPG at high quality.
    const same = !sharpen && v.media === 'image' && v.vcodec === (png ? 'png' : 'mjpeg');
    const filters = [!png && v.media === 'image' && ALPHA.test(v.pix) && ON_WHITE, sharpen && SHARPEN].filter(Boolean);
    output = ['-map', v.media === 'audio' ? '0:v:0' : '0:V:0', '-frames:v', '1', ...(same ? ['-c', 'copy'] : [...(filters.length ? ['-vf', filters.join(',')] : []), ...(png ? [] : ['-q:v', '2'])])];
  } else if (mp3) {
    // The first sound at 192 kbps; an MP3 at normal speed is copied as it is. A sound file's cover picture stays
    // (as the MP3's, JPEG unless it is a JPEG or PNG already).
    const copy = v.acodec === 'mp3' && speed === 1;
    const cover = v.media === 'audio' && v.cover ? ['-map', '0:v:0', '-c:v', /^(mjpeg|png)$/.test(v.coverCodec) ? 'copy' : 'mjpeg', '-disposition:v:0', 'attached_pic', '-id3v2_version', '3'] : ['-vn'];
    output = ['-map', '0:a:0', ...cover, ...(v.titled ? [] : ['-metadata', `title=${v.title}`]), ...(copy ? ['-c:a', 'copy'] : [...(speed !== 1 ? ['-filter:a', tempo(speed)] : []), '-c:a', 'libmp3lame', '-b:a', '192k'])];
  } else {
    // The picture copied when MP4 can hold it and nothing changes it, else encoded as the app's downloads are
    // (speed-args.js): a Sharpened setting, CRF 20 for a speed change, near lossless for a clip or another codec.
    // Every sound track and text subtitles are kept; at another speed the first sound alone (subtitles would not match).
    const filters = [sharpen && SHARPEN, speed !== 1 && `setpts=PTS/${speed}`].filter(Boolean);
    const encode = filters.length > 0 || !!clip || !fitsMp4(v);
    const x264 = SHARPENED[sharpen] || (speed !== 1 ? SHARPENED.sharpen20 : SHARPENED.sharpen);
    const audios = mute ? [] : v.audios;
    const sound = speed !== 1 ? (audios.length ? ['-map', '0:a:0', '-filter:a', tempo(speed), '-c:a', 'aac', '-b:a', '192k'] : []) : tracksArgs({ audios, subs: v.subs });
    // A copied H.265 picture is tagged hvc1, as Apple's players need (an MKV's is hev1).
    const frames = encode ? ['-filter:v', [...filters, EVEN].join(','), '-c:v', 'libx264', ...x264] : ['-c:v', 'copy', ...(v.vcodec === 'hevc' ? ['-tag:v', 'hvc1'] : [])];
    output = ['-map', '0:V:0', ...frames, ...sound, '-movflags', '+faststart'];
  }

  const stage = sharpen ? 'Sharpening' : speed !== 1 ? 'Changing speed' : picture ? 'Saving picture' : 'Converting';
  onProgress({ percent: 0, stage });
  let pausing = false;
  const job = runFfmpeg([...seek, '-i', v.file, ...output], { tmp: path.join(dir, `${base}.file-tmp.${ext}`), file: target, seconds, onProgress: (percent) => onProgress({ percent, stage }), error: FAILED });
  const tag = speed !== 1 ? ` ${speed}x` : '';
  const res = v.short ? `${v.short}p` : '';
  const quality = picture
    ? v.media === 'image' ? (sharpen ? 'Sharpened picture' : 'Picture') : sharpen ? 'Sharpened thumbnail' : 'Image' // a video's frame or a sound's cover: "Saved thumbnail"
    : mp3 ? `MP3${tag}` : `${sharpen ? `${NAMES[sharpen]}${res ? ` (${res})` : ''}` : res || 'Original'}${tag}`;
  let step = job;
  const promise = job.promise
    .then(async () => {
      if (music) {
        step = removeMusic(target, { seconds, reset: !!opts.musicReset, onProgress });
        await step.promise.catch((e) => {
          try {
            fs.rmSync(target, { force: true });
          } catch {} // locked: it stays, and the error still says what went wrong
          throw e;
        });
      }
      onProgress({ percent: 1, stage: 'Finishing' });
      return { file: target, title: v.title, platform: v.site, format: picture ? 'image' : mp3 ? 'mp3' : 'mp4', quality, note: '', clip: !!clip, muted: mute, music };
    })
    .catch((e) => {
      throw pausing ? Object.assign(new Error('Paused'), { paused: true }) : e;
    });
  return { promise, cancel: () => step.cancel(), pause: () => ((pausing = true), step.cancel()), marker: base };
}

module.exports = { readLocal, saveLocal, mp4Args, frameAt };
