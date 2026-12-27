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
let full = false; // no disk space for the copy
let updating = null;
let target = ''; // the channel `updating` goes to
let swapping = Promise.resolve(); // while a new yt-dlp takes the old one's place
let runs = 0; // yt-dlp processes running (each reads its own file while it runs)
let onIdle = null; // what waits for the last of them to end (renew)

// Windows: yt-dlp unpacks itself (about 29 MB) into the temp folder and removes that when it ends, but not when it is killed (a
// cancel, or the app closing). So each one gets a temp folder of its own, which goes after it; what a closed app left goes at the
// next start. { env, done() }.
const temp = path.join(path.dirname(ytdlp), 'temp');
const mine = `${process.pid}-`;
const drop = (dir) => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }, () => {});
if (process.platform === 'win32') fs.readdir(temp, (_e, names = []) => names.filter((n) => !n.startsWith(mine)).forEach((n) => drop(path.join(temp, n))));
let temps = 0;
function ownTemp() {
  const dir = path.join(temp, `${mine}${++temps}`);
  try {
    if (process.platform !== 'win32') throw new Error('not needed');
    fs.mkdirSync(dir, { recursive: true });
    return { env: { ...process.env, TEMP: dir, TMP: dir }, done: () => drop(dir) };
  } catch {
    return { env: process.env, done() {} }; // the system's
  }
}

// Runs a yt-dlp outside the download runner: { ok, out, err }.
const exec = (file, args, timeout) =>
  new Promise((resolve) => {
    const { env, done } = ownTemp();
    execFile(file, args, { timeout, windowsHide: true, env }, (e, out, err) => (done(), resolve({ ok: !e, out: String(out), err: String(err) })));
  });

const versionOf = (file) => exec(file, ['--ignore-config', '--version'], 20000).then((r) => (r.ok ? r.out.trim() : ''));

// After an app update: whether the yt-dlp in use is older than the one this version brings (or does not run). Asked once
// per app version, which is noted next to it.
const stamp = `${ytdlp}.app-version`;
async function outdated() {
  if ((await fs.promises.readFile(stamp, 'utf8').catch(() => '')) === app.getVersion()) return false;
  const [mine, brought] = await Promise.all([versionOf(ytdlp), versionOf(bundled)]);
  return brought > mine; // "2026.12.12", nightlies with the build time after it
}

// The bundled copy lives in a read-only place, so run a writable copy that `yt-dlp -U` can replace.
function prepare() {
  ready ??= (async () => {
    if (!fs.existsSync(ytdlp) || (await outdated())) {
      await fs.promises.mkdir(path.dirname(ytdlp), { recursive: true });
      // Named only once it is whole: a copy cut short (the app closed, the disk full) would never be replaced.
      const part = `${ytdlp}.new`;
      await fs.promises.copyFile(bundled, part);
      await fs.promises.chmod(part, 0o755);
      // macOS: the copy keeps a downloaded app's quarantine flag, and macOS would refuse to run it.
      if (process.platform === 'darwin') await new Promise((resolve) => execFile('/usr/bin/xattr', ['-d', 'com.apple.quarantine', part], resolve));
      await fs.promises.rename(part, ytdlp);
    }
    full = false;
    await fs.promises.writeFile(stamp, app.getVersion()).catch(() => {});
  })().catch((e) => ((full = e.code === 'ENOSPC'), (ready = undefined))); // the next run tries again
  return ready;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A few tries: an antivirus may still hold the new file.
async function takePlace(copy) {
  for (let i = 0; ; i++) {
    try {
      return await fs.promises.rename(copy, ytdlp);
    } catch (e) {
      if (i === 4) throw e;
      await sleep(500);
    }
  }
}

// yt-dlp updates a copy of itself (on a slow line this takes minutes), which then takes its place at a moment when none
// runs; runs started in that moment wait for it (see `idle`). Resolves true when yt-dlp is current.
async function renew(channel) {
  await prepare();
  const copy = path.join(path.dirname(ytdlp), process.platform === 'win32' ? 'yt-dlp-update.exe' : 'yt-dlp-update');
  try {
    await fs.promises.copyFile(ytdlp, copy);
    await fs.promises.chmod(copy, 0o755);
    const r = await exec(copy, ['--ignore-config', '--update-to', `${channel}@latest`], 900000);
    if (!r.ok) return false;
    if (/is up to date/i.test(r.out)) return true;
    await new Promise((resolve, reject) => {
      const swap = () => (swapping = takePlace(copy)).then(resolve, reject);
      if (runs) onIdle = swap; // at once when the last one ends, before a list's next download starts
      else swap();
    });
    return true;
  } catch {
    return false;
  } finally {
    swapping = Promise.resolve();
    await fs.promises.rm(copy, { force: true }).catch(() => {});
  }
}

// Update to the latest build of a channel ('stable' or 'nightly'; network): after start-up, and again on a channel
// change or "Update engine and retry". `@latest` also moves from a newer nightly back to stable.
function update(channel = 'stable') {
  if (updating && target !== channel) return updating.then(() => update(channel)); // another channel was picked meanwhile
  target = channel;
  updating ??= renew(channel).finally(() => (updating = null));
  return updating;
}

const idle = () => swapping.catch(() => {});
// Counts a yt-dlp process (runner.js): `renew` waits until none is left.
const running = (child) => {
  let on = true;
  const end = () => {
    if (!on) return;
    on = false;
    runs--;
    if (runs || !onIdle) return;
    onIdle();
    onIdle = null;
  };
  runs++;
  child.once('close', end).once('error', end);
  return child;
};

// "2026.11.23" (nightlies add the build time), or '' when yt-dlp does not run.
const version = () => Promise.all([prepare(), idle()]).then(() => versionOf(ytdlp));

// Runs yt-dlp outside the download runner (no link involved): { ok, err }.
const call = (args) => Promise.all([prepare(), idle()]).then(() => exec(ytdlp, ['--ignore-config', ...args], 60000));

module.exports = { ytdlp, ffmpeg, cookies, ownTemp, exec, noSpace: () => full, prepare, update, idle, running, version, call };
