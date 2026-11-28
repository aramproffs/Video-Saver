const fs = require('fs');
const path = require('path');
const { sanitize } = require('../downloader/filename');

// Renames a downloaded file (keeping its extension) plus files saved next to it under the same
// name: the thumbnail (<name>.jpg) and subtitles (<name>.<lang>.srt). Returns the new path.
function renameDownload(file, wanted) {
  const dir = path.dirname(file);
  const ext = path.extname(file);
  const oldBase = path.basename(file, ext);
  const newBase = sanitize(wanted);
  if (!newBase) throw new Error('Enter a file name.');
  if (newBase === oldBase) return file;
  const target = path.join(dir, newBase + ext);
  // Same name in other letter case is fine (Windows treats it as the same file).
  if (fs.existsSync(target) && target.toLowerCase() !== file.toLowerCase()) throw new Error('A file with this name already exists.');
  try {
    fs.renameSync(file, target);
  } catch (e) {
    if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw new Error('The file is open in another app. Close it and try again.');
    throw e;
  }
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith(`${oldBase}.`) && /\.(jpg|srt)$/i.test(name)) {
      const to = path.join(dir, newBase + name.slice(oldBase.length));
      if (!fs.existsSync(to)) fs.renameSync(path.join(dir, name), to);
    }
  }
  return target;
}

module.exports = { renameDownload };
