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
const { sanitize, unique, keepsName } = require('./filename');
const { SHARPEN, SHARPENED, EVEN, SQUARE, GIF, tempo, retime, fadeFilter, asNamed, startAt } = require('./speed-args');
const { lookFilter } = require('./look');
const { levelFilter } = require('./loudness');
const { encodedBytes } = require('./sizes');
const { cutSrt } = require('./cues');
const textFile = require('./text-file');

const MISSING = 'This file was moved or deleted. Choose it again with Files.';
const UNREADABLE = 'This file is not a video, picture or sound Media Saver can read.';
const NO_SOUND = 'This video has no sound to save as MP3.';
const NO_SOUND_HERE = 'There is no sound in this part.';
const NO_PICTURE = 'This file has no picture to save.';
const NO_MUSIC = 'This video has no sound to remove the music from.';
const FAILED = 'Could not save this file.';
const NAMES = { sharpen: 'Sharpened', sharpen20: 'Sharpened CRF 20' };
const THUMB = `${SQUARE},scale=w='min(480,iw)':h='min(480,ih)':force_original_aspect_ratio=decrease`; // the preview's picture, small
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

// Whether there is any sound between those options' -ss and -to: a video's may start later or end earlier than its picture.
// (Also when ffmpeg cannot tell.) cut: startAt's filters.
const soundIn = (file, seek, track, cut) => {
  const listening = probe(file, seek, ['-map', track, ...(cut.length ? ['-af', cut.join(',')] : []), '-frames:a', '1', '-f', 'null', '-']);
  return { promise: listening.then((text) => !/Output file is empty/.test(text)), cancel: listening.cancel };
};

