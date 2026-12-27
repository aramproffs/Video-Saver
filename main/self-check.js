const fs = require('fs');
const bin = require('../downloader/binaries');
const settings = require('./settings');

// Start-up self-check, shown at the top of the window (renderer/components/startup-check.js) instead of
// failing later without a word: yt-dlp and ffmpeg are there and run, and settings.json could be read.
// (It rejects when the file is not a program at all.)
const runs = (file, arg) => bin.exec(file, [arg], 30000).then((r) => r.ok, () => false);

async function check() {
  const held = settings.held(); // asked first: it may be free again below
  await Promise.all([bin.prepare(), bin.idle()]).catch(() => {}); // first-run copy of yt-dlp; never while `-U` replaces it
  const problems = [];
  for (const [name, file, arg] of [['yt-dlp', bin.ytdlp, '--version'], ['ffmpeg', bin.ffmpeg, '-version']]) {
    const found = fs.existsSync(file);
    if (!found && name === 'yt-dlp' && bin.noSpace()) problems.push('There is not enough disk space for the download engine. Free some space, then restart Media Saver.');
    else if (!found || !(await runs(file, arg)))
      problems.push(`Download engine missing: ${name} ${found ? 'does not run' : 'was not found'} (${file}). Your antivirus may have removed or blocked it. Reinstall Media Saver.`);
  }
  if (settings.unreadable()) problems.push('Your settings file could not be read, so default settings are used. The old file was kept as settings.json.bak.');
  if (held) problems.push('Another program is using your settings file, so your settings and history do not show. They are not lost: restart Media Saver to see them.');
  return problems;
}

module.exports = { check };
