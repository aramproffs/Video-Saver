// ffmpeg command for a playback-speed change, shared by desktop (speed.js) and Android
// (mobile/web/speed.js): video frames with setpts, audio with atempo (keeps the pitch), re-encoded
// into `tmp` next to the file. Progress comes on stdout as out_time_us=<microseconds>.
// stereo (a second try): for audio that switches to a channel layout ffmpeg cannot convert (some TikTok uploads
// end in "LFE+LFE2"), its two channels become plain stereo.
// mute (Remove sound): the video alone, without its audio. sharpen ('sharpen' or 'sharpen20', Sharpened): SHARPEN
// before the re-timing, encoded with that option's settings.
// The sound at another speed. Its timestamps are scaled before atempo, which goes on from the first one it gets: sound
// that starts after the picture, or again when a switch of layout restarts the filters, would come too late (or early).
const tempo = (factor) => `asetpts=PTS/${factor},atempo=${factor}`;
// The picture at another speed. Faster, those that are too many go here: ffmpeg itself leaves one out only when it is two behind,
// and the picture would come after the sound.
const retime = (factor) => `setpts=PTS/${factor}${factor > 1 ? ",fps=fps='if(between(source_fps,1,240),source_fps,60)'" : ''}`;

function speedArgs(file, factor, stereo = false, mute = false, sharpen = '') {
  const dot = file.lastIndexOf('.');
  const ext = file.slice(dot);
  const tmp = `${file.slice(0, dot)}.speed-tmp${ext}`;
  const audio = `${stereo ? 'channelmap=channel_layout=stereo,' : ''}${tempo(factor)}`;
  const video = `[0:v]${sharpen ? `${SHARPEN},` : ''}${retime(factor)},${EVEN}[v]`;
  const x264 = ['-c:v', 'libx264', ...(SHARPENED[sharpen] || SHARPENED.sharpen20)]; // a plain speed change: CRF 20
  const args = ext.toLowerCase() === '.mp3'
    ? ['-i', file, '-vn', '-filter:a', audio, '-c:a', 'libmp3lame', '-b:a', '192k']
    : mute
      ? ['-i', file, '-filter_complex', video, '-map', '[v]', ...x264, '-movflags', '+faststart']
      : ['-i', file, '-filter_complex', `${video};[0:a]${audio}[a]`, '-map', '[v]', '-map', '[a]',
         ...x264, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];
  return { tmp, args: ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args, tmp] };
}

// Sharpened (Quality; More options > Version on TikTok): the picture sharpened to look more like TikTok's player (which
// upscales and sharpens on screen), re-encoded as H.264 like a speed change.
const SHARPEN = 'unsharp=5:5:1.0';
// Its x264 settings, measured against the sharpened picture uncompressed (VMAF, 8 test videos): Sharpened loses
// about 0.5% on average; Sharpened CRF 20 about 4% (up to 6%), in a file 2 to 5 times smaller, saved faster.
// Each also writes 8-bit 4:2:0, which every player opens (a GIF, a 4:2:2 or 10-bit source would otherwise give
// H.264 High 4:4:4, 4:2:2 or 10 that most cannot); that needs an even width and height, so EVEN trims a last odd line.
const SHARPENED = { sharpen: ['-preset', 'faster', '-crf', '12', '-pix_fmt', 'yuv420p'], sharpen20: ['-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p'] };
const EVEN = 'crop=trunc(iw/2)*2:trunc(ih/2)*2';

// Pixels that are not square (camcorder and DVD video) made square, so that the picture has the shape it is shown in. Others stay.
const SQUARE = 'scale=iw*sar:ih,setsar=1';

// A clip as a GIF: 12 pictures a second, 480 pixels on its longer side, with colors picked for it.
const GIF = `${SQUARE},` + "fps=12,scale=w='if(gte(iw,ih),min(480,iw),-2)':h='if(gte(iw,ih),-2,min(480,ih))':flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4";

