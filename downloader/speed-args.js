// ffmpeg command for a playback-speed change, shared by desktop (speed.js) and Android
// (mobile/web/speed.js): video frames with setpts, audio with atempo (keeps the pitch), re-encoded
// into `tmp` next to the file. Progress comes on stdout as out_time_us=<microseconds>.
// stereo (a second try): for audio that switches to a channel layout ffmpeg cannot convert (some TikTok uploads
// end in "LFE+LFE2"), its two channels become plain stereo. The switch restarts the filters, so the timestamps
// are scaled before atempo, which would otherwise start again at the unscaled time and leave a gap.
// mute (Remove sound): the video alone, without its audio. sharpen ('sharpen' or 'sharpen20', Sharpened): SHARPEN
// before the re-timing, encoded with that option's settings.
function speedArgs(file, factor, stereo = false, mute = false, sharpen = '') {
  const dot = file.lastIndexOf('.');
  const ext = file.slice(dot);
  const tmp = `${file.slice(0, dot)}.speed-tmp${ext}`;
  const audio = `${stereo ? `channelmap=channel_layout=stereo,asetpts=PTS/${factor},` : ''}atempo=${factor}`;
  const video = `[0:v]${sharpen ? `${SHARPEN},` : ''}setpts=PTS/${factor},${EVEN}[v]`;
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

// Sharpened at normal speed: the video through SHARPEN; its sound (unless mute) and embedded subtitles copied.
// For runFfmpeg (downloader/ffmpeg.js), into `out`: the file itself, or for a WebM, MKV... an MP4 next to it, whose
// sound and subtitles are then encoded for MP4.
function sharpenArgs(file, mute, sharpen) {
  const dot = file.lastIndexOf('.');
  const mp4 = /\.mp4$/i.test(file);
  return {
    out: mp4 ? file : `${file.slice(0, dot)}.mp4`,
    tmp: `${file.slice(0, dot)}.sharpen-tmp.mp4`,
    args: ['-i', file, '-map', '0:v:0', ...(mute ? [] : ['-map', '0:a?']), '-map', '0:s?', '-vf', `${SHARPEN},${EVEN}`,
      '-c:v', 'libx264', ...SHARPENED[sharpen], ...(mp4 ? ['-c:a', 'copy', '-c:s', 'copy'] : ['-c:a', 'aac', '-b:a', '192k', '-c:s', 'mov_text']), '-movflags', '+faststart'],
  };
}

// A WebM (some sites send only that) as the MP4 the app saves, before a speed change or Remove music, which WebM
// cannot hold; clip ({ start, end }): cut in the same encode, as yt-dlp cannot clip a WebM with clipArgs. For runFfmpeg.
function toMp4Args(file, clip, sharpen) {
  const base = file.slice(0, file.lastIndexOf('.'));
  return {
    out: `${base}.mp4`,
    tmp: `${base}.sharpen-tmp.mp4`,
    args: [...(clip ? ['-ss', String(clip.start), '-to', String(clip.end)] : []), '-i', file, '-map', '0:v:0', '-map', '0:a?', '-map', '0:s?', '-vf', sharpen ? `${SHARPEN},${EVEN}` : EVEN,
      '-c:v', 'libx264', ...SHARPENED[sharpen || 'sharpen'], '-c:a', 'aac', '-b:a', '192k', '-c:s', 'mov_text', '-movflags', '+faststart'],
  };
}

// The ffmpeg output options yt-dlp encodes a clip with (options.js): the picture with Sharpened's settings (about 0.5%
// below the original instead of yt-dlp's CRF 23, about 4%), sharpened there when sharpen is 'sharpen' or 'sharpen20'
// (one encode for a Sharpened clip); an MP3 clip only cuts the sound, which is then encoded once, as MP3.
const clipArgs = (mp3, sharpen) =>
  mp3 ? ['-vn', '-c:a', 'copy'] : ['-vf', sharpen ? `${SHARPEN},${EVEN}` : EVEN, '-c:v', 'libx264', ...SHARPENED[sharpen || 'sharpen']];

// Remove sound at normal speed: the video (and embedded subtitles) copied as they are, without audio
// or data streams. For runFfmpeg (downloader/ffmpeg.js), which adds the progress flags and the output.
function muteArgs(file) {
  const dot = file.lastIndexOf('.');
  return { tmp: `${file.slice(0, dot)}.mute-tmp${file.slice(dot)}`, args: ['-i', file, '-map', '0', '-c', 'copy', '-an', '-dn', '-movflags', '+faststart'] };
}

// What ffmpeg says when a file has no audio stream for the audio filter (a video without sound).
const NO_AUDIO = /Stream specifier ':a'.*matches no streams/;

// Share of the output written so far (0..1), from a chunk of ffmpeg's progress output, or null.
function speedProgress(chunk, seconds, factor) {
  const m = chunk.match(/out_time_us=(\d+)/g);
  return m && seconds ? Math.min(1, Number(m.pop().split('=')[1]) / 1e6 / (seconds / factor)) : null;
}

module.exports = { speedArgs, muteArgs, sharpenArgs, toMp4Args, clipArgs, speedProgress, NO_AUDIO, SHARPEN, SHARPENED, EVEN };
