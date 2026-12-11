// ffmpeg command for a playback-speed change, shared by desktop (speed.js) and Android
// (mobile/web/speed.js): video frames with setpts, audio with atempo (keeps the pitch), re-encoded
// into `tmp` next to the file. Progress comes on stdout as out_time_us=<microseconds>.
// stereo (a second try): for audio that switches to a channel layout ffmpeg cannot convert (some TikTok uploads
// end in "LFE+LFE2"), its two channels become plain stereo. The switch restarts the filters, so the timestamps
// are scaled before atempo, which would otherwise start again at the unscaled time and leave a gap.
// mute (Remove sound): the video alone, without its audio.
function speedArgs(file, factor, stereo = false, mute = false) {
  const dot = file.lastIndexOf('.');
  const ext = file.slice(dot);
  const tmp = `${file.slice(0, dot)}.speed-tmp${ext}`;
  const audio = `${stereo ? `channelmap=channel_layout=stereo,asetpts=PTS/${factor},` : ''}atempo=${factor}`;
  const args = ext.toLowerCase() === '.mp3'
    ? ['-i', file, '-vn', '-filter:a', audio, '-c:a', 'libmp3lame', '-b:a', '192k']
    : mute
      ? ['-i', file, '-filter_complex', `[0:v]setpts=PTS/${factor}[v]`, '-map', '[v]',
         '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart']
      : ['-i', file, '-filter_complex', `[0:v]setpts=PTS/${factor}[v];[0:a]${audio}[a]`, '-map', '[v]', '-map', '[a]',
         '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];
  return { tmp, args: ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args, tmp] };
}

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

module.exports = { speedArgs, muteArgs, speedProgress, NO_AUDIO };
