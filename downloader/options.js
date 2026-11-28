const { subtitleArgs } = require('./subtitles');

// Extra yt-dlp flags built from per-download options and app preferences.
function extraArgs(opts) {
  // Resume .part files, and let yt-dlp retry dropped requests before our own retry loop steps in.
  const args = ['--continue', '--retries', '3', '--fragment-retries', '3', '--socket-timeout', '15'];
  // Clip: cut at exact times; keyframes are forced at the cuts so the clip starts cleanly.
  if (opts.clip) args.push('--download-sections', `*${opts.clip.start}-${opts.clip.end}`, '--force-keyframes-at-cuts');
  if (opts.subs && opts.format !== 'mp3') args.push(...subtitleArgs(opts.subs));
  // "Save thumbnail as image": <name>.jpg next to the file.
  if (opts.thumbnail) args.push('--write-thumbnail', '--convert-thumbnails', 'jpg');
  return args;
}

module.exports = { extraArgs };
