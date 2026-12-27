const { subtitleArgs } = require('./subtitles');

// Extra yt-dlp flags built from per-download options and app preferences. clipEncode: the ffmpeg output options
// a clip is encoded with (speed-args.js clipArgs), instead of yt-dlp's default (x264 CRF 23, about 4% below the original).
// cut: a stream in pieces, read from an earlier second with its own times (speed-args.js byTimes).
function extraArgs(opts, clipEncode, cut) {
  // Resume .part files, and let yt-dlp retry dropped requests before our own retry loop steps in.
  const args = ['--continue', '--retries', '3', '--fragment-retries', '3', '--socket-timeout', '15'];
  // Clip: cut at exact times; keyframes are forced at the cuts so the clip starts cleanly (which re-encodes it).
  if (opts.clip) args.push('--download-sections', `*${cut ? cut.from : opts.clip.start}-${opts.clip.end}`, '--force-keyframes-at-cuts');
  if (opts.clip && cut) args.push('--downloader-args', `ffmpeg_i:${cut.input.join(' ')}`);
  if (opts.clip && clipEncode) args.push('--downloader-args', `ffmpeg_o:-stats ${clipEncode.join(' ')}`); // -stats: its progress (speed-args.js clipProgress)
  if (opts.subs && opts.format !== 'mp3') args.push(...subtitleArgs(opts.subs));
  return args;
}

module.exports = { extraArgs };