// Sharpened at normal speed: the video through SHARPEN; its sound (unless mute) and embedded subtitles copied.
// For runFfmpeg (downloader/ffmpeg.js); a WebM, MKV... becomes an MP4, whose sound and subtitles are then encoded for it.
function sharpenArgs(file, mute, sharpen) {
  const dot = file.lastIndexOf('.');
  const mp4 = /\.mp4$/i.test(file);
  return {
    tmp: `${file.slice(0, dot)}.sharpen-tmp.mp4`,
    args: ['-i', file, '-map', '0:v:0', ...(mute ? [] : ['-map', '0:a?']), '-map', '0:s?', '-vf', `${SHARPEN},${EVEN}`,
      '-c:v', 'libx264', ...SHARPENED[sharpen], ...(mp4 ? ['-c:a', 'copy', '-c:s', 'copy'] : ['-c:a', 'aac', '-b:a', '192k', '-c:s', 'mov_text']), '-movflags', '+faststart'],
  };
}

// A clip ({ start, end }) of a downloaded file as an MP4, cut and encoded here: yt-dlp cannot clip a WebM with clipArgs.
// For runFfmpeg. look: Crop or turn's filters (look.js), before the sharpening.
function toMp4Args(file, clip, sharpen, look = '') {
  const base = file.slice(0, file.lastIndexOf('.'));
  return {
    tmp: `${base}.sharpen-tmp.mp4`,
    args: ['-ss', String(clip.start), '-to', String(clip.end), '-i', file, '-map', '0:v:0', '-map', '0:a?', '-map', '0:s?', '-vf', [look, sharpen && SHARPEN, EVEN].filter(Boolean).join(','),
      '-c:v', 'libx264', ...SHARPENED[sharpen || 'sharpen'], '-c:a', 'aac', '-b:a', '192k', '-c:s', 'mov_text', '-movflags', '+faststart'],
  };
}

// The ffmpeg output options yt-dlp encodes a clip with (options.js): the picture with Sharpened's settings (about 0.5%
// below the original instead of yt-dlp's CRF 23, about 4%), sharpened there when sharpen is 'sharpen' or 'sharpen20'
// (one encode for a Sharpened clip), and cropped or turned (look); an MP3 clip's sound alone, in the
// codec its container takes by itself and at a bitrate that costs nothing one can hear: copied, a WebM's could start up to
// ten seconds early, since it can be cut only where its index points.
// cut: byTimes' filters, for a stream in pieces.
const clipArgs = (mp3, sharpen, look = '', cut = { picture: [], sound: [] }) => [
  ...(mp3 ? ['-vn', '-b:a', '256k'] : ['-vf', [...cut.picture, look, sharpen && SHARPEN, EVEN].filter(Boolean).join(','), '-c:v', 'libx264', ...SHARPENED[sharpen || 'sharpen']]),
  ...(cut.sound.length ? ['-af', cut.sound.join(',')] : []),
];

// "Fade the sound in and out" (a clip): over a second at each end, less in a short one. seconds: how long it is.
function fadeFilter(seconds) {
  const d = Math.round(Math.min(1, seconds / 3) * 100) / 100;
  return `afade=t=in:st=0:d=${d},afade=t=out:st=${Math.max(0, Math.round((seconds - d) * 100) / 100)}:d=${d}`;
}

