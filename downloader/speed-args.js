// ffmpeg command for a playback-speed change, shared by desktop (speed.js) and Android
// (mobile/web/speed.js): video frames with setpts, audio with atempo (keeps the pitch), re-encoded
// into `tmp` next to the file. Progress comes on stdout as out_time_us=<microseconds>.
// stereo (a second try): for audio that switches to a channel layout ffmpeg cannot convert (some TikTok uploads
// end in "LFE+LFE2"), its two channels become plain stereo. The switch restarts the filters, so the timestamps
// are scaled before atempo, which would otherwise start again at the unscaled time and leave a gap.
function speedArgs(file, factor, stereo = false) {
  const dot = file.lastIndexOf('.');
  const ext = file.slice(dot);
  const tmp = `${file.slice(0, dot)}.speed-tmp${ext}`;
  const audio = `${stereo ? `channelmap=channel_layout=stereo,asetpts=PTS/${factor},` : ''}atempo=${factor}`;
  const args = ext.toLowerCase() === '.mp3'
    ? ['-i', file, '-vn', '-filter:a', audio, '-c:a', 'libmp3lame', '-b:a', '192k']
    : ['-i', file, '-filter_complex', `[0:v]setpts=PTS/${factor}[v];[0:a]${audio}[a]`, '-map', '[v]', '-map', '[a]',
       '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];
  return { tmp, args: ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args, tmp] };
}

// Share of the output written so far (0..1), from a chunk of ffmpeg's progress output, or null.
function speedProgress(chunk, seconds, factor) {
  const m = chunk.match(/out_time_us=(\d+)/g);
  return m && seconds ? Math.min(1, Number(m.pop().split('=')[1]) / 1e6 / (seconds / factor)) : null;
}

module.exports = { speedArgs, speedProgress };
