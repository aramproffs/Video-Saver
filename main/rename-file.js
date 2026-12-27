const fs = require('fs');
const path = require('path');
const { sanitize, bare } = require('../downloader/filename');

// Renames a downloaded file (keeping its extension) plus files saved next to it under the same
// name: a video's subtitles (<name>.<lang>.srt) and the thumbnail older versions saved next to it
// (<name>.jpg), unless that image is a download of its own (`tracked`: listed in the history).
// Returns the new path.
function renameDownload(file, wanted, tracked = () => false) {
  const dir = path.dirname(file);
  const folder = fs.statSync(file).isDirectory(); // a folder of slideshow images
  const ext = folder ? '' : path.extname(file);
  const oldBase = path.basename(file, ext);
  const newBase = bare(sanitize(wanted), ext.slice(1));
  if (!newBase) throw new Error('Enter a file name.');
  if (newBase === oldBase) return file;
  const target = path.join(dir, newBase + ext);
  // Same name in other letter case is fine (Windows treats it as the same file).
  if (fs.existsSync(target) && target.toLowerCase() !== file.toLowerCase()) throw new Error('A file with this name already exists.');
  const thumb = path.join(dir, `${oldBase}.jpg`);
  const image = folder || /\.(jpg|png|gif|srt|txt)$/i.test(file);
  const sidecars = [...subtitlesOf(file).filter((f) => !tracked(f)), ...(!image && fs.existsSync(thumb) && !tracked(thumb) ? [thumb] : [])];
  try {
    fs.renameSync(file, target);
  } catch (e) {
    if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw new Error('The file is open in another app. Close it and try again.');
    throw e;
  }
  // The file has its new name now: one that stays behind (open elsewhere) must not undo that.
  for (const from of sidecars) {
    const to = path.join(dir, newBase + path.basename(from).slice(oldBase.length));
    try {
      if (!fs.existsSync(to) || to.toLowerCase() === from.toLowerCase()) fs.renameSync(from, to);
    } catch {}
  }
  return target;
}

// Subtitles saved next to a video: <name>.<lang>.srt (or <name>.srt). Deleted with it from the history.
// An MP3, an image or a folder of slideshow images has none (the .srt of a video with the same name stays).
function subtitlesOf(file) {
  const dir = path.dirname(file);
  const base = path.basename(file, path.extname(file));
  if (/\.(jpg|png|gif|mp3|srt|txt)$/i.test(file)) return [];
  try {
    if (fs.statSync(file).isDirectory()) return [];
    return fs.readdirSync(dir).filter((n) => n.startsWith(`${base}.`) && /^(\.[^.]+)?\.srt$/i.test(n.slice(base.length))).map((n) => path.join(dir, n));
  } catch {
    return [];
  }
}

module.exports = { renameDownload, subtitlesOf };