// What the options change in a downloaded video, in one encode: filters (Crop or turn, SHARPEN, subtitles in the picture),
// then the speed; and its sound (fade, speed; stereo as in speedArgs). Whatever none of them touches is copied.
// silent: the file has no sound. seconds: its length. For runFfmpeg.
function editArgs(file, { filters = [], sharpen = '', speed = 1, fade = false, seconds = 0, mute = false, silent = false, stereo = false }) {
  const mp4 = /\.mp4$/i.test(file);
  const video = [...filters, speed !== 1 && retime(speed)].filter(Boolean);
  const sound = [speed !== 1 && tempo(speed), fade && fadeFilter(seconds / speed)].filter(Boolean);
  if (sound.length && stereo) sound.unshift('channelmap=channel_layout=stereo');
  const x264 = SHARPENED[sharpen] || (speed !== 1 ? SHARPENED.sharpen20 : SHARPENED.sharpen);
  return [
    '-i', file, '-map', '0:v:0',
    ...(video.length ? ['-vf', [...video, EVEN].join(','), '-c:v', 'libx264', ...x264] : ['-c:v', 'copy']),
    ...(mute || silent ? [] : sound.length ? ['-map', '0:a:0', '-filter:a', sound.join(','), '-c:a', 'aac', '-b:a', '192k'] : ['-map', '0:a?', ...(mp4 ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k'])]),
    ...(speed === 1 ? ['-map', '0:s?', '-c:s', mp4 ? 'copy' : 'mov_text'] : []),
    '-movflags', '+faststart',
  ];
}

// Remove sound at normal speed: the video (and embedded subtitles) copied as they are, without audio
// or data streams. For runFfmpeg (downloader/ffmpeg.js), which adds the progress flags and the output.
function muteArgs(file) {
  const dot = file.lastIndexOf('.');
  return { tmp: `${file.slice(0, dot)}.mute-tmp${file.slice(dot)}`, args: ['-i', file, '-map', '0', '-c', 'copy', '-an', '-dn', '-movflags', '+faststart'] };
}

// ffmpeg takes "%d" in the name of a picture ("50%discount.png") for a numbered series. Options in front of the -i of such a
// file, and in front of a picture it writes, so that the name is used as it is.
const asNamed = (file) => (/\.(jpe?g|png|webp|bmp|tiff?)$/i.test(file) && /%\d*d/.test(file) ? ['-f', 'image2', '-pattern_type', 'none'] : []);
const oneImage = (file) => (/\.(jpe?g|png)$/i.test(file) ? ['-update', '1'] : []);

// An MPEG-TS has no index: ffmpeg jumps (-ss) near a second, shows nothing before the next keyframe and counts the time from where
// it came down. So it is read from 15 seconds earlier (from) with its own times (input), by which the filters cut. That goes for
// a camera's or recorder's file, and for a link's stream in pieces (HLS), where a clip would hold another part or start without a picture.
function byTimes(start, end) {
  const range = `start=${start}${end == null ? '' : `:end=${end}`}`;
  return {
    from: Math.max(0, start - 15),
    input: ['-copyts', '-start_at_zero'],
    picture: [`trim=${range}`, `setpts=PTS-${start}/TB`],
    sound: [`atrim=${range}`, `asetpts=PTS-${start}/TB`],
  };
}

// How ffmpeg reads a file from a second (to another, for a clip): options before its -i, and filters that must come first for its picture and its
// sound.
function startAt(file, start, end) {
  const until = end == null ? [] : ['-to', String(end)];
  if (!(start > 0) || !/\.(m?ts|m2ts?|mpe?g|m2p|vob|mod|tod|trp|tp)$/i.test(file)) return { input: ['-ss', String(start), ...until], picture: [], sound: [] };
  const { from, input, picture, sound } = byTimes(start, end);
  return { input: [...input, '-ss', String(from), ...until], picture, sound };
}

// How much of a clip yt-dlp's ffmpeg has written (0..1), from a line of its own progress ("... time=00:00:05.20 ..."), or null.
function clipProgress(line, seconds) {
  const m = line.match(/\btime=(\d+):(\d\d):(\d\d(?:\.\d+)?)/);
  return m && seconds ? Math.min(1, (m[1] * 3600 + m[2] * 60 + Number(m[3])) / seconds) : null;
}

// What ffmpeg says when a file has no audio stream for the audio filter (a video without sound).
const NO_AUDIO = /Stream specifier ':a'.*matches no streams/;

// Share of the output written so far (0..1), from a chunk of ffmpeg's progress output, or null.
function speedProgress(chunk, seconds, factor) {
  const m = chunk.match(/out_time_us=(\d+)/g);
  return m && seconds ? Math.min(1, Number(m.pop().split('=')[1]) / 1e6 / (seconds / factor)) : null;
}

module.exports = { asNamed, oneImage, byTimes, startAt, speedArgs, tempo, retime, muteArgs, sharpenArgs, toMp4Args, clipArgs, fadeFilter, editArgs, clipProgress, speedProgress, NO_AUDIO, SHARPEN, SHARPENED, EVEN, SQUARE, GIF };
