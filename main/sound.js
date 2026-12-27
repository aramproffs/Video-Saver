const { app, net, protocol } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const prefs = require('./prefs');
const { AUDIO, customName } = require('./sound-file');

// Sounds: the app's own files in assets/sounds/ (notification.mp3 is the default) and custom files
// the user picked, copied into the app data folder. The page plays them as vs-sound://assets/<file>
// and vs-sound://custom/<file>; the renderer decides which one (renderer/lib/sound.js).
// Packaged builds ship assets/sounds/ outside the asar as resources/sounds (package.json extraResources).
const ASSETS = app.isPackaged ? path.join(process.resourcesPath, 'sounds') : path.join(__dirname, '..', 'assets', 'sounds');
const CUSTOM = path.join(app.getPath('userData'), 'sounds');

// Before app ready: <audio> and <video> need a streaming scheme. All in one call (a second one would replace the first):
// vs-media is main/media.js's, vs-watch main/watch.js's.
protocol.registerSchemesAsPrivileged(['vs-sound', 'vs-media', 'vs-watch'].map((scheme) => ({ scheme, privileges: { stream: true, supportFetchAPI: true } })));

// Audio file names in assets/sounds/ (none when the folder is missing).
function list() {
  try {
    return fs.readdirSync(ASSETS).filter((n) => AUDIO.test(n));
  } catch {
    return [];
  }
}

// Stores a picked file as "<kind>-<name>" (replacing the previous one) and selects it.
function saveCustom(kind, name, bytes) {
  const data = Buffer.from(bytes);
  const file = customName(kind, name, data.length);
  fs.mkdirSync(CUSTOM, { recursive: true });
  for (const old of fs.readdirSync(CUSTOM)) if (old.startsWith(`${kind}-`)) fs.rmSync(path.join(CUSTOM, old), { force: true });
  fs.writeFileSync(path.join(CUSTOM, file), data);
  return prefs.set({ [`${kind}Sound`]: 'custom', [`${kind}Custom`]: file });
}

// Deletes the custom file of a kind; a sound set to it goes back to Default.
function removeCustom(kind) {
  const p = prefs.get();
  try {
    for (const old of fs.readdirSync(CUSTOM)) if (old.startsWith(`${kind}-`)) fs.rmSync(path.join(CUSTOM, old), { force: true });
  } catch {}
  return prefs.set({ [`${kind}Custom`]: '', ...(p[`${kind}Sound`] === 'custom' && { [`${kind}Sound`]: 'default' }) });
}

// Call after app ready. Only plain file names inside the two folders are served.
function register() {
  protocol.handle('vs-sound', (req) => {
    const { host, pathname } = new URL(req.url);
    const file = path.join(host === 'custom' ? CUSTOM : ASSETS, path.basename(decodeURIComponent(pathname)));
    if (!fs.existsSync(file)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(file).href, { headers: req.headers });
  });
}

module.exports = { list, saveCustom, removeCustom, register };
