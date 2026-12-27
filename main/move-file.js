// "Move to folder…" in Recent downloads: a saved file, or a folder of a slideshow's images, with the subtitles next to it.
// A name that is taken there gets " (1)". Another drive: copied, then removed here. Resolves its new path.
const fs = require('fs');
const path = require('path');
const { free } = require('../downloader/filename');
const { subtitlesOf } = require('./rename-file');

const OPEN = 'It is open in another app. Close it and try again.';
const said = (e) => new Error({ ENOSPC: 'There is not enough space in that folder.', EBUSY: OPEN, EPERM: OPEN, EACCES: 'That folder cannot be written to, or the file is open in another app.', ENOENT: 'The file or the folder is no longer there.' }[e.code] || 'The file could not be moved.');

async function put(from, to) {
  try {
    return await fs.promises.rename(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw said(e);
  }
  const folder = (await fs.promises.stat(from)).isDirectory();
  try {
    await fs.promises.cp(from, to, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
  } catch (e) {
    await fs.promises.rm(to, { recursive: true, force: true }).catch(() => {}); // half a copy
    throw said(e);
  }
  try {
    await fs.promises.rm(from, { recursive: true });
  } catch (e) {
    if (folder) return; // some of its images may be gone here already: the copy is the whole one
    await fs.promises.rm(to, { force: true }).catch(() => {}); // open elsewhere: it stays where it was
    throw said(e);
  }
}

// tracked(file): a download of its own (subtitles saved by themselves), which stays.
async function moveDownload(file, dir, tracked = () => false) {
  if (path.resolve(path.dirname(file)) === path.resolve(dir)) return file;
  const ext = fs.statSync(file).isDirectory() ? '' : path.extname(file);
  const base = path.basename(file, ext);
  const sidecars = subtitlesOf(file).filter((f) => !tracked(f));
  const endings = sidecars.map((f) => path.basename(f).slice(base.length + 1).replace(/[^\w]/g, '\\$&'));
  const name = free(dir, base, ext.slice(1), endings.length > 0 && new RegExp(`^(${endings.join('|')})$`, 'i')); // free for them too
  const target = path.join(dir, name + ext);
  await put(file, target);
  // One that stays behind (open elsewhere) must not undo the move.
  for (const from of sidecars) await put(from, path.join(dir, name + path.basename(from).slice(base.length))).catch(() => {});
  return target;
}

module.exports = { moveDownload };