// Whether a JPEG (a data: URL) is higher than it is wide; null when that cannot be read.
function isUpright(url) {
  const b = Buffer.from(url.split(',')[1] || '', 'base64');
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b[i + 2] * 256 + b[i + 3])
    if (/^c[0-35-79-bd-f]$/.test(b[i + 1].toString(16))) return b[i + 5] * 256 + b[i + 6] > b[i + 7] * 256 + b[i + 8];
  return null;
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
  const pixel = video?.match(/ \[SAR (\d+):(\d+) /)?.slice(1).map(Number) || [1, 1]; // how wide one is for its height: not square in camcorder and DVD video
  const container = text.match(/Input #0, (.+?), from /)?.[1] || '';
  const ogg = /^ogg/.test(container); // has its tags at its sound, not at the file
  return {
    container,
    tagsAt: ogg ? '0:s:a:0' : '',
    duration: time ? time[1] * 3600 + time[2] * 60 + Number(time[3]) : 0,
    bitrate: Number(text.match(/Duration: .*?bitrate: (\d+) kb\/s/)?.[1]) || 0,
    vcodec: video?.match(/ Video: (\w+)/)?.[1] || '',
    pix: video?.match(/ Video: [^,]*, (\w+)/)?.[1] || '',
    width: Number(size?.[turned ? 2 : 1]) || 0,
    height: Number(size?.[turned ? 1 : 2]) || 0,
    sar: (turned ? pixel[1] / pixel[0] : pixel[0] / pixel[1]) || 1,
    fps: Number(video?.match(/ (\d+(?:\.\d+)?) fps/)?.[1]) || 0,
    acodec: audio?.match(/ Audio: (\w+)/)?.[1] || '',
    audios: streams.flatMap((l) => l.match(/ Audio: (\w+)/)?.[1] || []),
    subs: streams.flatMap((l) => l.match(/ Subtitle: (\w+)/)?.[1] || []),
    abr: Number(audio?.match(/ (\d+) kb\/s/)?.[1]) || 0,
    titled: ogg ? /^ {6}title\s*:\s*\S/im.test(text) : /^ {4}title\s*:\s*\S/m.test(text.slice(0, text.search(/^\s*Stream #/m) >>> 0)), // the file's own title tag
    cover: !!coverLine,
    coverCodec: coverLine?.match(/ Video: (\w+)/)?.[1] || '',
  };
}

// Whether MP4 can hold the picture as it is. An H.264 one that is not 8-bit 4:2:0 (High 4:2:2, 4:4:4, 10) it can, but
// most players cannot open it.
const fitsMp4 = ({ vcodec, pix }) => /^(h264|hevc|av1|vp9|mpeg4)$/.test(vcodec) && (vcodec !== 'h264' || /^yuvj?420p$/.test(pix));

// The sound tracks (copied when MP4 can hold them; everywhere: only AAC, which every player and editor takes) and text
// subtitles of the first input, for an MP4 of it. filter: what each sound goes through (startAt), which copies none.
const TEXT = /^(subrip|srt|ass|ssa|webvtt|mov_text|text)$/;
function tracksArgs({ audios, subs }, everywhere = false, filter = '') {
  const kept = filter ? /^$/ : everywhere ? /^aac$/ : /^(aac|mp3|alac)$/;
  const sounds = audios.map((codec, i) => [codec, i]).filter(([codec]) => codec !== 'none');
  const texts = subs.map((codec, i) => [codec, i]).filter(([codec]) => TEXT.test(codec));
  return [
    ...sounds.flatMap(([, i]) => ['-map', `0:a:${i}`]),
    ...sounds.flatMap(([codec], n) => (kept.test(codec) ? [`-c:a:${n}`, 'copy'] : [...(filter ? [`-filter:a:${n}`, filter] : []), `-c:a:${n}`, 'aac', `-b:a:${n}`, '192k'])),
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
const frameAt = (url, seconds) => pictureOf(pathOf(url), seconds, "scale=w='min(320,iw)':h='min(180,ih)':force_original_aspect_ratio=decrease", '5');
function pictureOf(file, seconds, scale, q) {
  const from = startAt(file, Math.max(0, seconds));
  return frame(file, [...from.input, '-i', file, '-map', '0:V:0', '-frames:v', '1', '-vf', [...from.picture, SQUARE, scale].join(','), '-q:v', q]);
}

// { v: what download needs (the cache entry), info: what the page shows } for a file: link.
// quick: without the sizes, whose test encodes take seconds (one of many files, or a download that starts).
async function readLocal(url, quick = false) {
  const file = pathOf(url);
  const text = await probe(file, asNamed(file));
  if (/No such file or directory/i.test(text)) throw new Error(MISSING);
  const p = parse(text);
  const media = mediaOf(p);
  if (!media || p.vcodec === 'ansi' || (media !== 'audio' && !p.width)) throw new Error(UNREADABLE); // ansi: a text file; no size: an animated WebP, which ffmpeg cannot read
  const title = path.basename(file).replace(/\.[^.]+$/, '') || 'File';
  const seconds = media === 'image' ? 0 : p.duration;
  // The preview and history thumbnail: the middle frame (as Thumbnail saves it), the picture or a sound's cover.
  const thumbnail = media === 'audio' && !p.cover ? '' : await frame(file, [...(media === 'video' ? ['-ss', String(seconds / 2)] : asNamed(file)), '-i', file, '-map', media === 'audio' ? '0:v:0' : '0:V:0', '-frames:v', '1', '-vf', media === 'image' && ALPHA.test(p.pix) ? `${THUMB},${ON_WHITE}` : THUMB, '-q:v', '4']);
  // A phone's upright photo is stored on its side, which ffmpeg says of a video only: its picture, turned as it is shown, tells.
  if (media === 'image' && p.width !== p.height && isUpright(thumbnail) === p.width > p.height) [p.width, p.height] = [p.height, p.width];
  const option = (id, label, video) => ({ id, label, available: !video || media === 'video', reason: 'for videos only' });
  const qualities = media === 'audio' ? [] : [option('original', 'Original'), option('sharpen', 'Sharpened'), option('sharpen20', 'Sharpened CRF 20', true)];
  // Sizes for the quality and Download buttons (size-estimate.js), from ffmpeg's bitrates and sizes.js's encode model.
  const f = { vcodec: p.vcodec, acodec: p.acodec || 'none', width: p.width, height: p.height, filesize: p.bitrate * 125 * seconds, abr: p.abr };
  const audio = p.abr * 125 * seconds;
  // A video's encodes are measured on a few seconds from its middle: the model misses how much a video moves (a
  // still one came out at 40% of it). The clip (p12) and speed change (p20) estimates follow by the same factor.
  const model = { s12: encodedBytes(f, seconds, 's12'), s20: encodedBytes(f, seconds, 's20') };
  const [s12, s20] = media === 'video' && !quick ? await Promise.all([measure(file, p, seconds, 'sharpen'), measure(file, p, seconds, 'sharpen20')]) : [0, 0];
  const sizes = {
    mp3: seconds * 24000,
    mp3copy: p.acodec === 'mp3' ? audio : 0, // an MP3 at normal speed is copied as it is
    original: { size: f.filesize, audio, p12: encodedBytes(f, seconds, 'p12') * (s12 && model.s12 ? s12 / model.s12 : 1), p20: encodedBytes(f, seconds, 'p20') * (s20 && model.s20 ? s20 / model.s20 : 1) },
    sharpen: { s: s12 || model.s12, audio },
    sharpen20: { s: s20 || model.s20, audio },
  };
  const short = Math.min(p.width, p.height); // the resolution, as the app names it (1080p)
  const channel = { video: `Video file, ${p.width}×${p.height}`, image: `Picture, ${p.width}×${p.height}`, audio: 'Sound file' }[media];
  const v = { kind: 'file', id: file, key: 'file', file, media, title, duration: seconds, short, vcodec: p.vcodec, pix: p.pix, acodec: p.acodec, audios: p.audios, subs: p.subs, cover: p.cover, coverCodec: p.coverCodec, titled: p.titled, tagsAt: p.tagsAt, site: 'File', thumbnail };
  const info = { kind: 'file', url, id: file, platform: 'file', media, title, channel, duration: seconds, thumbnail, ratio: p.height ? (p.width * p.sar) / p.height : 0, qualities, audioOnly: media === 'audio', noPicture: media === 'audio' && !p.cover, plain: p.vcodec === 'h264' && /^yuvj?420p$/.test(p.pix) && p.audios.every((a) => a === 'aac') && /mp4/.test(p.container), recode: !(p.vcodec === 'h264' && /^yuvj?420p$/.test(p.pix)), sizes }; // plain: opens everywhere as it is; recode: its picture has to be encoded for that // no subtitles: their box stays hidden
  return { v, info };
}

// opts as for a download: format ('mp4', 'mp3' or 'image': a picture file, a video's frame or a sound's cover),
// quality ('original', 'sharpen', 'sharpen20'), imageFormat, name, base (a resumed job's name) and own (index.js), clip, speed, mute,
// music and musicReset (Remove music, after the save; a failure removes the saved file); gif (a clip as a GIF); at (the
// video's picture at that second instead of its middle one); everywhere (H.264 and AAC, whatever it was); loud (an MP3 at
// the usual volume, loudness.js); join (more files after this one: join.js); look (Crop or turn: look.js); fade (a clip's
// sound fades in and out).
// Pause stops ffmpeg; Resume starts over.
function saveLocal(v, opts, dir, onProgress, onOwn = () => {}) {
  if (opts.join) return require('./join').joinFiles(v, opts, dir, onProgress);
  const picture = v.media === 'image' || opts.format === 'image';
  const mp3 = !picture && (v.media === 'audio' || opts.format === 'mp3');
  const png = opts.imageFormat === 'png';
  const gif = !picture && !mp3 && !!opts.gif && !!opts.clip;
  const ext = picture ? (png ? 'png' : 'jpg') : mp3 ? 'mp3' : gif ? 'gif' : 'mp4';
  // Sharpened: a video's MP4 (both settings), a picture file or a thumbnail (no CRF for a picture).
  const sharpen = (picture ? opts.quality === 'sharpen' : !mp3 && SHARPENED[opts.quality]) ? opts.quality : '';
  const speed = picture ? 1 : Number(opts.speed) || 1;
  const clip = picture ? null : opts.clip || null;
  const mute = !picture && !mp3 && !!opts.mute;
  const music = !picture && !gif && !mute && !!opts.music;
  const loud = mp3 && !!opts.loud;
  const look = picture || mp3 ? '' : lookFilter(opts.look);
  if (mp3 && !v.acodec) throw new Error(NO_SOUND);
  if (music && !v.acodec) throw new Error(NO_MUSIC);
  if (picture && v.media === 'audio' && !v.cover) throw new Error(NO_PICTURE);
  const base = keepsName(dir, opts, ext) ? opts.base : unique(dir, sanitize(opts.name || '') || sanitize(v.title) || 'File', ext);
  const target = path.join(dir, `${base}.${ext}`);
  const seconds = ((clip ? Math.min(clip.end, v.duration || Infinity) - clip.start : v.duration) || 0) / speed;
  const soft = !picture && !gif && !!opts.fade && seconds > 0;
  const heard = [speed !== 1 && tempo(speed), soft && fadeFilter(seconds)].filter(Boolean).join(','); // what changes the sound
  const start = clip ? clip.start : picture && v.media === 'video' ? opts.at ?? v.duration / 2 : 0;
  const from = startAt(v.file, start, clip?.end);
  const seek = clip || start ? from.input : asNamed(v.file);
  // Chapters: at another speed theirs are the old times. A clip's length is said for them, else those after its end stay and the file
  // is as long as they are.
  const chapters = picture ? [] : speed !== 1 ? ['-map_chapters', '-1'] : clip && !from.picture.length ? ['-t', String(clip.end - clip.start)] : [];

  let output;
  let silent = null; // the same without sound, for a clip where there is none
  if (picture) {
    // One picture, copied as it is when nothing changes it (a JPG kept as JPG, a PNG as PNG); JPG at high quality.
    const same = !sharpen && v.media === 'image' && v.vcodec === (png ? 'png' : 'mjpeg');
    const filters = [...from.picture, v.media === 'video' && SQUARE, !png && v.media === 'image' && ALPHA.test(v.pix) && ON_WHITE, sharpen && SHARPEN].filter(Boolean);
    output = ['-map', v.media === 'audio' ? '0:v:0' : '0:V:0', '-frames:v', '1', ...(same ? ['-c', 'copy'] : [...(filters.length ? ['-vf', filters.join(',')] : []), ...(png ? [] : ['-q:v', '2'])])];
  } else if (mp3) {
    // The first sound at 192 kbps; an MP3 at normal speed is copied as it is. A sound file's cover picture stays
    // (as the MP3's, JPEG unless it is a JPEG or PNG already).
    const copy = v.acodec === 'mp3' && !heard && !loud && !from.sound.length;
    const filter = [...from.sound, heard].filter(Boolean).join(',');
    const cover = v.media === 'audio' && v.cover ? ['-map', '0:v:0', '-c:v', /^(mjpeg|png)$/.test(v.coverCodec) ? 'copy' : 'mjpeg', '-disposition:v:0', 'attached_pic', '-id3v2_version', '3'] : ['-vn'];
    output = ['-map', '0:a:0', ...cover, ...(v.tagsAt ? ['-map_metadata', v.tagsAt] : []), ...(v.titled ? [] : ['-metadata', `title=${v.title}`]), ...(copy ? ['-c:a', 'copy'] : [...(filter ? ['-filter:a', filter] : []), '-c:a', 'libmp3lame', '-b:a', '192k'])];
  } else if (gif) {
    output = ['-map', '0:V:0', '-an', '-vf', [...from.picture, look, speed !== 1 && retime(speed), GIF].filter(Boolean).join(',')];
  } else {
    // The picture copied when MP4 can hold it and nothing changes it, else encoded as the app's downloads are
    // (speed-args.js): a Sharpened setting, CRF 20 for a speed change, near lossless for a clip or another codec.
    // Every sound track and text subtitles are kept; at another speed the first sound alone (subtitles would not match), as
    // with a fade.
    const filters = [...from.picture, look, sharpen && SHARPEN, speed !== 1 && retime(speed)].filter(Boolean);
    const everywhere = !!opts.everywhere;
    const encode = filters.length > 0 || !!clip || !fitsMp4(v) || (everywhere && v.vcodec !== 'h264');
    const x264 = SHARPENED[sharpen] || (speed !== 1 ? SHARPENED.sharpen20 : SHARPENED.sharpen);
    const audios = mute ? [] : v.audios;
    const subs = clip ? [] : v.subs; // a clip's: textsOf
    const soundOf = (audios) => heard ? (audios.length ? ['-map', '0:a:0', '-filter:a', [...from.sound, heard].join(','), '-c:a', 'aac', '-b:a', '192k', ...(speed === 1 ? tracksArgs({ audios: [], subs }) : [])] : []) : tracksArgs({ audios, subs }, everywhere, from.sound.join(','));
    // A copied H.265 picture is tagged hvc1, as Apple's players need (an MKV's is hev1).
    const frames = encode ? ['-filter:v', [...filters, EVEN].join(','), '-c:v', 'libx264', ...x264] : ['-c:v', 'copy', ...(v.vcodec === 'hevc' ? ['-tag:v', 'hvc1'] : [])];
    // A clip's copied sound without what comes before the clip: ffmpeg would only mark that to be skipped, which some players do not.
    output = ['-map', '0:V:0', ...frames, ...soundOf(audios), ...(clip ? ['-copypriorss', '0'] : []), '-movflags', '+faststart'];
    if (clip && audios.length) silent = ['-map', '0:V:0', ...frames, ...soundOf([]), '-movflags', '+faststart'];
  }

  const stage = gif ? 'Making the GIF' : loud ? 'Setting the volume' : sharpen ? 'Sharpening' : speed !== 1 ? 'Changing speed' : look ? 'Cropping' : picture ? 'Saving picture' : 'Converting';
  onProgress({ percent: 0, stage });
  let pausing = false, stopped = false, step = null;
  const canceled = () => Object.assign(new Error('Download canceled.'), { cancelled: true });
  // The text subtitles of a clip, each track in a file of its own: [{ i: its number, file }]. Cut here (cues.js): ffmpeg leaves out
  // a line that began before the clip, or moves all of them. Read from a minute earlier, for such a line.
  const textsOf = async () => {
    const all = v.subs.flatMap((codec, i) => (TEXT.test(codec) ? [{ i, file: path.join(dir, `${base}.file-tmp.s${i}`) }] : []));
    if (!all.length) return [];
    const { file } = all.at(-1);
    step = runFfmpeg(['-copyts', '-start_at_zero', '-ss', String(Math.max(0, clip.start - 60)), '-to', String(clip.end), '-i', v.file, ...all.flatMap((t) => ['-map', `0:s:${t.i}`, '-f', 'srt', t.file]).slice(0, -1)], { tmp: `${file}x`, file, seconds: 0, error: FAILED });
    await step.promise;
    const kept = [];
    for (const t of all) {
      const text = cutSrt(await textFile.read(t.file), clip.start, clip.end);
      if (text) kept.push(t), await textFile.write(t.file, text);
      else await textFile.remove(t.file); // nothing is said in the clip
    }
    return kept;
  };
  const save = async () => {
    if (clip && (mp3 || silent)) {
      step = soundIn(v.file, seek, mp3 || heard ? '0:a:0' : '0:a', from.sound);
      const sounds = await step.promise;
      if (stopped) throw canceled();
      if (!sounds && mp3) throw Object.assign(new Error(NO_SOUND_HERE), { quiet: true });
      if (!sounds) output = silent;
    }
    const measured = loud && !music; // without its music it is measured after that
    if (measured) step = levelFilter(v.file, seek, from.sound);
    const level = measured ? await step.promise : '';
    if (stopped) throw canceled();
    // The volume first, then the speed that may be set already.
    const at = output.indexOf('-filter:a');
    if (level && at >= 0) output[at + 1] = `${level},${output[at + 1]}`;
    else if (level) output.splice(output.indexOf('-c:a'), 0, '-filter:a', level);
    const texts = clip && ext === 'mp4' && speed === 1 ? await textsOf() : [];
    if (stopped) throw canceled();
    const added = texts.flatMap(({ i }, n) => ['-map', `${n + 1}:0`, `-map_metadata:s:s:${n}`, `0:s:s:${i}`]);
    step = runFfmpeg([...seek, '-i', v.file, ...texts.flatMap((t) => ['-f', 'srt', '-i', t.file]), ...output, ...added, ...(added.length ? ['-c:s', 'mov_text'] : []), ...chapters], { tmp: path.join(dir, `${base}.file-tmp.${ext}`), file: target, seconds, onProgress: (percent) => onProgress({ percent, stage }), error: FAILED });
    return step.promise.finally(() => Promise.all(texts.map((t) => textFile.remove(t.file))));
  };
  const tag = speed !== 1 ? ` ${speed}x` : '';
  const res = v.short ? `${v.short}p` : '';
  const quality = picture
    ? v.media === 'image' ? (sharpen ? 'Sharpened picture' : 'Picture') : opts.at != null ? 'Picture' : sharpen ? 'Sharpened thumbnail' : 'Image' // a video's frame or a sound's cover: "Saved thumbnail"
    : mp3 ? `MP3${tag}` : gif ? `GIF${tag}` : `${sharpen ? `${NAMES[sharpen]}${res ? ` (${res})` : ''}` : res || 'Original'}${tag}`;
  const promise = save()
    .then(async () => {
      const cleaned = music && output !== silent; // a part without sound holds no music
      if (cleaned) {
        onOwn([`${base}.${ext}`]); // still with its music, if the app closes now
        step = removeMusic(target, { seconds, reset: !!opts.musicReset, onProgress, loud });
        await step.promise.catch((e) => {
          try {
            fs.rmSync(target, { force: true });
          } catch {} // locked: it stays, and the error still says what went wrong
          throw e;
        });
      }
      onProgress({ percent: 1, stage: 'Finishing' });
      return { file: target, title: v.title, platform: v.site, format: picture || gif ? 'image' : mp3 ? 'mp3' : 'mp4', quality, note: '', clip: !!clip, muted: mute, music: cleaned };
    })
    .catch((e) => {
      throw pausing ? Object.assign(new Error('Paused'), { paused: true }) : e;
    });
  const cancel = () => ((stopped = true), step?.cancel());
  return { promise, cancel, pause: () => ((pausing = true), cancel()), marker: base };
}

module.exports = { readLocal, saveLocal, mp4Args, frameAt, pictureOf, parse, pathOf };
