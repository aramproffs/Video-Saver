const fs = require('fs');
const { execFile } = require('child_process');
const bin = require('../downloader/binaries');
const settings = require('./settings');

// Start-up self-check, shown at the top of the window (renderer/components/startup-check.js) instead of
// failing later without a word: yt-dlp and ffmpeg are there and run, and settings.json could be read.
// execFile throws at once (instead of calling back) when the file is not a program at all (EFTYPE).
const runs = (file, arg) => new Promise((resolve) => execFile(file, [arg], { timeout: 30000, windowsHide: true }, (e) => resolve(!e))).catch(() => false);

async function check() {
  await Promise.all([bin.prepare(), bin.idle()]).catch(() => {}); // first-run copy of yt-dlp; never while `-U` replaces it
  const problems = [];
  for (const [name, file, arg] of [['yt-dlp', bin.ytdlp, '--version'], ['ffmpeg', bin.ffmpeg, '-version']]) {
    const found = fs.existsSync(file);
    if (!found || !(await runs(file, arg)))
      problems.push(`Download engine missing: ${name} ${found ? 'does not run' : 'was not found'} (${file}). Your antivirus may have removed or blocked it. Reinstall Media Saver.`);
  }
  if (settings.unreadable()) problems.push('Your settings file could not be read, so default settings are used. The old file was kept as settings.json.bak.');
  return problems;
}

module.exports = { check };
