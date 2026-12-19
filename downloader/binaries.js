const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const exe = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
const bundled = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, '..'), 'bin', exe);
const ytdlp = path.join(app.getPath('userData'), 'bin', exe);
const cookies = path.join(app.getPath('userData'), 'cookies.txt'); // sign-in cookies (downloader/cookies.js)
const ffmpeg = require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');

let ready;
let updating = null;
let target = ''; // the channel `updating` goes to

// The bundled copy lives in a read-only place, so run a writable copy that `yt-dlp -U` can replace.
function prepare() {
  ready ??= (async () => {
    if (!fs.existsSync(ytdlp)) {
      await fs.promises.mkdir(path.dirname(ytdlp), { recursive: true });
      // Named only once it is whole: a copy cut short (the app closed, the disk full) would never be replaced.
      const part = `${ytdlp}.new`;
      await fs.promises.copyFile(bundled, part);
      await fs.promises.chmod(part, 0o755);
      // macOS: the copy keeps a downloaded app's quarantine flag, and macOS would refuse to run it.
      if (process.platform === 'darwin') await new Promise((resolve) => execFile('/usr/bin/xattr', ['-d', 'com.apple.quarantine', part], resolve));
      await fs.promises.rename(part, ytdlp);
    }
  })().catch(() => (ready = undefined)); // the next run tries again
  return ready;
}

// Update to the latest build of a channel ('stable' or 'nightly'; network, up to 60 s): after start-up, so
// the first link is not held up by it, and again on a channel change or "Update engine and retry".
// `@latest` also moves from a newer nightly back to stable. Resolves true when yt-dlp is current.
// Runs started while it is replacing the file wait for it (see `idle`).
function update(channel = 'stable') {
  if (updating && target !== channel) return updating.then(() => update(channel)); // another channel was picked meanwhile
  target = channel;
  updating ??= prepare()
    .then(() => new Promise((resolve) => execFile(ytdlp, ['--update-to', `${channel}@latest`], { timeout: 60000, windowsHide: true }, (e) => resolve(!e))))
    .finally(() => (updating = null));
  return updating;
}

const idle = () => updating || Promise.resolve();

// "2026.11.23" (nightlies add the build time), or '' when yt-dlp does not run.
const version = () =>
  Promise.all([prepare(), idle()]).then(
    () => new Promise((resolve) => execFile(ytdlp, ['--version'], { timeout: 20000, windowsHide: true }, (e, out) => resolve(e ? '' : String(out).trim())))
  );

// Runs yt-dlp outside the download runner (no link involved): { ok, err }.
const call = (args) =>
  Promise.all([prepare(), idle()]).then(
    () => new Promise((resolve) => execFile(ytdlp, args, { timeout: 60000, windowsHide: true }, (e, _out, err) => resolve({ ok: !e, err: String(err) })))
  );

module.exports = { ytdlp, ffmpeg, cookies, prepare, update, idle, version, call };
