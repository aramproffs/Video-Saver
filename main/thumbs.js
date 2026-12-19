const { app, net, protocol } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// History thumbnails are copied into the app data folder so the list works offline
// (TikTok thumbnail links also expire). The page loads them as vs-thumb://t/<file>.
const dir = path.join(app.getPath('userData'), 'thumbs');
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// Saves the image for a history entry; returns the file name, or null when it cannot be fetched.
async function save(id, url) {
  if (/^data:image\/jpeg;base64,/.test(url || '')) { // a file on this device: its picture made by ffmpeg (local-file.js)
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${id}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
      return `${id}.jpg`;
    } catch {
      return null;
    }
  }
  if (!/^https:\/\//i.test(url || '')) return null; // the link comes from site metadata: never a local file
  try {
    const res = await net.fetch(url, { signal: AbortSignal.timeout(30000) }); // a stalled server must not hold the finished download
    if (!res.ok) return null;
    const name = `${id}.${EXT[res.headers.get('content-type')?.split(';')[0]] || 'jpg'}`;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.from(await res.arrayBuffer()));
    return name;
  } catch {
    return null;
  }
}

// Deletes thumbnails no history entry points to any more.
function prune(entries) {
  const keep = new Set(entries.map((h) => h.thumb).filter(Boolean));
  try {
    for (const name of fs.readdirSync(dir)) if (!keep.has(name)) fs.rmSync(path.join(dir, name), { force: true });
  } catch {}
}

// Call after app ready. Only plain file names inside the thumbs folder are served.
function register() {
  protocol.handle('vs-thumb', (req) => net.fetch(pathToFileURL(path.join(dir, path.basename(new URL(req.url).pathname))).href));
}

module.exports = { save, prune, register };
